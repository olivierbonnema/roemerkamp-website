import { NextRequest, NextResponse, after } from "next/server"
import { createHash } from "crypto"
import { SITE_URL } from "@/lib/site"
import { sendEmail } from "@/lib/brevo"
import { adminAuth, adminDb } from "@/lib/firebase-admin"
import { resolvePartnerOrg } from "@/lib/partners"
import { isAdminEmail } from "@/lib/admin"
import { colleagueNotificationRecipients, confirmationRecipient } from "@/lib/submission-recipients"
import { DIRECT_UPLOAD_MAX_FILE_SIZE, adoptConceptFolder } from "@/lib/onedrive-direct"
import { logActivity } from "@/lib/activity-log"
import { leningBijNieuweAanvraag } from "@/lib/lening-sync"
import { CONCEPT_COLLECTION, conceptDocId, isValidDraftId } from "@/lib/concepten"

const ALLOWED_FILE_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/msword",
  "application/vnd.ms-excel",
  "text/plain",
  "message/rfc822",
])
const ALLOWED_EXTENSIONS = new Set([
  ".pdf", ".jpg", ".jpeg", ".png", ".webp", ".heic",
  ".docx", ".xlsx", ".doc", ".xls", ".txt", ".eml",
])
const MAX_FILE_SIZE = 25 * 1024 * 1024
const MAX_TOTAL_SIZE = 100 * 1024 * 1024

const COMPANY_EMAIL = process.env.COMPANY_EMAIL || "info@langefa.nl"
const FROM_EMAIL = process.env.FROM_EMAIL || "noreply@nonbancaireleningen.nl"
// Target = the SHARED SharePoint document library "Onderhandse leningen"
// (root site kpn1313008.sharepoint.com), NOT olivier@langefa.nl's personal
// OneDrive. Resolved 2026-06-05 from the team's "Portaal Aanvragen" folder URL
// via Graph /shares (driveType: documentLibrary). Env vars override if set.
const SHAREPOINT_DRIVE_ID =
  process.env.SHAREPOINT_DRIVE_ID || "b!Y-coxQaoTESdocr5TfusximD1k6hsOhGjC6KuP1SARvi4_yox1TGRrvtWvA_zgcT"
const AANVRAGEN_FOLDER_PATH = process.env.SHAREPOINT_FOLDER_PATH || "OH leningen/Portaal Aanvragen"

/* ── Microsoft Graph helpers ── */
async function getMsToken(): Promise<string> {
  const res = await fetch(
    `https://login.microsoftonline.com/${process.env.MICROSOFT_TENANT_ID}/oauth2/v2.0/token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: process.env.MICROSOFT_CLIENT_ID!,
        client_secret: process.env.MICROSOFT_CLIENT_SECRET!,
        scope: "https://graph.microsoft.com/.default",
      }),
    }
  )
  if (!res.ok) {
    const body = await res.text().catch(() => "")
    throw new Error(`Microsoft token request failed (${res.status}): ${body.slice(0, 300)}`)
  }
  const data = await res.json()
  if (!data.access_token) throw new Error("Microsoft token response contained no access_token")
  return data.access_token
}

async function createOneDriveFolder(token: string, folderName: string): Promise<{ id: string; webUrl: string }> {
  const encodedPath = AANVRAGEN_FOLDER_PATH.replace(/^\//, "").split("/").map(encodeURIComponent).join("/")
  const res = await fetch(
    `https://graph.microsoft.com/v1.0/drives/${SHAREPOINT_DRIVE_ID}/root:/${encodedPath}:/children`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ name: folderName, folder: {}, "@microsoft.graph.conflictBehavior": "rename" }),
    }
  )
  if (!res.ok) {
    const body = await res.text().catch(() => "")
    throw new Error(`OneDrive folder create failed (${res.status}) for "${folderName}": ${body.slice(0, 300)}`)
  }
  const data = await res.json()
  if (!data.id) throw new Error(`OneDrive folder create returned no id for "${folderName}"`)
  return { id: data.id as string, webUrl: data.webUrl as string }
}

async function uploadToOneDrive(token: string, folderId: string, fileName: string, content: Buffer, mimeType: string) {
  const res = await fetch(
    `https://graph.microsoft.com/v1.0/drives/${SHAREPOINT_DRIVE_ID}/items/${folderId}:/${encodeURIComponent(fileName)}:/content`,
    {
      method: "PUT",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": mimeType },
      body: content,
    }
  )
  if (!res.ok) {
    const body = await res.text().catch(() => "")
    throw new Error(`OneDrive upload failed (${res.status}) for "${fileName}": ${body.slice(0, 300)}`)
  }
}

/* ── Email helpers ── */
function row(label: string, value: string) {
  if (!value) return ""
  return `<tr>
    <td style="padding:8px 12px;color:#6b7280;font-size:13px;width:45%;vertical-align:top;">${label}</td>
    <td style="padding:8px 12px;color:#111827;font-size:13px;font-weight:500;vertical-align:top;">${value}</td>
  </tr>`
}

function section(title: string, rows: string) {
  return `<tr><td colspan="2" style="padding:20px 12px 6px;">
    <div style="font-size:15px;font-weight:600;color:#311E86;border-bottom:2px solid #f3f4f6;padding-bottom:6px;">${title}</div>
  </td></tr>${rows}<tr><td colspan="2" style="padding:4px 0;"></td></tr>`
}

function fmt(v: string) { return v || "-" }
function fmtEur(v: string) { return v ? `€ ${v}` : "-" }

export const maxDuration = 60

/* ── Route handler ── */
export async function POST(req: NextRequest) {
  const formData = await req.formData()

  const get = (key: string) => (formData.get(key) as string) || ""

  // Verify auth token if provided and get userId
  // Het aanvraagformulier zit achter een login met 2FA, en alleen intermediairs
  // en wijzelf hebben een account: klanten dienen niet zelf in. Een aanvraag
  // zonder geldige sessie is daarom geen geldige aanvraag maar een verlopen
  // token, en die moet stuklopen in plaats van stilletjes door te gaan.
  //
  // Doorgaan was schadelijk op twee manieren: de indiener werd niet vastgelegd
  // (dus zag noch hij noch zijn kantoor de aanvraag terug), en de bevestiging
  // ging naar het ingetypte KLANTadres — precies de mail die nooit mag uitgaan.
  const idToken = get("idToken")
  let decoded
  try {
    if (!idToken) throw new Error("geen sessie meegestuurd")
    decoded = await adminAuth.verifyIdToken(idToken)
  } catch (err) {
    console.error("[submit-aanvraag] geweigerd, geen geldige sessie:", err)
    return NextResponse.json(
      { error: "Uw sessie is verlopen. Log opnieuw in en verstuur de aanvraag nogmaals; uw ingevulde gegevens blijven bewaard." },
      { status: 401 }
    )
  }

  const userId: string = decoded.uid
  const userEmail: string | null = decoded.email ?? null
  // The name on the account of whoever submits, so Beheer sees the person and
  // not only the office (Olivier, 2026-12-04). An account without a name of its
  // own carries its address as name: that is no name.
  const userName: string = typeof decoded.name === "string" && !decoded.name.includes("@") ? decoded.name.trim().slice(0, 120) : ""
  // Resolve via claim, falling back to the users doc, so a partner with a
  // stale token still stamps their firm's org on the new aanvraag — otherwise
  // colleagues wouldn't see it (see resolvePartnerOrg).
  const partnerOrgId: string | null = await resolvePartnerOrg(decoded)
  // Iedereen met een account die niet van ons is, is een intermediair.
  const submittedByRole: "partner" | "admin" = isAdminEmail(userEmail) ? "admin" : "partner"
  if (submittedByRole === "partner" && !partnerOrgId) {
    // Geen organisatie betekent dat collega's de aanvraag niet zien; wel
    // indienen, maar zichtbaar maken dat er iets ontbreekt in het account.
    console.warn(`[submit-aanvraag] indiener ${userEmail} heeft geen partnerOrgId`)
  }

  const naam              = get("naam")
  const voornaam          = get("voornaam")
  const achternaam        = get("achternaam")
  const email             = get("email")
  const aanvragerType     = get("aanvragerType")
  const bedrijfsnaam      = get("bedrijfsnaam")
  const kvkNummer         = get("kvkNummer")
  const telefoon          = get("telefoon")
  const adres             = get("adres")
  const geboortedatum     = get("geboortedatum")
  const burgerlijkStaat   = get("burgerlijkStaat")
  const medeNaam          = get("medeNaam")
  const medeVoornaam      = get("medeVoornaam")
  const medeAchternaam    = get("medeAchternaam")
  const medeEmail         = get("medeEmail")
  const medeGeboortedatum = get("medeGeboortedatum")
  const leningDoel        = get("leningDoel")
  const leningBedrag      = get("leningBedrag")
  const looptijd          = get("looptijd")
  const eigenInbreng      = get("eigenInbreng")
  const bestaandeSchulden = get("bestaandeSchulden")
  const wanneerNodig      = get("wanneerNodig")
  const aflossingstype    = get("aflossingstype")
  const uitstrategie      = get("uitstrategie")

  // Parse objects array sent as JSON
  let objects: Array<{ type: string; adres: string; postcode: string; plaats: string; waarde: string; huurinkomsten: string }> = []
  try { objects = JSON.parse(get("objects") || "[]") } catch {}
  const firstObject = objects[0] ?? { type: "", adres: "", postcode: "", plaats: "", waarde: "", huurinkomsten: "" }

  // Flat aliases for convenience (used in Drive summary and email)
  const objectType     = firstObject.type
  const objectAdres    = firstObject.adres
  const objectPostcode = firstObject.postcode
  const objectPlaats   = firstObject.plaats
  const objectWaarde   = firstObject.waarde
  const huurinkomsten  = firstObject.huurinkomsten

  // CSRF verification
  const origin = req.headers.get("origin") || ""
  const allowedOrigins = [
    "https://nonbancaireleningen.nl",
    "https://www.nonbancaireleningen.nl",
    "http://localhost:3000",
  ]
  if (process.env.NEXT_PUBLIC_BASE_URL) allowedOrigins.push(process.env.NEXT_PUBLIC_BASE_URL)
  if (process.env.VERCEL_URL) allowedOrigins.push(`https://${process.env.VERCEL_URL}`)
  const isVercelPreview = origin.endsWith(".vercel.app")
  if (!isVercelPreview && !allowedOrigins.some((o) => origin === o)) {
    return NextResponse.json({ error: "Invalid origin" }, { status: 403 })
  }

  // A concept that is being submitted (see lib/concepten.ts). Optional: without
  // `conceptId`, or when anything about the concept cannot be read, this is an
  // ordinary submission exactly as before.
  //   - Its documents were uploaded to the concept's own folder while the
  //     adviser was working, so that folder becomes the folder of the aanvraag.
  //   - A concept that was already submitted WITH THE SAME CONTENT answers
  //     with the aanvraag it became. A retry after a lost connection can then
  //     never make a second aanvraag or send the mails twice. Other content
  //     under the id of a submitted concept is simply a new aanvraag: nothing
  //     that is filled in may ever be swallowed.
  const conceptDraftId = get("conceptId")
  const submitHash = createHash("sha256")
    .update(JSON.stringify([
      naam, voornaam, achternaam, email, aanvragerType, bedrijfsnaam, kvkNummer, telefoon, adres, geboortedatum,
      burgerlijkStaat, medeNaam, medeVoornaam, medeAchternaam, medeEmail, medeGeboortedatum, leningDoel, leningBedrag,
      looptijd, eigenInbreng, bestaandeSchulden, wanneerNodig, aflossingstype, uitstrategie, objects,
    ]))
    .digest("hex")
  let conceptRef: FirebaseFirestore.DocumentReference | null = null
  let conceptFolder: { id: string; url: string } | null = null
  if (isValidDraftId(conceptDraftId)) {
    try {
      const ref = adminDb.collection(CONCEPT_COLLECTION).doc(conceptDocId(userId, conceptDraftId))
      // One more try when the read fails: without the concept its documents
      // would stay behind in the concept's folder.
      const snap = await ref.get().catch(() => ref.get())
      const concept = snap.data()
      if (snap.exists && concept && concept.userId === userId) {
        if (concept.status === "ingediend") {
          const earlierId = typeof concept.aanvraagId === "string" ? concept.aanvraagId : ""
          if (earlierId && concept.submitHash === submitHash) {
            const earlier = await adminDb.collection("aanvragen").doc(earlierId).get()
            if (earlier.exists && earlier.data()?.userId === userId) {
              return NextResponse.json({ success: true, id: earlierId, alreadySubmitted: true })
            }
          }
        } else {
          conceptRef = ref
          if (typeof concept.driveFolderId === "string" && concept.driveFolderId) {
            conceptFolder = {
              id: concept.driveFolderId,
              url: typeof concept.driveFolderUrl === "string" ? concept.driveFolderUrl : "",
            }
          }
        }
      }
    } catch (err) {
      console.error("[submit-aanvraag] concept niet leesbaar, gewone indiening:", err)
    }
  }

  // Collect files grouped by category
  const filesByCategory: Record<string, File[]> = {}
  for (const [key, value] of formData.entries()) {
    if (key.startsWith("file::") && value instanceof File) {
      const catId = key.replace("file::", "")
      if (!filesByCategory[catId]) filesByCategory[catId] = []
      filesByCategory[catId].push(value)
    }
  }
  const allFiles = Object.values(filesByCategory).flat()

  // Direct-upload mode: the client sends only file METADATA here and uploads
  // the bytes straight to OneDrive afterwards via /upload-session (chunked).
  // That keeps this request far under Vercel's ±4.5MB body cap regardless of
  // how large the documents are. The legacy embedded-files path stays intact.
  let metaFiles: { cat: string; name: string; size: number }[] = []
  // Direct-upload metadata is only honored for AUTHENTICATED submitters: the
  // follow-up upload-session/upload-complete calls require the owner's token,
  // so an anonymous fileMeta could never be completed — it would only create
  // orphaned "pending" records and empty SharePoint folders.
  if (allFiles.length === 0 && userId) {
    try {
      const parsed = JSON.parse(String(get("fileMeta") || "[]"))
      if (Array.isArray(parsed)) {
        metaFiles = parsed
          .filter((m) => m && typeof m.name === "string" && typeof m.size === "number")
          .slice(0, 100)
          .map((m) => ({ cat: String(m.cat || "overig"), name: String(m.name), size: Number(m.size) }))
      }
    } catch { /* no/invalid metadata → plain no-documents submission */ }
    for (const m of metaFiles) {
      const ext = "." + m.name.split(".").pop()?.toLowerCase()
      if (!ALLOWED_EXTENSIONS.has(ext)) {
        return NextResponse.json({ error: `Bestandstype niet toegestaan: ${m.name}` }, { status: 400 })
      }
      if (m.size <= 0) {
        return NextResponse.json({ error: `Leeg bestand kan niet worden geüpload: ${m.name}` }, { status: 400 })
      }
      if (m.size > DIRECT_UPLOAD_MAX_FILE_SIZE) {
        return NextResponse.json({ error: `Bestand te groot (max 250MB): ${m.name}` }, { status: 400 })
      }
    }
  }
  const metaMode = metaFiles.length > 0
  const totalDocCount = metaMode ? metaFiles.length : allFiles.length

  // File validation
  let totalSize = 0
  for (const file of allFiles) {
    const ext = "." + file.name.split(".").pop()?.toLowerCase()
    if (!ALLOWED_EXTENSIONS.has(ext) && !ALLOWED_FILE_TYPES.has(file.type)) {
      return NextResponse.json(
        { error: `Bestandstype niet toegestaan: ${file.name}` },
        { status: 400 }
      )
    }
    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { error: `Bestand te groot (max 25MB): ${file.name}` },
        { status: 400 }
      )
    }
    totalSize += file.size
  }
  if (totalSize > MAX_TOTAL_SIZE) {
    return NextResponse.json(
      { error: "Totale bestandsgrootte overschrijdt 100MB" },
      { status: 400 }
    )
  }
  const metaByCat: Record<string, string[]> = {}
  for (const m of metaFiles) (metaByCat[m.cat] ||= []).push(m.name)
  const filesSummary = metaMode
    ? Object.entries(metaByCat).map(([cat, names]) => `${cat}: ${names.join(", ")}`).join(" | ")
    : Object.entries(filesByCategory)
        .filter(([, v]) => v.length > 0)
        .map(([cat, f]) => `${cat}: ${f.map(f => f.name).join(", ")}`)
        .join(" | ") || "Geen documenten"

  // Pre-read all file buffers while the request is still open
  const fileBuffers = await Promise.all(allFiles.map(async (file) => ({
    name: file.name,
    type: file.type || "application/octet-stream",
    buffer: Buffer.from(await file.arrayBuffer()),
  })))

  const summaryText = [
    "=== FINANCIERINGSAANVRAAG: FORMULIERGEGEVENS ===",
    `Datum: ${new Date().toLocaleString("nl-NL")}`,
    "",
    "--- AANVRAGER ---",
    `Type aanvrager: ${aanvragerType}`,
    `Naam: ${naam}`,
    `E-mail: ${email}`,
    `Telefoon: ${telefoon}`,
    `Adres: ${adres}`,
    bedrijfsnaam    ? `Bedrijfsnaam: ${bedrijfsnaam}` : "",
    kvkNummer       ? `KvK-nummer: ${kvkNummer}` : "",
    geboortedatum   ? `Geboortedatum: ${geboortedatum}` : "",
    burgerlijkStaat ? `Burgerlijke staat: ${burgerlijkStaat}` : "",
    medeNaam        ? `Medeaanvrager: ${medeNaam}` : "",
    medeEmail       ? `E-mail medeaanvrager: ${medeEmail}` : "",
    medeGeboortedatum ? `Geboortedatum medeaanvrager: ${medeGeboortedatum}` : "",
    "",
    ...objects.map((obj, i) => [
      objects.length > 1 ? `--- OBJECT ${i + 1} ---` : "--- OBJECT ---",
      `Type vastgoed: ${obj.type}`,
      `Adres: ${obj.adres}`,
      `Postcode: ${obj.postcode}`,
      `Plaats: ${obj.plaats}`,
      `Geschatte marktwaarde: €${obj.waarde}`,
      obj.huurinkomsten ? `Huurinkomsten: €${obj.huurinkomsten} per maand` : "",
      "",
    ].filter(Boolean)).flat(),
    "--- FINANCIERING ---",
    `Doel: ${leningDoel}`,
    `Gewenst leningbedrag: €${leningBedrag}`,
    `Looptijd: ${looptijd}`,
    aflossingstype    ? `Aflossingstype: ${aflossingstype}` : "",
    wanneerNodig      ? `Financiering nodig op: ${wanneerNodig}` : "",
    eigenInbreng      ? `Eigen inbreng: €${eigenInbreng}` : "",
    bestaandeSchulden ? `Bestaande hypotheekschuld: €${bestaandeSchulden}` : "",
    uitstrategie      ? `Exit strategy: ${uitstrategie}` : "",
    "",
    "--- DOCUMENTEN ---",
    `Aantal bestanden: ${totalDocCount}`,
    filesSummary,
  ].filter(line => line !== "").join("\n")

  /* ── OneDrive folder name (also used by the background job further down) ── */
  const date = new Date().toISOString().slice(0, 10)
  // SharePoint/OneDrive forbid \ / : * ? " < > | and reject names that end with a
  // "." or space - e.g. a company name ending in "B.V."/"N.V." or trailing initials.
  // Without this, folder creation silently fails and the documents never upload.
  const rawFolderName = `${date} - ${naam || email}`
  const folderName =
    rawFolderName
      .replace(/[\\/:*?"<>|]/g, " ")
      .replace(/\s+/g, " ")
      .replace(/[.\s]+$/g, "")
      .replace(/^[.\s]+/g, "")
      .trim() || date

  // In direct-upload mode, create the folder BEFORE responding so the client's
  // /upload-session calls find driveFolderId immediately (no race with the
  // background job). Failure here is non-fatal: upload-session self-heals.
  let preFolderId = ""
  let preFolderUrl = ""
  if (conceptFolder) {
    // The documents are already in the concept's folder, so that folder is the
    // folder of this aanvraag. It is moved to its usual place further down,
    // once the aanvraag itself is saved.
    preFolderId = conceptFolder.id
    preFolderUrl = conceptFolder.url
  } else if (metaMode) {
    try {
      const token = await getMsToken()
      const folder = await createOneDriveFolder(token, folderName)
      preFolderId = folder.id
      preFolderUrl = folder.webUrl
    } catch (err) {
      console.error("Synchronous OneDrive folder create failed (background job will retry):", err)
    }
  }

  /* ── Save to Firestore immediately ── */
  let docRef: FirebaseFirestore.DocumentReference | null = null
  try {
    docRef = await adminDb.collection("aanvragen").add({
      userId,
      // Het accountadres van de indiener, nooit het ingevulde klantadres: dit
      // veld zegt wie de aanvraag heeft ingediend en dus met wie wij erover
      // mailen. Terugvallen op de klant zou betekenen dat hij post krijgt over
      // een aanvraag die hij niet heeft ingediend.
      userEmail: userEmail ?? null,
      userName,
      submittedByRole,
      partnerOrgId,
      status: "ingediend",
      createdAt: new Date(),
      naam,
      voornaam,
      achternaam,
      aanvragerType,
      bedrijfsnaam,
      kvkNummer,
      telefoon,
      adres,
      geboortedatum,
      burgerlijkStaat,
      medeNaam,
      medeVoornaam,
      medeAchternaam,
      medeEmail,
      medeGeboortedatum,
      objectType,
      objectAdres,
      objectPostcode,
      objectPlaats,
      objectWaarde,
      huurinkomsten,
      objects,
      leningDoel,
      leningBedrag,
      looptijd,
      eigenInbreng,
      bestaandeSchulden,
      aflossingstype,
      wanneerNodig,
      uitstrategie,
      driveFolderUrl: preFolderUrl,
      driveFolderId: preFolderId,
      aantalBestanden: totalDocCount,
      // "pending" until the upload finishes (background job for the legacy
      // embedded path; the client + /upload-complete for direct mode). A record
      // stuck on "pending" means the upload was cut off.
      uploadStatus: totalDocCount > 0 ? "pending" : "ok",
      documentsUploaded: 0,
      // Set only when this aanvraag started as a server concept.
      ...(conceptRef ? { conceptId: conceptRef.id } : {}),
    })
  } catch (err) {
    console.error("Firestore save error:", err)
  }

  // In direct-upload mode the documents ONLY exist in the browser at this point;
  // without a saved doc there is no id to upload against, so a swallowed save
  // failure would silently lose every document while showing a success screen.
  // Fail loudly instead — nothing was persisted, so a retry is safe.
  if (metaMode && !docRef) {
    return NextResponse.json(
      { error: "Aanvraag opslaan is mislukt. Probeer het opnieuw." },
      { status: 500 }
    )
  }

  // The concept is an aanvraag from here on. It is kept, marked as submitted.
  // Neither step below can fail the submission: the aanvraag is saved.
  if (docRef && conceptRef) {
    try {
      await conceptRef.update({ status: "ingediend", aanvraagId: docRef.id, submitHash, submittedAt: new Date(), updatedAt: new Date() })
    } catch (err) {
      console.error("[submit-aanvraag] concept niet als ingediend gemarkeerd:", err)
    }
    if (conceptFolder) {
      // Move the folder out of the concepts folder and give it the usual name. Only
      // the place and the name change; everything else finds it by its id.
      try {
        const moved = await adoptConceptFolder(await getMsToken(), conceptFolder.id, folderName)
        preFolderId = moved.id
        if (moved.webUrl) preFolderUrl = moved.webUrl
        await docRef.update({ driveFolderId: preFolderId, driveFolderUrl: preFolderUrl })
        await conceptRef.update({ driveFolderId: preFolderId, driveFolderUrl: preFolderUrl }).catch(() => {})
      } catch (err) {
        console.error("[submit-aanvraag] conceptmap niet verplaatst (blijft in de conceptenmap):", err)
      }
    }
  }

  // Record a partner/client submission in the activity log (logged-in submitters only).
  if (docRef && userId) {
    await logActivity({
      action: "aanvraag_submitted",
      userId,
      userEmail: userEmail ?? "",
      targetId: docRef.id,
      targetType: "aanvraag",
      details: { naam: naam || "", bedrag: leningBedrag || "", role: submittedByRole },
    })
  }

  // The new aanvraag gets its row on the overview of loans in Beheer, under
  // "Recent ontvangen". This cannot fail the submission: the function catches
  // its own errors (lib/lening-sync.ts).
  if (docRef) {
    await leningBijNieuweAanvraag(
      docRef.id,
      { naam, bedrijfsnaam, leningBedrag, looptijd, status: "ingediend", partnerOrgId, userId, userEmail, userName },
      { uid: userId, email: userEmail ?? "" },
    )
  }

  /* ── Upload to OneDrive after the response is sent ── */
  after(async () => {
    try {
      const token = await getMsToken()
      let folderId = preFolderId
      let folderUrl = preFolderUrl
      if (!folderId) {
        const created = await createOneDriveFolder(token, folderName)
        folderId = created.id
        folderUrl = created.webUrl
        if (docRef) {
          // Claim transactionally: the client's upload-session may be healing
          // the same missing folder right now. First writer wins, so documents
          // and the summary always land in ONE folder.
          const ref = docRef
          const claimed = await adminDb.runTransaction(async (tx) => {
            const snap = await tx.get(ref)
            const existing = snap.data()?.driveFolderId as string | undefined
            const existingUrl = snap.data()?.driveFolderUrl as string | undefined
            if (existing) return { id: existing, url: existingUrl || "" }
            tx.update(ref, { driveFolderId: created.id, driveFolderUrl: created.webUrl })
            return { id: created.id, url: created.webUrl }
          })
          folderId = claimed.id
          folderUrl = claimed.url || folderUrl
        }
      }
      await uploadToOneDrive(token, folderId, "aanvraag-samenvatting.txt", Buffer.from(summaryText, "utf-8"), "text/plain")
      let uploaded = 0
      for (const file of fileBuffers) {
        await uploadToOneDrive(token, folderId, file.name, file.buffer, file.type)
        uploaded++
      }
      if (docRef) {
        // In direct-upload mode the browser + /upload-complete own the
        // uploadStatus/documentsUploaded fields; only record the folder here.
        const update: Record<string, unknown> = { driveFolderUrl: folderUrl, driveFolderId: folderId }
        if (!metaMode) {
          update.uploadStatus = "ok"
          update.documentsUploaded = uploaded
        }
        await docRef.update(update)
      }
    } catch (err) {
      // A OneDrive/SharePoint failure must NOT be silent: flag the record and
      // alert the team. The aanvraag itself is already safely in Firestore.
      console.error("OneDrive upload error:", err)
      const msg = err instanceof Error ? err.message : String(err)
      if (docRef) {
        try {
          // In direct-upload mode the client + /upload-complete own uploadStatus
          // (documents go straight to OneDrive); only record the error so a
          // failed summary upload can't mark a complete dossier as failed.
          await docRef.update(
            metaMode
              ? { uploadError: msg.slice(0, 500) }
              : { uploadStatus: "failed", uploadError: msg.slice(0, 500) }
          )
        } catch (updateErr) {
          console.error("Failed to flag upload failure on aanvraag:", updateErr)
        }
      }
      try {
        await sendEmail({
          from: `Lange & Partners <${FROM_EMAIL}>`,
          to: COMPANY_EMAIL,
          subject: `⚠️ Documenten NIET geüpload - ${naam || email}`,
          html: `<div style="font-family:sans-serif;font-size:14px;color:#111827;line-height:1.7;">
            <p>De documenten van een nieuwe financieringsaanvraag konden <strong>niet naar OneDrive/SharePoint</strong> worden geüpload. De aanvraag zelf is wél opgeslagen, alleen de bestanden ontbreken in de map.</p>
            <p style="margin:16px 0;padding:12px 14px;background:#f9fafb;border-left:3px solid #F75D20;">
              <strong>Aanvrager:</strong> ${naam || "-"}<br>
              <strong>E-mail:</strong> ${email || "-"}<br>
              <strong>Aantal bestanden:</strong> ${totalDocCount}<br>
              <strong>Aanvraag-ID:</strong> ${docRef?.id || "-"}
            </p>
            <p><strong>Foutmelding:</strong><br><code style="color:#b91c1c;">${msg.slice(0, 400)}</code></p>
            <p>Open de aanvraag in het admin-paneel; vraag de indiener de documenten opnieuw aan te leveren of upload ze handmatig naar de map.</p>
          </div>`,
        })
      } catch (mailErr) {
        console.error("Upload-failure alert email error:", mailErr)
      }
    }

    // Reputation scan and AI analysis are triggered manually from the admin panel
  })

  // In direct-upload mode the folder already exists at email time, so the
  // internal notification can include the folder link + analysis trigger
  // (legacy mode creates the folder after the response → stays empty there).
  const driveFolderUrl = preFolderUrl

  /* ── Email layout helpers ── */
  const BASE_URL = SITE_URL

  const emailHeader = (title: string, subtitle?: string) => `
    <div style="border-top:4px solid #F75D20;background:#fff;padding:36px 40px 32px;">
      <img src="${BASE_URL}/images/lange-logo.png" alt="Lange &amp; Partners" style="height:60px;width:auto;display:block;" />
    </div>
    <div style="background:#1E3A5F;padding:22px 40px 24px;">
      <div style="color:#fff;font-size:20px;font-weight:400;line-height:1.3;font-family:'PT Serif',Georgia,serif;">${title}</div>
      ${subtitle ? `<div style="color:rgba(255,255,255,0.55);font-size:12px;margin-top:5px;font-family:sans-serif;">${subtitle}</div>` : ""}
    </div>`

  const emailFooter = `
    <div style="background:#1E3A5F;padding:24px 40px;">
      <table style="width:100%;border-collapse:collapse;">
        <tr>
          <td style="font-size:12px;color:rgba(255,255,255,0.6);line-height:1.9;font-family:sans-serif;">
            <span style="color:#fff;font-weight:500;font-size:13px;">Lange &amp; Partners</span><br>
            Wilhelminastraat 50 &nbsp;&middot;&nbsp; 2011 VN Haarlem<br>
            <a href="tel:+31235173100" style="color:rgba(255,255,255,0.6);text-decoration:none;">(023) 517 31 00</a>
            &nbsp;&middot;&nbsp;
            <a href="mailto:info@langefa.nl" style="color:rgba(255,255,255,0.6);text-decoration:none;">info@langefa.nl</a>
          </td>
          <td style="text-align:right;vertical-align:middle;">
            <a href="https://langefa.nl" style="font-size:11px;color:rgba(255,255,255,0.35);text-decoration:none;letter-spacing:0.5px;font-family:sans-serif;">langefa.nl</a>
          </td>
        </tr>
      </table>
    </div>`

  /* ── Emails ── */
  let partnerOrgName = ""
  if (partnerOrgId) {
    try {
      const orgDoc = await adminDb.collection("partnerOrganizations").doc(partnerOrgId).get()
      partnerOrgName = String(orgDoc.data()?.name ?? "")
    } catch {}
  }
  const isPartnerSubmission = submittedByRole === "partner"
  const isAdminSubmission = submittedByRole === "admin"
  // Per Olivier (2026-06-04): when a partner submits, the confirmation goes to the
  // partner, not the borrower. Direct-client submissions are unchanged.
  // Wie de bevestiging krijgt, en of die überhaupt uitgaat, staat in
  // confirmationRecipient. Bij een interne intake is dat de collega die hem invoert.
  const confirmationTo = confirmationRecipient(submittedByRole, email, userEmail)
  // Partner en admin dienen allebei namens een klant in, dus krijgen allebei de
  // "namens uw klant"-tekst. De klant zelf is nooit de ontvanger in die gevallen,
  // dus mag zijn naam ook niet als aanhef verschijnen.
  const isOnBehalfSubmission = isPartnerSubmission || isAdminSubmission
  const greetingName = isAdminSubmission ? "collega" : isPartnerSubmission ? "relatie" : (naam || "relatie")
  const intakeLine = isAdminSubmission
    ? `De financieringsaanvraag die u${naam ? ` namens ${naam}` : ""} heeft ingevoerd is opgeslagen en staat klaar in het portaal.`
    : isOnBehalfSubmission
      ? `Wij hebben de financieringsaanvraag die u namens uw klant${naam ? ` (${naam})` : ""} heeft ingediend in goede orde ontvangen. Ons team beoordeelt de aanvraag en neemt zo spoedig mogelijk contact met u op.`
      : "Wij hebben uw financieringsaanvraag in goede orde ontvangen. Ons team beoordeelt uw aanvraag en neemt zo spoedig mogelijk contact met u op."

  const confirmationHtml = `
    <div style="background:#f3f4f6;padding:32px 16px;font-family:sans-serif;">
      <div style="max-width:560px;margin:0 auto;background:#fff;border-radius:2px;overflow:hidden;">
        ${emailHeader(isAdminSubmission ? "Aanvraag ingevoerd" : "Bedankt voor uw aanvraag")}
        <div style="padding:36px 40px;">
          <p style="font-size:13px;line-height:1.8;color:#374151;margin:0 0 16px;">Beste ${greetingName},</p>
          <p style="font-size:13px;line-height:1.8;color:#374151;margin:0 0 16px;">
            ${intakeLine}
          </p>
          ${isAdminSubmission ? "" : `<p style="font-size:13px;line-height:1.8;color:#374151;margin:0 0 32px;">
            U kunt rekenen op een eerste reactie binnen twee werkdagen.
          </p>`}
          <p style="font-size:13px;line-height:1.8;color:#374151;margin:0;">
            Met vriendelijke groet,<br>
            <strong style="color:#1E3A5F;">Lange &amp; Partners</strong>
          </p>
        </div>
        ${emailFooter}
      </div>
    </div>`

  const notificationHtml = `
    <div style="background:#f3f4f6;padding:32px 16px;font-family:sans-serif;">
      <div style="max-width:620px;margin:0 auto;background:#fff;border-radius:2px;overflow:hidden;">
        ${emailHeader("Nieuwe financieringsaanvraag", `${naam || email} &nbsp;&middot;&nbsp; ${new Date().toLocaleDateString("nl-NL", { day: "numeric", month: "long", year: "numeric" })}`)}
        <div style="padding:24px 40px 32px;">
          ${driveFolderUrl ? `
          <a href="${driveFolderUrl}" style="display:inline-block;margin-bottom:12px;margin-right:8px;padding:9px 18px;background:#311E86;color:#fff;border-radius:4px;font-size:13px;text-decoration:none;font-weight:500;">
            Documenten in OneDrive →
          </a>` : ""}
          <table style="width:100%;border-collapse:collapse;">
            ${section("Aanvrager", [
              row("Ingediend via partner", partnerOrgName),
              row("Ingediend door", [userName.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"), userEmail && userName ? `(${userEmail})` : userEmail].filter(Boolean).join(" ")),
              row("Type aanvrager", fmt(aanvragerType)),
              row("Naam", fmt(naam)),
              row("Bedrijfsnaam", bedrijfsnaam),
              row("E-mail", fmt(email)),
              row("Medeaanvrager", medeNaam),
            ].join(""))}
            ${objects.map((obj, i) => section(objects.length > 1 ? `Object ${i + 1}` : "Object", [
              row("Type vastgoed", fmt(obj.type)),
              row("Adres", fmt(obj.adres)),
              row("Postcode / Plaats", [obj.postcode, obj.plaats].filter(Boolean).join(" ") || "-"),
              row("Marktwaarde", fmtEur(obj.waarde)),
              row("Huurinkomsten", obj.huurinkomsten ? `€ ${obj.huurinkomsten} / maand` : ""),
            ].join(""))).join("")}
            ${section("Financiering", [
              row("Doel", fmt(leningDoel)),
              row("Gewenst bedrag", fmtEur(leningBedrag)),
              row("Looptijd", fmt(looptijd)),
              row("Aflossingstype", aflossingstype),
              row("Financiering nodig op", wanneerNodig),
              row("Eigen inbreng", fmtEur(eigenInbreng)),
              row("Bestaande hypotheekschuld", fmtEur(bestaandeSchulden)),
              row("Exit strategy", uitstrategie),
            ].join(""))}
            ${section("Documenten", [
              row("Aantal bestanden", `${totalDocCount}`),
              row("Details", filesSummary),
            ].join(""))}
          </table>
        </div>
        ${emailFooter}
      </div>
    </div>`

  const notificationSubject = isAdminSubmission
    ? `Aanvraag intern ingevoerd: ${naam || email}`
    : `Nieuwe financieringsaanvraag: ${naam || email}`

  try {
    await Promise.all([
      // Geen bevestiging als het adres van de indiener ontbreekt, zie hierboven.
      ...(confirmationTo === null
        ? []
        : [
            sendEmail({
              from: `Lange & Partners <${FROM_EMAIL}>`,
              to: confirmationTo,
              subject: isAdminSubmission
          ? `Aanvraag ingevoerd: ${naam || email}`
          : "Bedankt voor uw financieringsaanvraag",
              html: confirmationHtml,
            }),
          ]),
      sendEmail({
        from: `Lange & Partners <${FROM_EMAIL}>`,
        to: COMPANY_EMAIL,
        subject: notificationSubject,
        html: notificationHtml,
      }),
    ])
  } catch (err) {
    console.error("Email error:", err)
  }

  // The same notice to the colleagues who follow new aanvragen (see
  // colleagueNotificationRecipients): one message of its own, sent after the
  // answer has gone out. The submitter does not wait for it, and the submission
  // and the two mails above cannot fail on it.
  const notificationColleagues = colleagueNotificationRecipients(COMPANY_EMAIL)
  if (notificationColleagues.length > 0) {
    after(async () => {
      try {
        await sendEmail({
          from: `Lange & Partners <${FROM_EMAIL}>`,
          to: notificationColleagues,
          subject: notificationSubject,
          html: notificationHtml,
        })
      } catch (err) {
        console.error("[submit-aanvraag] melding naar collega's niet verstuurd:", err)
      }
    })
  }

  // The id lets the client run its direct-to-OneDrive uploads for this aanvraag.
  return NextResponse.json({ success: true, id: docRef?.id ?? null })
}
