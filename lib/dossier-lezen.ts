// Reading the documents of a dossier for the termsheet pre-fill: which files,
// in which order, how much of each, and whether what comes back can be trusted.
// Everything here is plain logic without a network, so it can be tested.
//
// Why this exists (2026-12-08): the pre-fill said it used "de bijbehorende
// documenten" while it read none of them. The pdf library was called the wrong
// way (lib/pdf-tekst.ts), the model was retired (lib/ai.ts), and what was left
// was cut off after the first 30.000 characters, about four documents. All of
// that failed without a word. From now on the answer says which documents were
// read, which were not and why, and whether the model answered.

export interface DossierBestand {
  name: string
  id: string
  mimeType: string
  size: number
}

export const MAX_BESTANDEN = 30
export const MAX_BESTAND_BYTES = 25_000_000
export const MAX_TEKENS_PER_STUK = 20_000
export const MAX_TEKENS_TOTAAL = 180_000
// Less text than this in a whole pdf means it is a scan: pictures of pages.
export const MIN_TEKENS_TEKST = 40

export type Leessoort = "pdf" | "docx" | "tekst" | "afbeelding"

const AFBEELDING: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif" }

/** The media type of a photo the model can look at, by the name of the file; "" for anything else. */
export function afbeeldingType(name: string): string {
  return AFBEELDING[name.toLowerCase().split(".").pop() || ""] || ""
}

export function leessoort(name: string, mimeType: string): Leessoort | null {
  const lower = name.toLowerCase()
  // A photo has no text. It can only be read by letting the model look at it.
  if (afbeeldingType(name)) return "afbeelding"
  if (lower.endsWith(".pdf") || mimeType === "application/pdf") return "pdf"
  if (lower.endsWith(".docx") || mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") return "docx"
  if (lower.endsWith(".txt") || lower.endsWith(".eml") || mimeType.startsWith("text/") || mimeType === "message/rfc822") return "tekst"
  return null
}

// "ai_uit": the document needs the model and reading with the model is switched off (lib/ai-lezen.ts).
export type NietGelezenReden = "soort" | "te_groot" | "te_veel" | "scan" | "fout" | "geen_ruimte" | "ai" | "ai_uit"

export interface NietGelezen {
  naam: string
  reden: NietGelezenReden
}

/** What the screen says about a document that was not read. */
export const NIET_GELEZEN_TEKST: Record<NietGelezenReden, string> = {
  soort: "dit soort bestand kan het portaal niet lezen",
  te_groot: "het bestand is te groot",
  te_veel: "er staan meer stukken in de map dan in een keer gelezen worden",
  scan: "het is een scan of foto en die is nog niet gelezen",
  ai: "de AI kon het niet lezen",
  ai_uit: "het lezen door de AI staat uit",
  fout: "het bestand kon niet worden geopend",
  geen_ruimte: "er was geen ruimte meer voor",
}

// The documents the termsheet leans on most go first, so they are never the
// ones that fall off the end: what the Kadaster delivered, deeds, the purchase
// agreement, the summary of the application, then the rest.
const VOORRANG: RegExp[] = [
  /kadaster|akte|levering|eigendom|hypothe|hyp[34]\b/i,
  /samenvatting|koop|taxatie|kvk|uittreksel|paspoort|legitimatie|identiteit|rijbewijs|\bid\b/i,
]

export function voorrang(name: string): number {
  const i = VOORRANG.findIndex((r) => r.test(name))
  return i === -1 ? VOORRANG.length : i
}

// What the portal itself puts in a dossier and is no document of the client:
// its own markers, and the Gegevensoverzicht it makes from the documents.
export function eigenBestand(name: string): boolean {
  return name.startsWith("_") || /^Gegevensoverzicht[- ]/i.test(name)
}

/**
 * Which files of the folder are read, in which order, and which are left out.
 * The portal's own files (eigenBestand) are skipped without a word.
 */
export function kiesBestanden(files: DossierBestand[], max = MAX_BESTANDEN): { lezen: (DossierBestand & { soort: Leessoort })[]; nietGelezen: NietGelezen[] } {
  const nietGelezen: NietGelezen[] = []
  const kandidaten: (DossierBestand & { soort: Leessoort })[] = []
  for (const f of files) {
    if (eigenBestand(f.name)) continue
    const soort = leessoort(f.name, f.mimeType || "")
    if (!soort) { nietGelezen.push({ naam: f.name, reden: "soort" }); continue }
    if (f.size >= MAX_BESTAND_BYTES) { nietGelezen.push({ naam: f.name, reden: "te_groot" }); continue }
    kandidaten.push({ ...f, soort })
  }
  const geordend = kandidaten
    .map((f, i) => ({ f, i, v: voorrang(f.name) }))
    .sort((a, b) => a.v - b.v || a.i - b.i)
    .map((x) => x.f)
  for (const f of geordend.slice(max)) nietGelezen.push({ naam: f.name, reden: "te_veel" })
  return { lezen: geordend.slice(0, max), nietGelezen }
}

/** Masks what may not go to the model: BSN, IBAN and document numbers. */
export function maskeer(text: string): string {
  return text
    .replace(/\b\d{9}\b/g, "[BSN-MASKED]")
    .replace(/\b[A-Z]{2}\d{2}[\s]?[A-Z]{4}[\s]?\d{4}[\s]?\d{4}[\s]?\d{4}[\s]?\d{2}\b/g, "[IBAN-MASKED]")
    // A Dutch IBAN, with or without spaces between its groups of four. The rule
    // here used to ask for ten digits in a row and let "NL91 ABNA 0417 1643 00"
    // through, which is how a bank statement prints it.
    .replace(/\bNL\d{2}\s?[A-Z]{4}(?:\s?\d){10}\b/g, "[IBAN-MASKED]")
    .replace(/\b[A-Z]{2}[A-Z0-9]{5,9}\d\b/g, "[DOCNR-MASKED]")
}

export interface Stuk {
  naam: string
  tekst: string
}

/**
 * Lays the documents after each other for the model, within a budget. `stukken`
 * holds exactly what the model gets to see of each document, so a check
 * afterwards compares against the same text.
 */
export function stelSamen(gelezen: Stuk[]): { tekst: string; stukken: Stuk[]; ingekort: string[]; geenRuimte: string[] } {
  const stukken: Stuk[] = []
  const ingekort: string[] = []
  const geenRuimte: string[] = []
  let totaal = 0
  for (const s of gelezen) {
    const ruimte = MAX_TEKENS_TOTAAL - totaal
    if (ruimte < 500) { geenRuimte.push(s.naam); continue }
    const max = Math.min(MAX_TEKENS_PER_STUK, ruimte)
    const tekst = s.tekst.length > max ? s.tekst.slice(0, max) : s.tekst
    if (tekst.length < s.tekst.length) ingekort.push(s.naam)
    stukken.push({ naam: s.naam, tekst })
    totaal += tekst.length
  }
  return { tekst: stukken.map((s) => `--- ${s.naam} ---\n${s.tekst}`).join("\n\n"), stukken, ingekort, geenRuimte }
}

/** The JSON object in an answer of the model, with or without a code fence around it. */
export function leesJson(antwoord: string): Record<string, unknown> | null {
  const kaal = antwoord.replace(/```json?\n?/g, "").replace(/```/g, "").trim()
  const pogingen = [kaal]
  const start = kaal.indexOf("{")
  const eind = kaal.lastIndexOf("}")
  if (start !== -1 && eind > start) pogingen.push(kaal.slice(start, eind + 1))
  for (const p of pogingen) {
    try {
      const v = JSON.parse(p)
      if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>
    } catch { /* next */ }
  }
  return null
}

// Letters and digits only. A pdf breaks a line in other places than the deed
// does, puts in double spaces and splits words with a hyphen at the end of a
// line; none of that changes what the text says.
export function skelet(s: string): string {
  return s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "")
}

/**
 * The name of the document that holds this text word for word, or null. This
 * is how a kadastrale omschrijving is checked: the model is told to copy it
 * from the deed, and a copy must be found back in the deed.
 */
export function letterlijkIn(tekst: string, stukken: Stuk[]): string | null {
  const zoek = skelet(tekst)
  if (zoek.length < 20) return null
  for (const s of stukken) if (skelet(s.tekst).includes(zoek)) return s.naam
  return null
}

const tekst = (v: unknown) => (typeof v === "string" ? v.trim() : "")
const getal = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0)
const lijst = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

// `stuk` and `ookOp` only when the overview was read by rule (lib/kadaster-hypotheek.ts).
export interface KadasterHypotheek { hypotheekhouder: string; bedrag: number; datum: string; stuk?: string; ookOp?: string[] }
export interface KadasterBeslag { beslaglegger: string; bedrag: number; datum: string }

/** What the documents of the Kadaster say about one onderpand, for the adviser to see. */
export interface KadasterFeiten {
  adres: string
  aanduiding: string
  eigenaren: string[]
  hypotheken: KadasterHypotheek[]
  beslagen: KadasterBeslag[]
  // true when the hypotheekinformatie was read and names no mortgage / no beslag.
  geenHypotheken: boolean
  geenBeslagen: boolean
  // The overview these mortgages and beslagen were read from by rule, without
  // the model, and what in it the rule was not sure of.
  bron?: string
  letOp?: string[]
}

export interface GelezenObject {
  address: string
  postalCode: string
  kadastraleOmschrijving: string
  feiten: KadasterFeiten | null
}

/** One object out of the answer of the model, with everything of an unexpected shape dropped. */
export function leesObject(v: unknown): GelezenObject | null {
  if (!v || typeof v !== "object") return null
  const o = v as Record<string, unknown>
  const address = tekst(o.address).slice(0, 200)
  const eigenaren = lijst(o.eigenaren).map(tekst).filter(Boolean).slice(0, 12).map((e) => e.slice(0, 160))
  const hypotheken = lijst(o.bestaandeHypotheken)
    .map((h) => (h && typeof h === "object" ? (h as Record<string, unknown>) : {}))
    .map((h) => ({ hypotheekhouder: tekst(h.hypotheekhouder).slice(0, 160), bedrag: getal(h.bedrag), datum: tekst(h.datum).slice(0, 40) }))
    .filter((h) => h.hypotheekhouder || h.bedrag)
    .slice(0, 12)
  const beslagen = lijst(o.beslagen)
    .map((b) => (b && typeof b === "object" ? (b as Record<string, unknown>) : {}))
    .map((b) => ({ beslaglegger: tekst(b.beslaglegger).slice(0, 160), bedrag: getal(b.bedrag), datum: tekst(b.datum).slice(0, 40) }))
    .filter((b) => b.beslaglegger || b.bedrag)
    .slice(0, 12)
  const aanduiding = tekst(o.kadastraleAanduiding).slice(0, 80)
  const geenHypotheken = o.hypotheekinformatieGelezen === true && hypotheken.length === 0
  const geenBeslagen = o.hypotheekinformatieGelezen === true && beslagen.length === 0
  const heeftFeiten = !!(aanduiding || eigenaren.length || hypotheken.length || beslagen.length || geenHypotheken)
  return {
    address,
    postalCode: tekst(o.postalCode).slice(0, 10),
    kadastraleOmschrijving: tekst(o.kadastraleOmschrijving).slice(0, 2500),
    feiten: heeftFeiten ? { adres: address, aanduiding, eigenaren, hypotheken, beslagen, geenHypotheken, geenBeslagen } : null,
  }
}

// The street and house number of an address, as letters and digits: the part
// before the first comma, or before " te " ("Dorpsstraat 1 te Voorbeeldstad").
function straatsleutel(adres: string): string {
  return skelet(adres.split(",")[0].split(/\s+te\s+/i)[0])
}

/**
 * Which onderpand of the form each object of the model belongs to: the index in
 * `formulier`, or null for an object the form does not have yet. The model's
 * objects used to be laid over the form's by position, which puts a kadastrale
 * omschrijving on the wrong onderpand as soon as the model lists them in
 * another order. Now: the same street and house number first; what is left on
 * both sides is paired by position only when exactly one is left on each side.
 */
export function koppelObjecten(formulier: string[], gelezen: string[]): (number | null)[] {
  const uit: (number | null)[] = gelezen.map(() => null)
  const bezet = new Set<number>()
  gelezen.forEach((adres, g) => {
    const sleutel = straatsleutel(adres)
    if (sleutel.length < 4) return
    const f = formulier.findIndex((a, i) => !bezet.has(i) && straatsleutel(a) === sleutel)
    if (f !== -1) { uit[g] = f; bezet.add(f) }
  })
  const vrijG = uit.map((v, g) => (v === null ? g : -1)).filter((g) => g !== -1)
  const vrijF = formulier.map((_, i) => i).filter((i) => !bezet.has(i))
  if (vrijG.length === 1 && vrijF.length === 1) uit[vrijG[0]] = vrijF[0]
  return uit
}

const RANGEN = ["1e", "2e", "3e", "4e"]

// A date as the Kadaster or the model writes it, as a number to sort on; 0 when it is none.
function dag(s: string): number {
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s.trim())
  if (iso) return Number(iso[1] + iso[2] + iso[3])
  const nl = /^(\d{1,2})-(\d{1,2})-(\d{4})/.exec(s.trim())
  return nl ? Number(nl[3] + nl[2].padStart(2, "0") + nl[1].padStart(2, "0")) : 0
}

/**
 * The mortgages the Kadaster has on an onderpand, as the termsheet wants them
 * (Olivier, 2026-12-08: the inschrijving has to go straight into the
 * termsheet): the lender and the registered amount per mortgage, the oldest
 * first because that is the order of rank, and the rank that is left for the
 * new mortgage. The outstanding amount is not in the Kadaster and stays 0 for
 * the adviser to fill in. The termsheet knows four ranks, so at most three
 * mortgages go before the new one; `meer` says there were more.
 */
export function voorgaandeHypotheken(hypotheken: KadasterHypotheek[]): { rang: string; priors: { name: string; inschrijving: number; currentOwed: number }[]; meer: boolean } {
  const alle = hypotheken.filter((h) => h.hypotheekhouder || h.bedrag)
  const opDatum = alle.every((h) => dag(h.datum) > 0)
    ? alle.map((h, i) => ({ h, i })).sort((a, b) => dag(a.h.datum) - dag(b.h.datum) || a.i - b.i).map((x) => x.h)
    : alle
  const priors = opDatum.slice(0, RANGEN.length - 1).map((h) => ({ name: h.hypotheekhouder, inschrijving: h.bedrag, currentOwed: 0 }))
  return { rang: RANGEN[priors.length], priors, meer: opDatum.length > priors.length }
}

/** What the answer to the browser says about the reading, shown above the form. */
export interface Leesverslag {
  gelezen: string[]
  ingekort: string[]
  nietGelezen: NietGelezen[]
  // The names, out of `gelezen`, of what the model read from a scan or a
  // photo. Such a document has no text to check anything against.
  scans: string[]
  // null: there was nothing to ask the model about.
  // `uit`: the model was not asked because reading with the model is switched off (lib/ai-lezen.ts).
  ai: { ok: true; model: string } | { ok: false; uitleg: string; uit?: true } | null
  // Per onderpand whose kadastrale omschrijving came from the documents.
  // `regel`: cut out of a notarial deed by rule, without the model
  // (lib/akte-omschrijving.ts); then `zeker` says whether the start and the
  // end were found the usual way and `aantal` how many registergoederen of the
  // deed are in it.
  // `lidwoord`: the articles the portal put in front ("het"), which are not in
  // the deed; `zonderLidwoord`: a description starts without one and the
  // portal did not know which to add (lib/lidwoord.ts).
  omschrijvingen: { adres: string; letterlijkUit: string | null; regel?: boolean; zeker?: boolean; aantal?: number; lidwoord?: string[]; zonderLidwoord?: boolean }[]
  // Onderpanden whose registered mortgages were put in the termsheet as
  // mortgages that rank before the new one (voorgaandeHypotheken).
  overgenomen?: { adres: string; rang: string; aantal: number; meer: boolean }[]
  // Registergoederen a used deed also describes and no onderpand took.
  nietGeplaatst?: { tekst: string; uit: string }[]
  kadaster: KadasterFeiten[]
}
