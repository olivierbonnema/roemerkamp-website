import { NextRequest, NextResponse } from "next/server"
import { adminDb } from "@/lib/firebase-admin"
import { FieldValue } from "firebase-admin/firestore"
import { verifyAdmin } from "@/lib/admin-auth"
import { logActivity } from "@/lib/activity-log"
import { geldigToken, haalAkte, kikConfig } from "@/lib/kadaster-kik"
import { akteNaam, akteSleutel, leesAkte, type KikAkteGekocht } from "@/lib/kik-producten"
import { getMsToken, sanitizeDriveName, uploadBufferToOneDriveItem } from "@/lib/onedrive-direct"

// Admin-only: an akte from the public registers of the Kadaster, for the
// dossier of an aanvraag (KIK Inzage "brondocument", lib/kadaster-kik.ts).
//
// Olivier, 2026-12-07: "is het ook mogelijk om vanuit het portaal de akte van
// levering op te vragen?", and the next day: "Bouw 3 ook in".
//
// GET   the akten already ordered for this aanvraag
// POST  { register, deel, nummer, reeks?, bevestigd: true, opnieuw? }
//       orders one akte. THIS COSTS MONEY in the real environment, so the same
//       rules hold as for a product (../product/route.ts):
//         - the colleague must have confirmed (bevestigd);
//         - never twice for the same akte without the colleague asking for it
//           (opnieuw), and never twice at the same moment;
//         - the file goes into the dossier of the aanvraag;
//         - a delivered akte is never lost: when it cannot be put in the
//           dossier the browser gets it to save, and when it could not even be
//           fetched from the Kadaster the screen says where it is.
//
// An akte is not tied to the onderpand by the portal: which akte belongs to a
// property is what the eigendomsinformatie says, and the colleague types its
// deel and nummer. The aanvraag only decides which dossier it goes into.
//
// The akten stand in the same collection as the products
// (aanvragen/{id}/kadaster_producten), with product "akte", so the route that
// opens a stored file (../product/[pid]) serves them too.

export const maxDuration = 60

const PRODUCTEN = "kadaster_producten"
const BEZIG_MS = 90_000

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "")
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0)

function gekochtVan(id: string, d: Record<string, unknown> | undefined): KikAkteGekocht | null {
  if (!d || d.product !== "akte" || d.geleverd !== true) return null
  return {
    id,
    akte: text(d.akte),
    omgeving: d.omgeving === "eto" ? "eto" : "productie",
    gekochtOp: num(d.gekochtOp),
    doorNaam: text(d.doorNaam),
    ordernummer: text(d.ordernummer),
    bewaard: d.bewaard === true,
    bestandsnaam: text(d.bestandsnaam),
    pdf: d.contentType === undefined || d.contentType === "application/pdf",
    aantal: num(d.aantal) || 1,
    meldingen: Array.isArray(d.meldingen) ? d.meldingen.filter((m): m is string => typeof m === "string") : [],
  }
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await verifyAdmin(req)
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const { id } = await params
  try {
    const snap = await adminDb.collection("aanvragen").doc(id).collection(PRODUCTEN).get()
    const akten = snap.docs
      .map((doc) => gekochtVan(doc.id, doc.data()))
      .filter((a): a is KikAkteGekocht => a !== null)
      .sort((a, b) => b.gekochtOp - a.gekochtOp)
    return NextResponse.json({ akten })
  } catch (err) {
    console.error("[admin/kadaster/akte] listing failed:", err instanceof Error ? err.message : "unknown")
    return NextResponse.json({ error: "De opgevraagde akten konden niet worden geladen." }, { status: 500 })
  }
}

const UITLEG: Record<string, { status: number; error: string }> = {
  niet_geleverd: { status: 422, error: "Het Kadaster heeft geen akte geleverd." },
  niet_gekoppeld: { status: 409, error: "Uw aanmelding bij het Kadaster is niet meer geldig. Log opnieuw in." },
  geen_recht: { status: 403, error: "Uw account bij het Kadaster mag KIK Inzage niet gebruiken. De beheerder van Mijn Kadaster kan de dienst aanzetten en u het recht geven." },
  ongeldig: { status: 422, error: "Het Kadaster accepteert deze aanvraag niet. Controleer het register, het deel en het nummer." },
  niet_gevonden: { status: 404, error: "Het Kadaster kent deze akte niet. Controleer het register, het deel en het nummer." },
  storing: { status: 502, error: "Het Kadaster kan de akte nu niet leveren. Probeer het later opnieuw." },
  onbekend: { status: 504, error: "Er kwam geen antwoord van het Kadaster. Het is niet zeker of de akte is geleverd en in rekening gebracht. Kijk in Mijn Kadaster bij uw bestellingen voordat u het opnieuw opvraagt." },
  niet_opgehaald: { status: 502, error: "Het Kadaster heeft de akte geleverd, maar het bestand kon niet worden opgehaald. De akte staat in Mijn Kadaster bij uw bestellingen. Vraag haar niet opnieuw op." },
}

const BESTAND: Record<string, { ext: string; type: string }> = {
  pdf: { ext: "pdf", type: "application/pdf" },
  tif: { ext: "tif", type: "image/tiff" },
  zip: { ext: "zip", type: "application/zip" },
  anders: { ext: "bin", type: "application/octet-stream" },
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await verifyAdmin(req)
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const cfg = kikConfig()
  if (!cfg) return NextResponse.json({ error: "De koppeling met KIK Inzage van het Kadaster is nog niet ingesteld.", code: "niet_ingesteld" }, { status: 503 })

  const { id } = await params
  let body: Record<string, unknown> = {}
  try { const parsed = await req.json(); if (parsed && typeof parsed === "object") body = parsed as Record<string, unknown> } catch { /* refused below */ }

  const akte = leesAkte(body)
  if (!akte) return NextResponse.json({ error: "Vul het register, het deel en het nummer van de akte in, zoals Hyp4 55027/189.", code: "akte" }, { status: 400 })
  // The screen says it costs money and asks; without that answer nothing is ordered.
  if (body.bevestigd !== true) return NextResponse.json({ error: "Bevestig eerst dat u deze akte wilt opvragen.", code: "bevestigen" }, { status: 400 })

  const aanvraagRef = adminDb.collection("aanvragen").doc(id)
  let driveFolderId = ""
  try {
    const snap = await aanvraagRef.get()
    if (!snap.exists) return NextResponse.json({ error: "Aanvraag niet gevonden." }, { status: 404 })
    driveFolderId = text((snap.data() || {}).driveFolderId)
  } catch (err) {
    console.error("[admin/kadaster/akte] preparing failed:", err instanceof Error ? err.message : "unknown")
    return NextResponse.json({ error: "De akte opvragen is niet gelukt. Er is niets besteld." }, { status: 500 })
  }

  const token = await geldigToken(cfg, admin.uid)
  if (!token.ok) {
    return token.reden === "fout"
      ? NextResponse.json({ error: "Uw aanmelding bij het Kadaster kon niet worden gecontroleerd. Probeer het later opnieuw. Er is niets besteld." }, { status: 502 })
      : NextResponse.json({ error: "Log eerst in bij het Kadaster.", code: "niet_gekoppeld" }, { status: 409 })
  }

  const naam = akteNaam(akte)
  const docId = `${cfg.omgeving === "eto" ? "test-" : ""}${akteSleutel(akte)}`
  const ref = aanvraagRef.collection(PRODUCTEN).doc(docId)
  const now = Date.now()

  // One order at a time for this akte, and no second one by accident.
  let vorige: Record<string, unknown> | undefined
  try {
    const claim = await adminDb.runTransaction(async (tx) => {
      const d = (await tx.get(ref)).data()
      if (d && num(d.bezigTot) > now) return { soort: "bezig" as const }
      if (d && d.geleverd === true && body.opnieuw !== true) return { soort: "bestaat" as const, d }
      tx.set(ref, { ...(d || {}), product: "akte", akte: naam, omgeving: cfg.omgeving, bezigTot: now + BEZIG_MS })
      return { soort: "vrij" as const, d }
    })
    if (claim.soort === "bezig") return NextResponse.json({ error: "Deze akte wordt op dit moment al opgevraagd. Wacht even.", code: "bezig" }, { status: 409 })
    if (claim.soort === "bestaat") {
      return NextResponse.json({ error: "Deze akte is voor deze aanvraag al opgevraagd.", code: "bestaat", akte: gekochtVan(docId, claim.d) }, { status: 409 })
    }
    vorige = claim.d
  } catch (err) {
    console.error("[admin/kadaster/akte] claim failed:", err instanceof Error ? err.message : "unknown")
    return NextResponse.json({ error: "De akte opvragen is niet gelukt. Er is niets besteld." }, { status: 500 })
  }
  const laatLos = async () => {
    try {
      if (vorige && vorige.geleverd === true) await ref.update({ bezigTot: FieldValue.delete() })
      else await ref.delete()
    } catch { /* the claim runs out by itself */ }
  }

  const uit = await haalAkte(cfg, token.token, akte, { klantreferentie: `LP-${id.slice(0, 12)}`, gebruikeridentificatie: admin.uid })
  const log = (uitkomst: string, bewaard = false) => logActivity({
    action: "kadaster_product_gekocht",
    userId: admin.uid,
    userEmail: admin.email || "",
    targetId: id,
    targetType: "aanvraag",
    details: { product: "Akte", omgeving: cfg.omgeving, uitkomst, bewaard },
  })

  const doorNaam = text(admin.name) || (admin.email || "").split("@")[0]
  const aantal = (num(vorige?.aantal) || (vorige?.geleverd === true ? 1 : 0)) + 1

  if (!uit.ok && uit.reden === "niet_opgehaald") {
    // Delivered and charged, but the file is not here. Recorded as delivered,
    // so the screen shows it and it is not ordered a second time by accident.
    const stored = { product: "akte", akte: naam, omgeving: cfg.omgeving, geleverd: true, gekochtOp: now, door: admin.uid, doorNaam, ordernummer: uit.ordernummer || "", meldingen: uit.meldingen, bewaard: false, driveItemId: "", bestandsnaam: "", aantal }
    try { await ref.set(stored) } catch (err) { console.error("[admin/kadaster/akte] recording the order failed:", err instanceof Error ? err.message : "unknown") }
    await log("niet_opgehaald")
    return NextResponse.json({ error: UITLEG.niet_opgehaald.error, code: "niet_opgehaald", akte: gekochtVan(docId, stored), meldingen: uit.meldingen }, { status: UITLEG.niet_opgehaald.status })
  }
  if (!uit.ok) {
    await laatLos()
    await log(uit.reden)
    const uitleg = UITLEG[uit.reden]
    return NextResponse.json({ error: uitleg.error, code: uit.reden, meldingen: uit.meldingen }, { status: uitleg.status })
  }

  // The akte is delivered (and charged). From here on nothing may lose it.
  const soort = BESTAND[uit.soort]
  const dag = new Date(now).toISOString().slice(0, 10)
  const bestandsnaam = `${sanitizeDriveName(`Kadaster Akte ${naam.replace("/", "-")} ${dag}`)}.${soort.ext}`
  let driveItemId = ""
  if (cfg.omgeving === "productie" && driveFolderId) {
    try {
      const item = await uploadBufferToOneDriveItem(await getMsToken(), driveFolderId, bestandsnaam, uit.bestand, soort.type)
      driveItemId = item.id
    } catch (err) {
      console.error("[admin/kadaster/akte] putting the file in the dossier failed:", err instanceof Error ? err.message.slice(0, 200) : "unknown")
    }
  }
  const bewaard = !!driveItemId
  const stored = { product: "akte", akte: naam, omgeving: cfg.omgeving, geleverd: true, gekochtOp: now, door: admin.uid, doorNaam, ordernummer: uit.ordernummer, meldingen: uit.meldingen, bewaard, driveItemId, bestandsnaam, contentType: soort.type, aantal }
  try {
    await ref.set(stored)
  } catch (err) {
    console.error("[admin/kadaster/akte] recording the order failed:", err instanceof Error ? err.message : "unknown")
  }
  await log("geleverd", bewaard)

  return NextResponse.json({
    akte: gekochtVan(docId, stored),
    bestandsnaam,
    contentType: soort.type,
    // Only when the file is not in the dossier: the one chance to save it.
    bestand: bewaard ? undefined : uit.bestand.toString("base64"),
  })
}
