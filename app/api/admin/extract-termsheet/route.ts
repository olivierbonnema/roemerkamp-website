import { NextRequest, NextResponse } from "next/server"
import { adminAuth, adminDb } from "@/lib/firebase-admin"
// The aanvraag dossier lives in the SHARED SharePoint library (since 2026-06-05);
// aanvraag.driveFolderId is an item id on THAT drive. Reading it through the
// personal-drive endpoints silently returned nothing, so the AI pre-fill ran
// without any dossier documents.
import { getMsToken, listFolderFiles, downloadFile } from "@/lib/onedrive-direct"
import { aiUitleg, vraagAi } from "@/lib/ai"
import { AI_LEZEN_UIT_TEKST, aiLezenAan } from "@/lib/ai-lezen"
import { pdfTekst } from "@/lib/pdf-tekst"
import {
  kiesBestanden, koppelObjecten, leesJson, leesObject, letterlijkIn, maskeer, stelSamen, voorgaandeHypotheken, MIN_TEKENS_TEKST,
  type GelezenObject, type KadasterFeiten, type Leessoort, type Leesverslag, type NietGelezen, type NietGelezenReden, type Stuk,
} from "@/lib/dossier-lezen"
import { akteOmschrijvingen, hoortBij, isAkteVanLevering, isNotarieleAkte, plaatsOmschrijvingen, type AkteBron } from "@/lib/akte-omschrijving"
import { leesHypotheekinformatie, type Hypotheekinformatie } from "@/lib/kadaster-hypotheek"
import { metLidwoord } from "@/lib/lidwoord"
import { leesBestandUit, leesRecord, nogGeldig, recordId, stukAlsTekst, STUKKEN } from "@/lib/dossier-uitlezen"
import { LEGAL_NAME } from "@/lib/company"
import { buildExtraAflossen } from "@/lib/generators/form-defaults"
import { applyQuoteToTermsheet } from "@/lib/generators/quote-to-termsheet"
import type { SavedQuote } from "@/lib/generators/quote-generator"

// Reading a full dossier and asking the model about it takes longer than a
// short request; the achtergrondcheck has the same room.
export const maxDuration = 300

const ADMIN_DOMAIN = (process.env.ADMIN_DOMAIN || "").toLowerCase()

async function verifyAdmin(req: NextRequest) {
  const auth = req.headers.get("authorization")
  if (!auth?.startsWith("Bearer ")) return null
  try {
    const decoded = await adminAuth.verifyIdToken(auth.slice(7))
    if (!ADMIN_DOMAIN || !decoded.email?.toLowerCase().endsWith(`@${ADMIN_DOMAIN}`)) return null
    return decoded
  } catch {
    return null
  }
}

async function extractTextFromDocx(buffer: Buffer): Promise<string> {
  const mammoth = await import("mammoth")
  const result = await mammoth.extractRawText({ buffer })
  return result.value || ""
}

// How many scans or photos one pre-fill lets the model look at. The rest is
// named as not read; "Gegevens extraheren" reads them all, and what it read is
// used here without asking the model again.
const MAX_SCANS = 4

interface Scans {
  over: number
  // The records of what was read before (lib/dossier-uitlezen.ts); null for a
  // file the adviser added in the window, which is not in the dossier.
  stukken: FirebaseFirestore.CollectionReference | null
}

type Bestand = { name: string; id: string; size: number; mimeType: string; soort: Leessoort }
type Gelezen = { tekst: string; scan?: true } | { reden: NietGelezenReden }

// A scan or a photo has no text. The model looks at the document itself and
// reads its fields (Olivier, 2026-12-08: scans may go to the model); those
// fields, as lines of text, are what the pre-fill then works with. Nothing in
// a scan can be masked before the model sees it; what comes back is masked.
async function leesScan(buffer: Buffer, file: Bestand, scans: Scans): Promise<Gelezen> {
  const ref = file.id && scans.stukken ? scans.stukken.doc(recordId(file.id)) : null
  if (ref) {
    const oud = leesRecord(ref.id, (await ref.get()).data())
    if (nogGeldig(oud, file)) return { tekst: stukAlsTekst(oud), scan: true }
  }
  // A scan can only be read by the model.
  if (!aiLezenAan()) return { reden: "ai_uit" }
  if (scans.over <= 0) return { reden: "scan" }
  scans.over--
  const uit = await leesBestandUit(file, { haal: async () => buffer })
  if (uit.record.status !== "gelezen") return { reden: uit.record.reden ?? "ai" }
  if (ref) await ref.set(uit.record).catch(() => {})
  return { tekst: stukAlsTekst(uit.record), scan: true }
}

// The text of one document, or why there is none.
async function leesBestand(buffer: Buffer, file: Bestand, scans: Scans): Promise<Gelezen> {
  try {
    if (file.soort === "afbeelding") return await leesScan(buffer, file, scans)
    if (file.soort === "pdf") {
      const uit = await pdfTekst(buffer)
      if (!uit.ok) {
        console.error("extract-termsheet: a pdf could not be read:", uit.fout)
        return { reden: "fout" }
      }
      return uit.tekst.replace(/\s/g, "").length < MIN_TEKENS_TEKST ? await leesScan(buffer, file, scans) : { tekst: uit.tekst }
    }
    const tekst = file.soort === "docx" ? await extractTextFromDocx(buffer) : buffer.toString("utf-8")
    return tekst.trim() ? { tekst } : { reden: "fout" }
  } catch (err) {
    console.error("extract-termsheet: a document could not be read:", err instanceof Error ? err.message.slice(0, 200) : "unknown")
    return { reden: "fout" }
  }
}

interface AanvraagData {
  naam?: string
  aanvragerType?: string
  bedrijfsnaam?: string
  kvkNummer?: string
  telefoon?: string
  adres?: string
  objectType?: string
  objectAdres?: string
  objectPostcode?: string
  objectPlaats?: string
  objectWaarde?: string
  huurinkomsten?: string
  leningDoel?: string
  leningBedrag?: string
  looptijd?: string
  eigenInbreng?: string
  bestaandeSchulden?: string
  aflossingstype?: string
  medeNaam?: string
  medeEmail?: string
  objects?: { objectAdres?: string; objectPostcode?: string; objectPlaats?: string; objectWaarde?: string }[]
  [key: string]: unknown
}

function splitAddress(fullAddress: string): { street: string; postalCode: string; city: string } {
  const trimmed = (fullAddress || "").trim()
  const pcMatch = trimmed.match(/(\d{4}\s?[A-Za-z]{2})\s+(?:te\s+)?(.+)$/i)
  if (pcMatch) {
    const street = trimmed.slice(0, pcMatch.index).replace(/,\s*$/, "").trim()
    return { street, postalCode: pcMatch[1].trim(), city: pcMatch[2].trim() }
  }
  const teMatch = trimmed.match(/^(.+?)\s+te\s+(.+)$/i)
  if (teMatch) {
    return { street: teMatch[1].replace(/,\s*$/, "").trim(), postalCode: "", city: teMatch[2].trim() }
  }
  return { street: trimmed, postalCode: "", city: "" }
}

const EMAIL_TO_NAME: Record<string, string> = {
  "olivier@langefa.nl": "Olivier Bonnema",
  "marco@langefa.nl": "Marco Lange",
  "christian@langefa.nl": "Christian de Vries",
}

function getLastName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/)
  if (parts.length <= 1) return parts[0] || ""
  // Find the last name - skip known prefixes like "de", "van", "het", etc. but include them in result
  const prefixes = new Set(["de", "van", "het", "der", "den", "ten", "ter", "la", "le", "du"])
  let lastNameStart = parts.length - 1
  while (lastNameStart > 0 && prefixes.has(parts[lastNameStart - 1].toLowerCase())) {
    lastNameStart--
  }
  const lastName = parts.slice(lastNameStart).join(" ")
  // Capitalize first letter of actual surname (after prefixes)
  const prefixPart = parts.slice(lastNameStart, parts.length - 1).join(" ")
  const surnamePart = parts[parts.length - 1]
  if (prefixPart) {
    return prefixPart.charAt(0).toUpperCase() + prefixPart.slice(1).toLowerCase() + " " + surnamePart.charAt(0).toUpperCase() + surnamePart.slice(1)
  }
  return lastName.charAt(0).toUpperCase() + lastName.slice(1)
}

function guessGender(name: string): "male" | "female" | "unknown" {
  const first = name.trim().split(/\s+/)[0].toLowerCase()
  const femaleNames = new Set([
    "anna", "anne", "anke", "anouk", "astrid", "bianca", "charlotte", "claire", "claudia",
    "daniëlle", "danielle", "daphne", "denise", "diana", "dominique", "emma", "esther", "eva",
    "femke", "fleur", "francesca", "griet", "hanna", "helena", "ilse", "inge", "ingrid",
    "iris", "janet", "janneke", "jessica", "jolien", "judith", "julia", "karen", "katja",
    "kim", "laura", "lieke", "linda", "lisa", "lotte", "maaike", "manon", "maria", "marieke",
    "marjan", "marlies", "martine", "melissa", "merel", "miranda", "monique", "nadia", "nathalie",
    "nicole", "nina", "noortje", "petra", "renate", "roos", "sandra", "sanne", "sarah", "silvia",
    "simone", "sophie", "susan", "suzanne", "sylvia", "tamara", "tessa", "wendy", "yvonne", "zara",
  ])
  const maleNames = new Set([
    "adam", "alexander", "arjan", "bas", "bob", "bram", "casper", "christian", "daan", "daniel",
    "david", "demy", "dennis", "diederik", "dirk", "erik", "erwin", "florian", "frank", "geert",
    "gerrit", "hans", "harm", "hendrik", "henk", "hugo", "jack", "jan", "jasper", "jeroen",
    "joost", "jurgen", "kees", "kevin", "lars", "leon", "lucas", "luuk", "maarten", "marc",
    "marco", "mark", "martijn", "matthijs", "max", "michiel", "nick", "niels", "olivier", "paul",
    "peter", "pieter", "remco", "rick", "rob", "robert", "robin", "ruben", "sander", "sebastian",
    "stefan", "stijn", "thijs", "thomas", "tim", "tom", "vincent", "wim", "wouter",
    "patrick", "rené", "rene",
  ])
  if (femaleNames.has(first)) return "female"
  if (maleNames.has(first)) return "male"
  return "unknown"
}

function buildSalutation(names: string[]): string {
  const parts = names.map((name) => {
    const gender = guessGender(name)
    const lastName = getLastName(name)
    if (gender === "female") return { prefix: "mevrouw", lastName }
    if (gender === "male") return { prefix: "heer", lastName }
    return { prefix: "heer/mevrouw", lastName }
  })

  // If all share the same last name, combine: "heer en mevrouw De Zeeuw"
  const uniqueLastNames = [...new Set(parts.map(p => p.lastName))]
  if (parts.length === 2 && uniqueLastNames.length === 1) {
    return `${parts[0].prefix} en ${parts[1].prefix} ${uniqueLastNames[0]}`
  }

  return parts.map(p => `${p.prefix} ${p.lastName}`).join(" en ")
}

function generateReferenceCode(name: string): string {
  const year = new Date().getFullYear()
  // Take initials from name parts (first letter of each word, skip prefixes)
  const prefixes = new Set(["de", "van", "het", "der", "den", "ten", "ter", "la", "le", "du"])
  const parts = name.trim().split(/\s+/).filter(p => !prefixes.has(p.toLowerCase()))
  let code = parts.map(p => p.charAt(0).toUpperCase()).join("")
  // Ensure exactly 3 characters
  if (code.length > 3) code = code.slice(0, 3)
  while (code.length < 3) code += "X"
  return `LA-${year}-${code}`
}

function mapDirectFields(aanvraag: AanvraagData, settings: Record<string, string>, adminEmail?: string) {
  const today = new Date().toISOString().slice(0, 10)

  const borrowerType = aanvraag.aanvragerType === "Particulier" ? "privepersoon" as const : "bv" as const
  const parsed = splitAddress(aanvraag.adres || "")

  // If splitAddress couldn't find postcode/city, try to get them from objects
  if (!parsed.postalCode || !parsed.city) {
    const aanvraagObjects = (aanvraag.objects as { objectAdres?: string; objectPostcode?: string; objectPlaats?: string; adres?: string; postcode?: string; plaats?: string }[]) || []
    // Check if borrower street matches any object address - if so, use that object's postcode/city
    for (const obj of aanvraagObjects) {
      const objAdres = obj.objectAdres || obj.adres || ""
      const objPostcode = obj.objectPostcode || obj.postcode || ""
      const objPlaats = obj.objectPlaats || obj.plaats || ""
      if (objAdres && parsed.street && objAdres.toLowerCase().trim() === parsed.street.toLowerCase().trim()) {
        if (!parsed.postalCode && objPostcode) parsed.postalCode = objPostcode
        if (!parsed.city && objPlaats) parsed.city = objPlaats
        break
      }
    }
    // If still no match by street, fall back to single-object fields
    if (!parsed.postalCode && aanvraag.objectPostcode) {
      const objAdres = aanvraag.objectAdres || ""
      if (objAdres && parsed.street && objAdres.toLowerCase().trim() === parsed.street.toLowerCase().trim()) {
        parsed.postalCode = aanvraag.objectPostcode
        if (!parsed.city && aanvraag.objectPlaats) parsed.city = aanvraag.objectPlaats
      }
    }
  }

  const hasCoBorrower = !!aanvraag.medeNaam

  // For multiple borrowers, only fill address on the LAST borrower
  const borrowers: Record<string, unknown>[] = [{
    type: borrowerType,
    name: borrowerType === "privepersoon" ? (aanvraag.naam || "") : "",
    bvName: borrowerType === "bv" ? (aanvraag.bedrijfsnaam || "") : undefined,
    address: hasCoBorrower ? "" : parsed.street,
    postalCode: hasCoBorrower ? "" : parsed.postalCode,
    city: hasCoBorrower ? "" : parsed.city,
  }]

  if (hasCoBorrower) {
    borrowers.push({
      type: "privepersoon",
      name: aanvraag.medeNaam,
      address: parsed.street,
      postalCode: parsed.postalCode,
      city: parsed.city,
    })
  }

  const doelMap: Record<string, string> = {
    "aankoopfinanciering": "de aankoop van een beleggingspand",
    "herfinanciering": "een herfinanciering",
    "overbruggingsfinanciering": "een overbrugging",
    "ontwikkelfinanciering": "een verbouwing",
    "renovatiefinanciering": "een verbouwing",
  }

  const aflossingsMap: Record<string, string> = {
    "aflossingsvrij": "Aflossingsvrij: ineens aan het einde van de looptijd.",
    "annuïtair": "Annuïtair: aflossing gedurende de looptijd van de lening.",
    "lineair": "Annuïtair: aflossing gedurende de looptijd van de lening.",
    "bullet": "Aflossingsvrij: ineens aan het einde van de looptijd.",
  }

  const loanAmount = parseInt(aanvraag.leningBedrag || "0", 10) || 0
  const looptijdRaw = aanvraag.looptijd || ""
  const looptijdMonths = parseInt(looptijdRaw, 10) || 0

  const aanvraagObjects = (aanvraag.objects as { objectAdres?: string; objectPostcode?: string; objectPlaats?: string; objectWaarde?: string; adres?: string; postcode?: string; plaats?: string }[]) || []
  const objects: Record<string, unknown>[] = []
  if (aanvraagObjects.length > 0) {
    for (const obj of aanvraagObjects) {
      const adres = obj.objectAdres || obj.adres || ""
      const plaats = obj.objectPlaats || obj.plaats || ""
      const postcode = obj.objectPostcode || obj.postcode || ""
      // Format: "Straat 33, 1234 AB Stad"
      const addr = [adres, [postcode, plaats].filter(Boolean).join(" ")].filter(Boolean).join(", ")
      objects.push({ description: "", address: addr, hypotheekRank: "1e", priorLienholders: [] })
    }
  } else {
    const postcode = aanvraag.objectPostcode || ""
    const plaats = aanvraag.objectPlaats || ""
    const objectAddr = [aanvraag.objectAdres, [postcode, plaats].filter(Boolean).join(" ")].filter(Boolean).join(", ")
    objects.push({ description: "", address: objectAddr, hypotheekRank: "1e", priorLienholders: [] })
  }

  const halfLooptijd = looptijdMonths > 0 ? Math.ceil(looptijdMonths / 2) : 0
  const extraAflossenText = halfLooptijd > 0 ? buildExtraAflossen(halfLooptijd) : undefined

  // Advisor name from logged-in email
  const advisorFromEmail = adminEmail ? EMAIL_TO_NAME[adminEmail.toLowerCase()] : undefined
  const advisorName = advisorFromEmail || settings.advisorName || ""

  // Auto-generate salutation from borrower names
  const allNames = [aanvraag.naam, aanvraag.medeNaam].filter(Boolean) as string[]
  const autoSalutation = allNames.length > 0 ? buildSalutation(allNames) : ""

  // Auto-generate reference code from first borrower name
  const refCode = generateReferenceCode(aanvraag.naam || "")

  return {
    borrowers,
    objects,
    loanParts: [{ amount: loanAmount, typeLabel: "Lening bij aanvang" }],
    loanAmount,
    advisorName,
    reference: refCode,
    phone: settings.advisorPhone || "+31 23 517 31 00",
    email: settings.advisorEmail || "info@langefa.nl",
    city: "Haarlem",
    date: today,
    salutation: autoSalutation,
    kredietgever: settings.companyName || LEGAL_NAME,
    geldverstrekker: `Bemiddeling via ${LEGAL_NAME}`,
    doelFinanciering: doelMap[(aanvraag.leningDoel || "").toLowerCase()] || "een herfinanciering",
    typeFaciliteit: "Zakelijke Vastgoedfinanciering",
    valuta: "Euro (€)",
    looptijd: looptijdMonths > 0 ? `${looptijdMonths} maanden` : "",
    aflossing: aflossingsMap[(aanvraag.aflossingstype || "").toLowerCase()] || "Aflossingsvrij: ineens aan het einde van de looptijd.",
    rentePct: 0,
    notaris: settings.notaris || "Smith Boeser van Grafhorst notarissen te Haarlem",
    signingAdvisor: settings.advisorName || "",
    ...(extraAflossenText ? { extraAflossen: extraAflossenText } : {}),
  }
}

const EXTRACTION_PROMPT = `You are extracting structured data from financial documents for a Dutch mortgage/loan termsheet.

Given the document text below, extract any information that can fill these fields. Only return fields where you find clear, specific information. Return a JSON object.

Fields to extract:

BORROWER DETAILS:
- borrowerNames: array of { fullName (including ALL last names, e.g. "Van der Berg-De Vries"), initials (e.g. "G.J.M.M.") } for each borrower/applicant found in documents. Include initials only if explicitly stated in a document (ID, KvK extract, etc.), do not guess initials.
- borrowerPostalCode: postal code of the borrower (format: "1234 AB")
- borrowerCity: city of the borrower
- borrowerAddress: street name + house number ONLY (no postal code, no city, e.g. "Kerkstraat 12")
- salutation: how to address the borrower(s) formally in Dutch (e.g., "de heer Jansen en mevrouw De Vries")
- bvVertegenwoordiger: name of the person representing the BV (if applicable)
- bvVertegenwoordigerSalut: "Dhr." or "Mevr." for the representative
- holdingBV: true if there's a holding BV structure
- holdingName: name of the holding BV
- kvkNummer: KvK registration number

COLLATERAL OBJECTS (there may be MULTIPLE properties):
- objects: array with one entry per property that serves as collateral. Per entry:
  - address: short, "street number, city"
  - postalCode
  - kadastraleOmschrijving: the description of the property as the notary wrote it in a deed. COPY IT LITERALLY, word for word and in the same order, from the akte van levering (when there is none: from a hypotheekakte or a koopovereenkomst). It starts at the kind of property (for example "het woonhuis met ondergrond en tuin"), runs through "plaatselijk bekend ..." and "kadastraal bekend gemeente ..., sectie ..., nummer ..." and ends after the size ("groot ..."), including the size between brackets when the deed has it. Do not shorten it, do not reorder it, do not correct spelling or old-fashioned wording, do not add anything, and never build it yourself from loose facts such as an address and a parcel number. Leave this field out when no document holds such a description for this property.
  - kadastraleAanduiding: gemeente, sectie and nummer as the Kadaster writes them (for example "Voorbeeldstad B 1234"), from the Kadaster document or the deed
  - eigenaren: array with the name of every owner (gerechtigde) according to the document "eigendomsinformatie" of the Kadaster ("Kadastraal bericht eigendom"), with the right and share when stated (for example "J. Jansen (eigendom, 1/2)")
  - hypotheekinformatieGelezen: true only when the documents hold "hypotheekinformatie" of the Kadaster ("Hypothecair bericht object") for THIS property
  - bestaandeHypotheken: array of { hypotheekhouder, bedrag (number: the registered amount in euros), datum (as written) } for every mortgage that document names. Empty array when it names none.
  - beslagen: array of { beslaglegger, bedrag (number, or null when not stated), datum } for every beslag that document names. Empty array when it names none.
- priorLienholders: array of { name, inschrijving (number), currentOwed (number) }: the lenders that will KEEP a mortgage ranking before the new one
- hypotheekRank: "1e", "2e", "3e", or "4e": the rank of the NEW mortgage. Only when a document (an offer, an e-mail, internal notes) says so. Never work it out from the mortgages that are registered now: they are often repaid with the new loan.

FINANCIAL TERMS (check email threads carefully for these):
- rentePct: annual interest rate as a number (e.g., 7.5). Look for percentages mentioned in email discussions, offer letters, or internal notes.
- entreeAfsluit: closing/afsluitkosten in euros (number)
- entreeOpstart: startup/opstartkosten in euros (number)
- doelFinanciering: the purpose, one of: "de aankoop van een beleggingspand", "een herfinanciering", "een overbrugging", "een verbouwing"

DOCUMENT INVENTORY:
- receivedDocuments: array of document filenames/types that were uploaded or referenced as received. List each document you see in the input, categorized by standard Dutch financial document names where possible. Use these standard names:
  - "Geldig legitimatiebewijs van de kredietnemer" (ID/passport/identity card)
  - "Bewijs van eigendom object [N]" (ownership proof, kadaster extract)
  - "Aangifte inkomstenbelasting van de kredietnemer" (tax return)
  - "Actueel taxatierapport van het onderpand" (valuation report)
  - "Koopovereenkomst" (purchase agreement)
  - "Huurovereenkomst(en)" (rental agreement)
  - "KvK-uittreksel" (chamber of commerce extract)
  - "Jaarrekening(en)" (annual accounts)
  - "Bankafschriften" (bank statements)
  - "WOZ-beschikking" (property tax valuation)
  - "Hypotheekakte" (mortgage deed)
  - "Recente salarisstrook" (recent payslip)
  If a document doesn't match these categories, use a descriptive Dutch name.

Only include fields where you found clear data. Do not guess or infer. Return valid JSON only, no markdown.`

export async function POST(req: NextRequest) {
  const admin = await verifyAdmin(req)
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  try {
    const formData = await req.formData()
    const aanvraagId = formData.get("aanvraagId") as string | null
    const extraText = formData.get("extraText") as string | null

    if (!aanvraagId) {
      return NextResponse.json({ error: "aanvraagId is required" }, { status: 400 })
    }

    const uploadedFiles: { name: string; buffer: Buffer; mimeType: string }[] = []
    for (const [key, value] of formData.entries()) {
      if (key === "files" && value instanceof File) {
        const bytes = await value.arrayBuffer()
        uploadedFiles.push({ name: value.name, buffer: Buffer.from(bytes), mimeType: value.type })
      }
    }

    const aanvraagDoc = await adminDb.collection("aanvragen").doc(aanvraagId).get()
    if (!aanvraagDoc.exists) {
      return NextResponse.json({ error: "Aanvraag not found" }, { status: 404 })
    }
    const aanvraag = aanvraagDoc.data() as AanvraagData

    const settingsDoc = await adminDb.collection("settings").doc("general").get()
    const settings = (settingsDoc.exists ? settingsDoc.data() : {}) as Record<string, string>

    const directFields = mapDirectFields(aanvraag, settings, admin.email || undefined)

    // What was read and what was not, for the banner above the form. Nothing
    // in this route fails without ending up here.
    const gelezen: Stuk[] = []
    const nietGelezen: NietGelezen[] = []
    const dossierNamen: string[] = []

    // The names, as in `gelezen`, of what was read from a scan or a photo.
    const scans: string[] = []
    const scanTeller: Scans = { over: MAX_SCANS, stukken: null }

    // Documents the adviser added in the window itself go first.
    for (const uf of uploadedFiles) {
      const keuze = kiesBestanden([{ name: uf.name, id: "", mimeType: uf.mimeType || "", size: uf.buffer.length }])
      if (!keuze.lezen.length) { nietGelezen.push(...keuze.nietGelezen); continue }
      const uit = await leesBestand(uf.buffer, keuze.lezen[0], scanTeller)
      if ("tekst" in uit) {
        gelezen.push({ naam: `${uf.name} (toegevoegd)`, tekst: uit.tekst })
        if (uit.scan) scans.push(`${uf.name} (toegevoegd)`)
      } else nietGelezen.push({ naam: uf.name, reden: uit.reden })
    }

    if (aanvraag.driveFolderId) {
      try {
        const msToken = await getMsToken()
        const keuze = kiesBestanden(await listFolderFiles(msToken, aanvraag.driveFolderId as string))
        nietGelezen.push(...keuze.nietGelezen)
        scanTeller.stukken = adminDb.collection("aanvragen").doc(aanvraagId).collection(STUKKEN)
        // A few at a time: a full dossier is thirty downloads.
        for (let i = 0; i < keuze.lezen.length; i += 4) {
          const groep = keuze.lezen.slice(i, i + 4)
          const uitkomsten = await Promise.all(groep.map(async (file) => {
            try {
              return await leesBestand(await downloadFile(msToken, file.id), file, scanTeller)
            } catch (err) {
              console.error("extract-termsheet: a document could not be fetched:", err instanceof Error ? err.message.slice(0, 200) : "unknown")
              return { reden: "fout" as const }
            }
          }))
          groep.forEach((file, j) => {
            const uit = uitkomsten[j]
            if ("tekst" in uit) {
              gelezen.push({ naam: file.name, tekst: uit.tekst }); dossierNamen.push(file.name)
              if (uit.scan) scans.push(file.name)
            } else nietGelezen.push({ naam: file.name, reden: uit.reden })
          })
        }
      } catch (err) {
        // Continue with the directly-supplied fields, but make the failure
        // visible: silently swallowing it is how the wrong-drive bug stayed
        // hidden — the pre-fill just quietly ran without any dossier documents.
        console.error("extract-termsheet: reading the dossier folder failed:", err)
        nietGelezen.push({ naam: "de dossiermap", reden: "fout" })
      }
    }

    // What goes to the model is masked first, and `stukken` is exactly what the
    // model sees of each document: the check of a kadastrale omschrijving below
    // compares against that.
    const samen = stelSamen(gelezen.map((s) => ({ naam: s.naam, tekst: maskeer(s.tekst) })))
    for (const naam of samen.geenRuimte) nietGelezen.push({ naam, reden: "geen_ruimte" })
    let documentText = samen.tekst
    if (extraText) {
      documentText += `\n\n--- Extra context (email/notes) ---\n${maskeer(extraText.slice(0, 10000))}`
    }

    let aiExtracted: Record<string, unknown> = {}
    let ai: Leesverslag["ai"] = null

    if (!aiLezenAan()) {
      // Switched off (lib/ai-lezen.ts): nothing goes to the model. The rules
      // further on still read the akte and the hypotheekinformatie.
      ai = { ok: false, uit: true, uitleg: AI_LEZEN_UIT_TEKST }
    } else if (documentText.trim().length > 50) {
      const objectsSummary = (directFields.objects as Record<string, unknown>[])
        .map((o, i) => `  Object ${i + 1}: ${o.address || "unknown"}`)
        .join("\n")
      const antwoord = await vraagAi({
        prompt: `${EXTRACTION_PROMPT}\n\nAlready known about the application:\n- Borrower 1: ${aanvraag.naam || "unknown"}\n- Co-applicant: ${aanvraag.medeNaam || "none"}\n- Type: ${aanvraag.aanvragerType || "unknown"}\n- Company: ${aanvraag.bedrijfsnaam || "n/a"}\n- Purpose: ${aanvraag.leningDoel || "unknown"}\n- Loan amount: ${aanvraag.leningBedrag || "unknown"}\n- Duration: ${aanvraag.looptijd || "unknown"} months\n- Objects (from application form):\n${objectsSummary}\n\nIMPORTANT: There may be MULTIPLE collateral properties. Check the application data and documents carefully for all properties. Use for each object the address of the application form when it is the same property.\nIMPORTANT: Check email threads for interest rate, closing costs (afsluitkosten), and startup costs (opstartkosten).\n\nDocument text:\n${documentText}`,
        maxTokens: 6000,
        timeoutMs: 180_000,
      })
      if (!antwoord.ok) {
        console.error("extract-termsheet: the model did not answer:", antwoord.reden, antwoord.melding)
        ai = { ok: false, uitleg: aiUitleg(antwoord) }
      } else {
        const json = leesJson(antwoord.tekst)
        if (json) {
          aiExtracted = json
          ai = { ok: true, model: antwoord.model }
        } else {
          console.error("extract-termsheet: the answer of the model was no JSON", antwoord.afgekapt ? "(cut off)" : "")
          ai = { ok: false, uitleg: antwoord.afgekapt ? "Het antwoord van de AI was te lang en is afgekapt." : "Het antwoord van de AI was niet leesbaar." }
        }
      }
    }

    const result = { ...directFields } as Record<string, unknown>
    const borrowers = result.borrowers as Record<string, unknown>[]

    // Merge borrower address details from AI - only fill on the LAST borrower (first stays empty for multi-borrower)
    if (aiExtracted.borrowerPostalCode || aiExtracted.borrowerCity || aiExtracted.borrowerAddress) {
      const lastBorrower = borrowers[borrowers.length - 1]
      if (lastBorrower) {
        if (aiExtracted.borrowerPostalCode && !lastBorrower.postalCode) lastBorrower.postalCode = aiExtracted.borrowerPostalCode
        if (aiExtracted.borrowerCity && !lastBorrower.city) lastBorrower.city = aiExtracted.borrowerCity
        if (aiExtracted.borrowerAddress && !lastBorrower.address) lastBorrower.address = aiExtracted.borrowerAddress
      }
    }

    // Merge better borrower names (with full last names and initials) from AI
    if (Array.isArray(aiExtracted.borrowerNames) && aiExtracted.borrowerNames.length > 0) {
      const aiNames = aiExtracted.borrowerNames as { fullName?: string; initials?: string }[]
      for (let i = 0; i < borrowers.length && i < aiNames.length; i++) {
        if (aiNames[i].fullName) borrowers[i].name = aiNames[i].fullName
        if (aiNames[i].initials) borrowers[i].initials = aiNames[i].initials
      }
    }

    if (aiExtracted.salutation) result.salutation = aiExtracted.salutation

    if (aiExtracted.bvVertegenwoordiger) {
      if (borrowers[0]) {
        borrowers[0].vertegenwoordiger = aiExtracted.bvVertegenwoordiger
        if (aiExtracted.bvVertegenwoordigerSalut) borrowers[0].vertegenwoordigerSalut = aiExtracted.bvVertegenwoordigerSalut
      }
    }

    if (aiExtracted.holdingBV) {
      if (borrowers[0]) {
        borrowers[0].holdingBV = true
        if (aiExtracted.holdingName) borrowers[0].holdingName = aiExtracted.holdingName
      }
    }

    // Merge AI objects (may contain more properties than direct mapping found).
    // Each one goes to the onderpand with the same street and house number, not
    // to the one at the same position: see koppelObjecten.
    const objects = result.objects as Record<string, unknown>[]
    const omschrijvingen: Leesverslag["omschrijvingen"] = []
    const kadaster: KadasterFeiten[] = []
    const aiObjects = (Array.isArray(aiExtracted.objects) ? aiExtracted.objects : [])
      .map(leesObject)
      .filter((o): o is GelezenObject => o !== null && !!(o.address || o.kadastraleOmschrijving || o.feiten))
    const plek = koppelObjecten(objects.map((o) => String(o.address || "")), aiObjects.map((o) => o.address))
    aiObjects.forEach((ao, i) => {
      let doel: Record<string, unknown>
      const p = plek[i]
      if (p !== null) {
        doel = objects[p]
        if (ao.kadastraleOmschrijving) doel.description = ao.kadastraleOmschrijving
        if (ao.address) doel.address = ao.address
        if (ao.postalCode && !doel.postalCode) doel.postalCode = ao.postalCode
      } else {
        doel = { description: ao.kadastraleOmschrijving, address: ao.address, postalCode: ao.postalCode, hypotheekRank: "1e", priorLienholders: [] }
        objects.push(doel)
      }
      const adres = String(doel.address || ao.address || `onderpand ${objects.indexOf(doel) + 1}`)
      // The model is told to copy the omschrijving from the deed. A copy is
      // found back in a document word for word; when it is not, the adviser is told.
      if (ao.kadastraleOmschrijving) omschrijvingen.push({ adres, letterlijkUit: letterlijkIn(ao.kadastraleOmschrijving, samen.stukken) })
      if (ao.feiten) kadaster.push({ ...ao.feiten, adres })
    })
    // The kadastrale omschrijving out of a notarial deed, by rule and without
    // the model (lib/akte-omschrijving.ts): it is cut out of the full text of
    // the deed, so it cannot be rephrased, and it is there when the model is
    // not. It goes over what the model gave for the same onderpand.
    const aktes: AkteBron[] = gelezen
      .filter((g) => !scans.includes(g.naam) && isNotarieleAkte(g.tekst))
      .map((g) => ({ naam: g.naam, levering: isAkteVanLevering(g.tekst), items: akteOmschrijvingen(g.tekst) }))
    const geplaatst = plaatsOmschrijvingen(objects.map((o) => String(o.address || "")), aktes)
    geplaatst.perObject.forEach((g, i) => {
      if (!g) return
      const adres = String(objects[i].address || `onderpand ${i + 1}`)
      const al = omschrijvingen.findIndex((o) => o.adres === adres)
      // The rule is not sure of this one and the model gave a copy that is
      // found back word for word in a document with text: that one stays.
      const vanAi = al === -1 ? null : omschrijvingen[al]
      if (!g.zeker && vanAi?.letterlijkUit && !scans.includes(vanAi.letterlijkUit)) return
      objects[i].description = g.delen.join("; ")
      const melding = { adres, letterlijkUit: g.uit, regel: true, zeker: g.zeker, aantal: g.aantal }
      if (al === -1) omschrijvingen.push(melding)
      else omschrijvingen[al] = melding
    })

    // Hypotheekinformatie of the Kadaster, read by rule and without the model
    // (lib/kadaster-hypotheek.ts): the mortgages and beslagen on an onderpand.
    // The overview belongs to the onderpand whose street and house number it
    // names; with one onderpand and one overview they belong together. What
    // the rule read goes over what the model said about the same onderpand.
    const overzichten = gelezen
      .filter((g) => !scans.includes(g.naam))
      .map((g) => ({ naam: g.naam, info: leesHypotheekinformatie(g.tekst) }))
      .filter((x): x is { naam: string; info: Hypotheekinformatie } => x.info !== null)
    overzichten.forEach(({ naam, info }) => {
      let i = objects.findIndex((o) => hoortBij(info.locatie, String(o.address || "")))
      if (i === -1 && objects.length === 1 && overzichten.length === 1) i = 0
      const adres = i === -1 ? [info.locatie, info.plaats].filter(Boolean).join(", ") || info.aanduiding : String(objects[i].address || `onderpand ${i + 1}`)
      const uitRegel = {
        aanduiding: info.aanduiding,
        hypotheken: info.hypotheken.map((h) => ({ hypotheekhouder: h.hypotheekhouder, bedrag: h.bedrag, datum: h.datum, stuk: h.stuk, ookOp: h.ookOp })),
        beslagen: info.beslagen.map((b) => ({ beslaglegger: b.beslaglegger, bedrag: b.bedrag, datum: b.datum })),
        geenHypotheken: info.hypotheken.length === 0 && info.zeker,
        geenBeslagen: info.beslagen.length === 0 && info.zeker,
        bron: naam,
        ...(info.zeker ? {} : { letOp: info.waarom }),
      }
      const al = kadaster.find((k) => k.adres === adres)
      if (al) Object.assign(al, uitRegel)
      else kadaster.push({ adres, eigenaren: [], ...uitRegel })
    })

    // A description that starts without an article gets one ("het
    // bedrijfsgebouw ..."): a deed can leave it out and a termsheet cannot.
    // It is not in the deed, so the report says which was added (lib/lidwoord.ts).
    objects.forEach((o, i) => {
      const adres = String(o.address || `onderpand ${i + 1}`)
      const melding = omschrijvingen.find((m) => m.adres === adres)
      const tekst = String(o.description || "")
      if (!melding || !tekst) return
      const delen = (geplaatst.perObject[i] && melding.regel ? geplaatst.perObject[i]!.delen : [tekst]).map(metLidwoord)
      o.description = delen.map((d) => d.tekst).join("; ")
      const toegevoegd = [...new Set(delen.map((d) => d.toegevoegd).filter(Boolean))]
      if (toegevoegd.length) melding.lidwoord = toegevoegd
      if (delen.some((d) => d.onbekend)) melding.zonderLidwoord = true
    })

    // The mortgages the Kadaster has on an onderpand go into the termsheet as
    // the mortgages that rank before the new one, with the lender and the
    // registered amount; the rank of the new mortgage follows from how many
    // there are (Olivier, 2026-12-08). The outstanding amount is not in the
    // Kadaster and is left for the adviser. A rank a document names for the
    // new mortgage goes over this, and so does a saved quote, further down.
    const overgenomen: NonNullable<Leesverslag["overgenomen"]> = []
    kadaster.forEach((k) => {
      const o = objects.find((x, i) => String(x.address || `onderpand ${i + 1}`) === k.adres)
      if (!o || k.hypotheken.length === 0) return
      const v = voorgaandeHypotheken(k.hypotheken)
      o.hypotheekRank = v.rang
      o.priorLienholders = v.priors
      overgenomen.push({ adres: k.adres, rang: v.rang, aantal: v.priors.length, meer: v.meer })
    })
    const rang = typeof aiExtracted.hypotheekRank === "string" && ["1e", "2e", "3e", "4e"].includes(aiExtracted.hypotheekRank) ? aiExtracted.hypotheekRank : ""
    if (rang && objects[0]) {
      objects[0].hypotheekRank = rang
      const eigen = overgenomen.findIndex((x) => x.adres === String(objects[0].address || "onderpand 1"))
      if (eigen !== -1) overgenomen.splice(eigen, 1)
      if (rang === "1e") objects[0].priorLienholders = []
      else if (Array.isArray(aiExtracted.priorLienholders) && aiExtracted.priorLienholders.length > 0) objects[0].priorLienholders = aiExtracted.priorLienholders
    }

    // Doel financiering from AI overrides fallback
    if (aiExtracted.doelFinanciering && typeof aiExtracted.doelFinanciering === "string") {
      result.doelFinanciering = aiExtracted.doelFinanciering
    }

    // Interest rate and monthly payment calculation
    if (typeof aiExtracted.rentePct === "number" && aiExtracted.rentePct > 0) {
      result.rentePct = aiExtracted.rentePct
      const loanAmount = directFields.loanAmount
      if (loanAmount > 0) {
        const monthlyRate = aiExtracted.rentePct / 100 / 12
        const monthlyInterest = Math.round(loanAmount * monthlyRate * 100) / 100
        result.termijnbedrag = monthlyInterest
      }
    }

    // Entreekosten
    if (typeof aiExtracted.entreeAfsluit === "number" || typeof aiExtracted.entreeOpstart === "number") {
      result.entreekosten = {
        afsluit: (aiExtracted.entreeAfsluit as number) || 0,
        opstart: (aiExtracted.entreeOpstart as number) || 0,
        annulering: (aiExtracted.entreeAfsluit as number) || 0,
      }
    }

    // Build voorafgaande condities from document inventory
    const allFileNames = [
      ...dossierNamen,
      ...uploadedFiles.map(f => f.name),
    ]
    const receivedDocs = Array.isArray(aiExtracted.receivedDocuments) ? aiExtracted.receivedDocuments as string[] : []
    const standardCondities = [
      "Geldig legitimatiebewijs van de kredietnemer",
      ...objects.map((_, i) => `Bewijs van eigendom object ${i + 1}`),
      "Aangifte inkomstenbelasting van de kredietnemer",
      "Actueel taxatierapport van het onderpand",
    ]
    for (const doc of receivedDocs) {
      if (!standardCondities.some(c => c.toLowerCase() === (doc || "").toLowerCase())) {
        standardCondities.push(doc)
      }
    }
    const voorafgaandeCondities = standardCondities.map(text => ({
      text,
      received: receivedDocs.some(rd => (rd || "").toLowerCase() === text.toLowerCase()),
    }))
    result.voorafgaandeCondities = voorafgaandeCondities

    // A quote saved on this aanvraag (Quote-mail dialog, "Opslaan") carries the
    // conditions the adviser already typed: rente, looptijd, kosten, depots,
    // onderpanden with rang and voorliggende hypotheken, geldnemers, stukken.
    // Lay it over the pre-fill LAST, so it wins over the generic defaults and
    // the AI's guesses, while the documents' own contribution (kadastrale
    // omschrijvingen, adressen, ontvangen stukken) stays. lib/generators/quote-to-termsheet.ts
    const overlay = applyQuoteToTermsheet(result, (aanvraag.quote as SavedQuote | undefined) ?? null)
    const termsheetData = overlay ? overlay.data : result
    // A saved quote can put its own rank and mortgages on an onderpand. What
    // the banner says was taken over from the Kadaster must still be true.
    const eind = ((termsheetData as Record<string, unknown>).objects as Record<string, unknown>[] | undefined) ?? []
    const nogWaar = overgenomen.filter((v) => eind.some((o, i) => String(o.address || `onderpand ${i + 1}`) === v.adres && o.hypotheekRank === v.rang && Array.isArray(o.priorLienholders) && o.priorLienholders.length === v.aantal))

    return NextResponse.json({
      termsheetData,
      source: {
        directFields: Object.keys(directFields).length,
        documentsProcessed: samen.stukken.length,
        aiFieldsExtracted: Object.keys(aiExtracted).length,
        filesUploaded: uploadedFiles.length,
        oneDriveFiles: allFileNames.length - uploadedFiles.length,
        fromQuote: overlay ? overlay.source : null,
        lezen: {
          gelezen: samen.stukken.map((st) => st.naam),
          ingekort: samen.ingekort,
          nietGelezen,
          scans: scans.filter((naam) => samen.stukken.some((st) => st.naam === naam)),
          ai,
          omschrijvingen,
          nietGeplaatst: geplaatst.nietGeplaatst,
          overgenomen: nogWaar,
          kadaster,
        } satisfies Leesverslag,
      },
    })
  } catch (err) {
    return NextResponse.json(
      { error: "Extraction failed", detail: err instanceof Error ? err.message : "unknown" },
      { status: 500 }
    )
  }
}
