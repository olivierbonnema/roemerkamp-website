// Centraal Insolventieregister (CIR): automated query, for a person and for a company.
//
// Bankruptcy, suspension of payment (surseance) and debt restructuring
// (schuldsanering, WSNP) go straight to creditworthiness and to the capacity of
// the applicant: in bankruptcy the curator runs the estate, in a schuldsanering
// the bewindvoerder does. The register cannot be searched through a search
// engine, so without this link it is a manual step in every dossier.
//
// THIS IS THE SUBSCRIBER ENTRANCE, not the public website. The endpoints behind
// insolventies.rechtspraak.nl are closed with anti-CSRF because they belong to
// the search page of the Rechtspraak itself; we do not work around that. The
// service for subscribers is https://webservice.rechtspraak.nl/cir.asmx:
//
//   searchNaturalPerson(prefix, surname, dateOfBirth, postalCode, houseNumber)
//   searchUndertaking(name, commercialRegisterID, postalCode, houseNumber)
//   getCase(publicationNumber)
//   searchByDate, searchModifiedSince and others: the daily stream, not used here
//
// HOW AN ANSWER IS BUILT (changed 2026-12-09). A search does not return the
// insolvency itself. It returns a list of publication marks:
//
//   <searchUndertakingResult>
//     <publicatieLijst extractiedatum="...">
//       <publicatieKenmerk>01.obr.20.183.F.1300.1.20</publicatieKenmerk>
//     </publicatieLijst>
//   </searchUndertakingResult>
//
// and getCase(publicatieKenmerk) returns the case (inspubWebserviceInsolvente:
// the insolvency number, the person or company, the court, the curator and the
// history of publications). The WSDL types both answers as "any xml", so this
// shape is not in the WSDL. It is taken from public clients of the same service
// (the Go package commondatafactory/centraalinsolventieregister, the R package
// bedatadriven/econometer and the description of insolventieapi.nl).
//
// Until 2026-12-09 this file assumed that a search returned the insolvencies
// themselves and looked for elements that the service does not send. A real
// hit would have been read as "no entry". No hit had ever come back, so nobody
// saw it. Two rules guard against a repeat:
//
//   1. An answer is only "no entry" when it is an empty list. An answer that
//      holds something this file does not recognise is an error with a reason,
//      never a clean outcome.
//   2. The shape of every answer (element names and counts, never names of
//      people) is written to the log, so the first real hit shows whether the
//      shape above is right.
//
// Protocol: SOAP 1.1 with WS-Addressing 2004/08 headers and WSE 3.0
// UsernameOverTransport (a WS-Security UsernameToken with nonce and timestamp,
// over TLS). Without that header the service answers "Security requirements
// are not satisfied".
//
// The Rechtspraak asks subscribers not to load the service: one search per
// subject per check, and the cases are fetched one after another, with a cap.

import { randomBytes } from "node:crypto"
import { normalizeDate } from "@/lib/ccbr"
import { esc, tag, blocks, childNames, faultReason } from "@/lib/xml-read"

const NS = "http://www.rechtspraak.nl/namespaces/cir01"
const NS_WSA = "http://schemas.xmlsoap.org/ws/2004/08/addressing"
const NS_WSSE = "http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd"
const NS_WSU = "http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd"
const PASSWORD_TEXT = "http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-username-token-profile-1.0#PasswordText"
const BASE64_ENC = "http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-soap-message-security-1.0#Base64Binary"

// How many cases are fetched for one search. A search on a person or a KvK
// number gives one or two; a search on a company name can give many.
export const MAX_ZAKEN = 6

// Read at every call, so a test can point the module at its own server.
const serviceUrl = () => process.env.RECHTSPRAAK_CIR_URL || "https://webservice.rechtspraak.nl/cir.asmx"

export interface CirPublicatie {
  /** "Faillissement", "Surseance van betaling" or "Schuldsanering". */
  soort: string
  /** The last publication of the case, e.g. "Uitspraak faillissement op 10 maart 2026". */
  status: string
  rechtbank: string
  /** The insolvency number (F.16/26/123), or the publication mark when the case could not be read. */
  publicatienummer: string
  naam: string
  geboortedatum: string
  /** Does the insolvency still run? Null when the register does not say. */
  actief: boolean | null
  curatorOfBewindvoerder: string
  /** The KvK number in the case, for a company. */
  kvkNummer?: string
  /** True for a legal entity, false for a natural person, absent when not read. */
  rechtspersoon?: boolean
}

export interface CirResult {
  checked: true
  query: Record<string, string>
  publicaties: CirPublicatie[]
  actieveInsolventie: boolean
  checkedAt: string
  /** Element names in a case that this file does not know. */
  onbekendeVelden: string[]
  /** Cases the register named beyond MAX_ZAKEN: they were not fetched. */
  nietGelezen?: number
}

export interface CirOutcome {
  result: CirResult | null
  error: string | null
}

function uuid(): string {
  const b = randomBytes(16)
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = b.toString("hex")
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

async function call(operation: string, bodyInner: string): Promise<{ ok: true; xml: string } | { ok: false; error: string }> {
  const user = process.env.RECHTSPRAAK_CIR_USER
  const pass = process.env.RECHTSPRAAK_CIR_PASSWORD
  if (!user || !pass) {
    console.error("[cir] no login set (RECHTSPRAAK_CIR_USER / _PASSWORD)")
    return { ok: false, error: "Geen inloggegevens voor het insolventieregister ingesteld (RECHTSPRAAK_CIR_USER / _PASSWORD)." }
  }

  // WSE 3.0 wants a nonce and Created with a UsernameToken, against replay. The
  // password goes as PasswordText, which is allowed because the connection is
  // TLS (hence "OverTransport").
  const nonce = randomBytes(16).toString("base64")
  const created = new Date().toISOString()
  const action = `${NS}/${operation}`
  const url = serviceUrl()

  const envelope = `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:wsa="${NS_WSA}" xmlns:wsse="${NS_WSSE}" xmlns:wsu="${NS_WSU}">
  <soap:Header>
    <wsa:Action>${action}</wsa:Action>
    <wsa:MessageID>urn:uuid:${uuid()}</wsa:MessageID>
    <wsa:ReplyTo><wsa:Address>${NS_WSA}/role/anonymous</wsa:Address></wsa:ReplyTo>
    <wsa:To>${esc(url)}</wsa:To>
    <wsse:Security soap:mustUnderstand="1">
      <wsu:Timestamp wsu:Id="_0"><wsu:Created>${created}</wsu:Created><wsu:Expires>${new Date(Date.now() + 5 * 60000).toISOString()}</wsu:Expires></wsu:Timestamp>
      <wsse:UsernameToken wsu:Id="_1">
        <wsse:Username>${esc(user)}</wsse:Username>
        <wsse:Password Type="${PASSWORD_TEXT}">${esc(pass)}</wsse:Password>
        <wsse:Nonce EncodingType="${BASE64_ENC}">${nonce}</wsse:Nonce>
        <wsu:Created>${created}</wsu:Created>
      </wsse:UsernameToken>
    </wsse:Security>
  </soap:Header>
  <soap:Body>${bodyInner}</soap:Body>
</soap:Envelope>`

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "text/xml; charset=utf-8", SOAPAction: `"${action}"` },
      body: envelope,
      signal: AbortSignal.timeout(25000),
    })
    const xml = await res.text()
    if (!res.ok || /faultstring|<(\w+:)?Fault\b/.test(xml)) {
      const reden = faultReason(xml)
      // Logged, not only returned: without this a refused query cannot be told
      // from a successful one afterwards.
      console.error(`[cir] ${operation} refused (HTTP ${res.status}): ${reden || xml.slice(0, 200)}`)
      return { ok: false, error: `Insolventieregister gaf HTTP ${res.status}${reden ? `: ${reden}` : ""}.` }
    }
    return { ok: true, xml }
  } catch (err) {
    console.error("[cir] query failed:", err)
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

/* ---------- reading the answer of a search ---------- */

const NIET_HERKEND =
  "Het antwoord van het insolventieregister is niet herkend. Controleer deze naam handmatig op insolventies.rechtspraak.nl."

export type Zoekvorm =
  | { vorm: "lijst"; kenmerken: string[] }
  | { vorm: "leeg" }
  | { vorm: "melding"; tekst: string }
  | { vorm: "onbekend"; elementen: string[] }

/**
 * What a search answered: a list of publication marks, an empty list, a
 * message of the register itself, or something this file does not know.
 * Exported for the tests.
 */
export function leesZoekantwoord(xml: string, operation: string): Zoekvorm {
  const heeftAntwoord = new RegExp(`<(?:[\\w.-]+:)?${operation}Response\\b`).test(xml)
  const inner = tag(xml, `${operation}Result`)
  const kenmerken = [...new Set(blocks(inner, "publicatieKenmerk").map((b) => b.replace(/<[^>]+>/g, "").trim()).filter(Boolean))]
  if (kenmerken.length) return { vorm: "lijst", kenmerken }

  // A message of the register inside the answer, for instance too many
  // results. Not an empty list: nothing was looked up.
  const melding = tag(inner, "exceptie") || tag(inner, "foutmelding") || tag(inner, "error")
  if (melding) return { vorm: "melding", tekst: melding.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 200) }

  const elementen = childNames(inner)
  // An empty list, or no result element at all, which is how the service
  // answers when it has nothing to return.
  if (elementen.length === 0) return heeftAntwoord ? { vorm: "leeg" } : { vorm: "onbekend", elementen: [] }
  if (elementen.every((n) => n === "publicatieLijst" || n === "extractiedatum")) return { vorm: "leeg" }
  return { vorm: "onbekend", elementen: elementen.slice(0, 12) }
}

// "01.obr.20.183.F.1300.1.20": court code, court, year, number and kind name
// the case; what follows names one publication in it.
function zaakSleutel(kenmerk: string): string {
  const delen = kenmerk.split(".")
  return delen.length >= 5 ? delen.slice(0, 5).join(".") : kenmerk
}

const SOORT: Record<string, string> = { F: "Faillissement", S: "Surseance van betaling", R: "Schuldsanering" }

// The kind of insolvency from the insolvency number ("F.16/26/123") or from a
// publication mark ("16.mne.26.123.F.1300.1.26").
function soortUit(nummer: string, kenmerk: string): string {
  const uitNummer = /^([FSR])\./i.exec(nummer.trim())?.[1]
  const uitKenmerk = kenmerk.split(".")[4]
  const letter = (uitNummer || uitKenmerk || "").toUpperCase()
  return SOORT[letter] || ""
}

/* ---------- reading one case ---------- */

const EINDE = /einde|be[eë]indig|opheffing|opgeheven|vernietig|intrekking|ingetrokken|schone lei|homologatie|verbindend/
const LOOPT = /uitspraak|uitgesproken|verleend|toepassing|faillietverklaring|heropen/
// The end of one procedure that starts another: not an end for the lender.
const OMZETTING = /omzetting|omgezet|gelijktijdig/

interface Publicatie { datum: string; omschrijving: string }

// The register keeps a case until six months after it ended, so "found" is not
// "still running". Only a publication that says the case ended counts as
// ended. In doubt this stays null and the report says the status has to be
// established by hand: a guess is costly in both directions.
function bepaalActief(publicaties: Publicatie[]): boolean | null {
  for (const p of publicaties) {
    const o = p.omschrijving.toLowerCase()
    if (!o) continue
    if (OMZETTING.test(o)) return null
    if (EINDE.test(o)) return false
    if (LOOPT.test(o)) return true
  }
  return null
}

const BEKEND = new Set([
  "inspubWebserviceInsolvente", "insolvente", "insolventienummer", "persoon", "rechtspersoonlijkheid", "voornaam", "voorletters",
  "voorvoegsel", "achternaam", "geboortedatum", "geboorteplaats", "geboorteland", "overlijdensdatum", "titulatuur",
  "KvKNummer", "KvKPlaats", "kvkNummer", "kvkPlaats", "adressen", "adres", "datumBegin", "datumEind", "straat", "huisnummer",
  "huisnummerToevoeging1", "huisnummerToevoeging2", "postcode", "plaats", "land", "adresType", "geheimAdres", "telefoonnummer",
  "handelendOnderDeNamen", "handelendOnderDeNaam", "handelsnaam", "voorheen", "handelsadressen", "handelsadres",
  "behandelendeInstantie", "behandelendeInstantieCode", "behandelendeInstantieNaam", "behandelendeVestiging",
  "behandelendeVestigingCode", "behandelendeVestigingNaam", "isPreHGK", "isPreHGKGepubliceerd", "preHGKGepubliceerd",
  "RC", "vorigeRCs", "vorigeRC", "cbvers", "cbv", "CB", "cbvAanduiding", "publicatiegeschiedenis", "publicatie",
  "publicatieDatum", "publicatieKenmerk", "publicatieOmschrijving", "publicatieSoortCode", "publicerendeInstantie",
  "publicerendeInstantieCode", "zittingslocatie", "eindeVindbaarheid", "beschikbareVerslagen", "verslag", "verslagen",
])

const eerste = (xml: string, namen: string[]) => {
  for (const n of namen) {
    const v = tag(xml, n)
    if (v) return v
  }
  return ""
}
const kaal = (xml: string) => xml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()

/** One case out of the answer of getCase, or null when it holds none. Exported for the tests. */
export function leesZaak(xml: string, kenmerk: string): { publicatie: CirPublicatie; onbekend: string[] } | null {
  const inner = tag(xml, "getCaseResult") || xml
  const zaak = tag(inner, "insolvente")
  if (!zaak) return null

  const nummer = tag(zaak, "insolventienummer")
  // The person or company the case is about stands before the curators. A case
  // without a block for it is read from that first part only, so the name of a
  // curator can never be taken for the name of the insolvent.
  const kop = zaak.split(/<(?:[\w.-]+:)?cbvers\b/)[0]
  const persoon = tag(kop, "persoon") || kop
  const soortPersoon = tag(persoon, "rechtspersoonlijkheid").toLowerCase()
  const naam = [tag(persoon, "voorletters") || tag(persoon, "voornaam"), tag(persoon, "voorvoegsel"), tag(persoon, "achternaam")]
    .map(kaal).filter(Boolean).join(" ")
  const kvk = eerste(persoon, ["KvKNummer", "kvkNummer", "KVKNummer"]).replace(/\D/g, "")

  const publicaties: Publicatie[] = blocks(zaak, "publicatie")
    .map((b) => ({ datum: tag(b, "publicatieDatum").slice(0, 10), omschrijving: kaal(tag(b, "publicatieOmschrijving")) }))
    // Newest first. A list without dates keeps the order of the register.
    .map((p, i) => ({ p, i }))
    .sort((a, b) => (b.p.datum || "").localeCompare(a.p.datum || "") || a.i - b.i)
    .map((x) => x.p)

  // Curators and bewindvoerders who are still on the case.
  const beheerders = blocks(zaak, "cbv")
    .filter((b) => {
      const eind = tag(b, "datumEind").slice(0, 10)
      return !eind || new Date(eind) > new Date()
    })
    .map((b) => [tag(b, "titulatuur"), tag(b, "voorletters"), tag(b, "voorvoegsel"), tag(b, "achternaam")].map(kaal).filter(Boolean).join(" "))
    .filter(Boolean)

  const rechtbank = kaal(eerste(zaak, ["behandelendeInstantieNaam", "behandelendeInstantie"]))
  const vindbaarTot = tag(zaak, "eindeVindbaarheid").slice(0, 10)
  const laatste = publicaties.find((p) => p.omschrijving)?.omschrijving || ""

  return {
    publicatie: {
      soort: soortUit(nummer, kenmerk) || "Insolventie",
      status: [laatste, vindbaarTot ? `in het register tot ${vindbaarTot}` : ""].filter(Boolean).join("; "),
      rechtbank,
      publicatienummer: nummer || kenmerk,
      naam,
      geboortedatum: tag(persoon, "geboortedatum").slice(0, 10),
      actief: bepaalActief(publicaties),
      curatorOfBewindvoerder: [...new Set(beheerders)].join(", "),
      ...(kvk ? { kvkNummer: kvk } : {}),
      ...(soortPersoon ? { rechtspersoon: !/natuurlijk/.test(soortPersoon) } : {}),
    },
    onbekend: childNames(zaak).filter((n) => !BEKEND.has(n)),
  }
}

/* ---------- search, then fetch the cases ---------- */

async function zoek(operation: "searchNaturalPerson" | "searchUndertaking", body: string, query: Record<string, string>): Promise<CirOutcome> {
  const res = await call(operation, body)
  if (!res.ok) return { result: null, error: res.error }

  const antwoord = leesZoekantwoord(res.xml, operation)
  // The shape only. THAT a query was made may be in the logs, WHO is insolvent
  // may not: that is a fact about a person and belongs in the report.
  if (antwoord.vorm === "onbekend") {
    console.error(`[cir] ${operation}: answer not recognised, elements: ${antwoord.elementen.join(", ") || "none"}`)
    return { result: null, error: NIET_HERKEND }
  }
  if (antwoord.vorm === "melding") {
    console.error(`[cir] ${operation}: the register answered with a message`)
    return { result: null, error: `Het insolventieregister meldt: ${antwoord.tekst}` }
  }
  console.log(`[cir] ${operation} ok, shape: ${antwoord.vorm}${antwoord.vorm === "lijst" ? `, ${antwoord.kenmerken.length} marks` : ""}`)

  const publicaties: CirPublicatie[] = []
  const onbekend = new Set<string>()
  let nietGelezen = 0

  if (antwoord.vorm === "lijst") {
    // One mark per case is enough: getCase returns the whole case.
    const perZaak = new Map<string, string>()
    for (const k of antwoord.kenmerken) if (!perZaak.has(zaakSleutel(k))) perZaak.set(zaakSleutel(k), k)
    const kenmerken = [...perZaak.values()]
    nietGelezen = Math.max(0, kenmerken.length - MAX_ZAKEN)

    for (const kenmerk of kenmerken.slice(0, MAX_ZAKEN)) {
      const zaak = await call("getCase", `<getCase xmlns="${NS}"><publicationNumber>${esc(kenmerk)}</publicationNumber></getCase>`)
      const gelezen = zaak.ok ? leesZaak(zaak.xml, kenmerk) : null
      if (gelezen) {
        publicaties.push(gelezen.publicatie)
        for (const n of gelezen.onbekend) onbekend.add(n)
        continue
      }
      // The register named a case and it could not be read. The hit stays in
      // the result, with what the mark itself says, and counts as not ended.
      if (zaak.ok) console.error(`[cir] getCase: case not recognised, elements: ${childNames(tag(zaak.xml, "getCaseResult")).slice(0, 12).join(", ") || "none"}`)
      publicaties.push({
        soort: soortUit("", kenmerk) || "Insolventie",
        status: "De gegevens van deze zaak konden niet worden opgehaald.",
        rechtbank: "",
        publicatienummer: kenmerk,
        naam: "",
        geboortedatum: "",
        actief: null,
        curatorOfBewindvoerder: "",
      })
    }
    if (onbekend.size) console.warn(`[cir] unknown elements in a case: ${[...onbekend].join(", ")}`)
  }

  return {
    result: {
      checked: true,
      query,
      publicaties,
      // Unknown counts as running: an insolvency whose status cannot be
      // established must not pass as clean. Cases that were not fetched too.
      actieveInsolventie: publicaties.some((p) => p.actief !== false) || nietGelezen > 0,
      checkedAt: new Date().toISOString(),
      onbekendeVelden: [...onbekend],
      ...(nietGelezen ? { nietGelezen } : {}),
    },
    error: null,
  }
}

/**
 * Query the CIR on one person. Returns the reason instead of only logging it;
 * `checkInsolventie` is the safe wrapper for the scan.
 */
export async function checkInsolventieDetailed(subject: {
  achternaam?: string
  voorvoegsel?: string
  geboortedatum?: string
  postcode?: string
  huisnummer?: string
}): Promise<CirOutcome> {
  const achternaam = (subject.achternaam || "").trim()
  const voorvoegsel = (subject.voorvoegsel || "").trim()
  const postcode = (subject.postcode || "").replace(/\s+/g, "").toUpperCase()
  // The service types the house number as xs:int, so an addition ("12A") cannot go along.
  const huisnummer = (subject.huisnummer || "").match(/\d+/)?.[0] || ""
  const geboortedatum = subject.geboortedatum ? normalizeDate(subject.geboortedatum) : null

  if (subject.geboortedatum?.trim() && !geboortedatum) {
    const msg = `Geboortedatum "${subject.geboortedatum}" is niet te lezen; gebruik DD-MM-JJJJ.`
    console.error("[cir] a date of birth could not be read")
    return { result: null, error: msg }
  }

  // The register accepts these three combinations only (see its search screen).
  const query: Record<string, string> = {}
  if (achternaam && geboortedatum) Object.assign(query, { voorvoegsel, achternaam, geboortedatum })
  else if (achternaam && postcode && huisnummer) Object.assign(query, { voorvoegsel, achternaam, postcode, huisnummer })
  else if (geboortedatum && postcode && huisnummer) Object.assign(query, { geboortedatum, postcode, huisnummer })
  else {
    const msg =
      "Onvoldoende gegevens. Het register accepteert alleen: achternaam + geboortedatum, " +
      "achternaam + postcode + huisnummer, of geboortedatum + postcode + huisnummer."
    console.error("[cir] not enough data for a search on a person")
    return { result: null, error: msg }
  }

  // The order of the xs:sequence of searchNaturalPerson.
  const body =
    `<searchNaturalPerson xmlns="${NS}">` +
    (query.achternaam !== undefined ? `<prefix>${esc(voorvoegsel)}</prefix><surname>${esc(achternaam)}</surname>` : "") +
    (geboortedatum && query.geboortedatum !== undefined ? `<dateOfBirth>${geboortedatum}T00:00:00</dateOfBirth>` : "") +
    (query.postcode !== undefined ? `<postalCode>${esc(postcode)}</postalCode><houseNumber>${esc(huisnummer)}</houseNumber>` : "") +
    `</searchNaturalPerson>`

  return zoek("searchNaturalPerson", body, query)
}

/**
 * Query the CIR on one company: on its KvK number when there is one, which is
 * exact, and otherwise on its name. A search on a name can return companies
 * with a name that looks like it; `query.op` says which of the two was used,
 * so the caller can tell a certain hit from one a person has to look at.
 */
export async function checkInsolventieBedrijfDetailed(subject: { kvkNummer?: string; naam?: string }): Promise<CirOutcome> {
  const ruw = (subject.kvkNummer || "").trim()
  const kvk = ruw.replace(/\D/g, "")
  const naam = (subject.naam || "").trim()

  if (ruw && kvk.length !== 8) {
    console.error("[cir] a KvK number is not 8 digits")
    return { result: null, error: "Het KvK-nummer moet uit 8 cijfers bestaan." }
  }
  if (!kvk && naam.length < 3) {
    console.error("[cir] not enough data for a search on a company")
    return { result: null, error: "Onvoldoende gegevens. Geef het KvK-nummer of de naam van het bedrijf." }
  }

  // The order of the xs:sequence of searchUndertaking: name, commercialRegisterID.
  const body = kvk
    ? `<searchUndertaking xmlns="${NS}"><commercialRegisterID>${kvk}</commercialRegisterID></searchUndertaking>`
    : `<searchUndertaking xmlns="${NS}"><name>${esc(naam)}</name></searchUndertaking>`

  return zoek("searchUndertaking", body, kvk ? { op: "kvk", kvkNummer: kvk } : { op: "naam", naam })
}

/** Safe variant for the background check: never throws. */
export async function checkInsolventie(subject: Parameters<typeof checkInsolventieDetailed>[0]) {
  return (await checkInsolventieDetailed(subject)).result
}

/** Safe variant for the background check, for a company. */
export async function checkInsolventieBedrijf(subject: Parameters<typeof checkInsolventieBedrijfDetailed>[0]) {
  return (await checkInsolventieBedrijfDetailed(subject)).result
}

/** The result as a fact for the prompt of the scan. */
export function cirPromptBlock(result: CirResult | null): string {
  if (!result) {
    return `
INSOLVENCY REGISTER CHECK: NOT PERFORMED.
The Centraal Insolventieregister could not be queried. You MUST keep the gap
entry stating that it still has to be checked manually.`
  }

  if (!result.publicaties.length && !result.nietGelezen) {
    return `
INSOLVENCY REGISTER CHECK: PERFORMED, NO ENTRY FOUND.
Queried in the Centraal Insolventieregister on ${result.checkedAt.slice(0, 10)}.
No bankruptcy, suspension of payment or debt restructuring was found. Treat this
as FACT, state it in overallAssessment, and do NOT add a gap entry about checking
the insolvency register manually: it was checked. Note the register only holds
data until six months after an insolvency ends, so an older, closed insolvency
may not appear.`
  }

  const lines = result.publicaties.map((p) =>
    `- ${p.naam || "(naam niet opgegeven)"}${p.geboortedatum ? ` (geb. ${p.geboortedatum})` : ""}: ${p.soort || "insolventie"}` +
    `${p.status ? `, status: ${p.status}` : ""}` +
    `${p.actief === null ? ", of dit nog loopt is niet vast te stellen" : p.actief ? ", LOPEND" : ", beëindigd"}` +
    `${p.rechtbank ? ` · ${p.rechtbank}` : ""}${p.publicatienummer ? ` · ${p.publicatienummer}` : ""}` +
    `${p.curatorOfBewindvoerder ? ` · curator/bewindvoerder: ${p.curatorOfBewindvoerder}` : ""}`
  )
  const opNaam = result.query.op === "naam"

  return `
INSOLVENCY REGISTER CHECK: PERFORMED, ENTRY FOUND.
Queried in the Centraal Insolventieregister on ${result.checkedAt.slice(0, 10)}.
This is authoritative register data, not a web search result:
${lines.join("\n")}${result.nietGelezen ? `\n- and ${result.nietGelezen} more case(s) that were not fetched` : ""}
${opNaam ? `
The search was on the NAME of the company, not on its KvK number. A company with
a similar name can be in this list. Report an entry as a hit only when the name
is the same; otherwise report it as AMBIGUOUS and add a gap entry to compare the
KvK number.
` : ""}
Rules for handling this:
- A CURRENT faillissement = CRITICAL severity and killSignal true: the estate is
  administered by the curator, so the applicant cannot validly commit to a loan.
- A CURRENT surseance van betaling or schuldsanering (WSNP) = HIGH severity.
- Where it cannot be established whether the insolvency is still running, treat it
  as HIGH and add a gap entry to confirm the status with the court named above.
- An ENDED insolvency is MEDIUM at most; state what ended and when.
- Do NOT add a gap entry saying the insolvency register must still be checked.`
}
