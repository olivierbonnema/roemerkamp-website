// The rules of the checklist: what the portal can say about a check from the
// data it already holds. Plain logic: no network, no database, no clock of its
// own. The same input gives the same answer, word for word, which is what lets
// lib/checks/stand.ts see whether anything changed.
//
// A rule answers only when it has something to say. A check without an answer
// stays "nog niet bekend" and waits for a colleague. A rule never guesses:
// when the data is not there it says so, and when it is not sure it says
// "let op" and what to look at.
//
// What the data is:
//   - the aanvraag as the applicant filled it in
//   - the documents of the dossier that were read (aanvragen/{id}/stukken)
//   - the last answer of the three registers (lib/checks/server.ts asks them
//     when a colleague clicks; nothing is asked from here)
//   - the last achtergrondcheck on the aanvraag, for the checks that rest on
//     the search on the internet
//   - the other aanvragen in the portal, for "seen before"
//
// The limits below come from the firm's own site and are the place to change
// them. Olivier decides them; see the wiki page Tech/Leningnemer Check.

import { LTV_GOED_TOT, LTV_MAXIMUM, TAXATIE_MAX_MAANDEN } from "@/lib/checks/grenzen"
import type { Oordeel, RegisterSubject, Uitkomst } from "@/lib/checks/types"
import { CHECKS } from "@/lib/checks/catalogus"
import { isoDatum, lopendeZaken, sanctieOordeel, zoekwijzeExact, type Niveau } from "@/lib/register-oordeel"
import type { TopicSoort } from "@/lib/sanctions-screen"
import type { StukRecord } from "@/lib/dossier-uitlezen"
import { actueleCondities, parseBedrag, type AanvraagForLening } from "@/lib/leningen"
import { onderpandenVan } from "@/lib/kadaster"

/** Another aanvraag in the portal that shares something with this one. */
export interface Eerder {
  naam: string
  /** ISO date the other aanvraag was submitted, or "". */
  datum: string
  /** What is the same: "hetzelfde bedrijf", "dezelfde persoon", "hetzelfde onderpand". */
  gelijk: string[]
  /** The other aanvraag was rejected. */
  afgewezen?: boolean
}

export interface Context {
  nu: number
  aanvraag: Record<string, unknown>
  stukken: StukRecord[]
  registers: { subjecten: RegisterSubject[]; op: number } | null
  eerder: Eerder[]
}

/* ---------- small helpers ---------- */

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "")
const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "")
const euro = (n: number) => `€ ${Math.round(n).toLocaleString("nl-NL")}`
const pct = (n: number) => `${n.toFixed(1).replace(".", ",")}%`
const dag = (ms: number) => new Date(ms).toLocaleDateString("nl-NL", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Amsterdam" })
const dagIso = (iso: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso); return m ? `${Number(m[3])}-${Number(m[2])}-${m[1]}` : iso }
const opsomming = (delen: string[]) => (delen.length <= 1 ? delen.join("") : `${delen.slice(0, -1).join(", ")} en ${delen[delen.length - 1]}`)
const getal = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null)

const ZWAARTE: Record<Uitkomst, number> = { stop: 4, let_op: 3, onbekend: 2, goed: 1, nvt: 0 }
const zwaarste = (a: Uitkomst, b: Uitkomst): Uitkomst => (ZWAARTE[a] >= ZWAARTE[b] ? a : b)

// Several findings about one check: the heaviest outcome, and the sentences
// of everything that is not simply good. When all is good, `goed` is said.
function samen(delen: Oordeel[], goed: string): Oordeel {
  if (delen.length === 0) return { uitkomst: "onbekend", tekst: "Geen gegevens." }
  const uitkomst = delen.map((d) => d.uitkomst).reduce(zwaarste)
  if (uitkomst === "goed") return { uitkomst, tekst: goed }
  return { uitkomst, tekst: delen.filter((d) => d.uitkomst !== "goed").map((d) => d.tekst).join(" ") }
}

interface Persoon { naam: string; achternaam: string; dob: string; rol: string }

function personenVan(a: Record<string, unknown>): Persoon[] {
  const uit: Persoon[] = []
  if (str(a.naam)) uit.push({ naam: str(a.naam), achternaam: str(a.achternaam), dob: str(a.geboortedatum), rol: "aanvrager" })
  if (str(a.medeNaam)) uit.push({ naam: str(a.medeNaam), achternaam: str(a.medeAchternaam), dob: str(a.medeGeboortedatum), rol: "mede-aanvrager" })
  return uit
}

export const isBedrijf = (a: Record<string, unknown>) => str(a.aanvragerType) !== "Particulier" && !!str(a.bedrijfsnaam)

function leeftijd(iso: string, nu: number): number {
  const [j, m, d] = iso.split("-").map(Number)
  const n = new Date(nu)
  let jaren = n.getUTCFullYear() - j
  if (n.getUTCMonth() + 1 < m || (n.getUTCMonth() + 1 === m && n.getUTCDate() < d)) jaren -= 1
  return jaren
}

// The words of a name that carry it: without initials and without "van der".
const TUSSEN = new Set(["de", "van", "het", "der", "den", "ten", "ter", "te", "la", "le", "du", "von", "bv", "nv", "vof", "cv", "holding"])
const naamwoorden = (naam: string) => naam.toLowerCase().normalize("NFKD").replace(/[^a-z\s-]/g, " ").split(/[\s-]+/).filter((w) => w.length > 1 && !TUSSEN.has(w))

/** Whether the surname of `gezocht` stands in `tekst`: every word of it. */
function naamIn(tekst: string, gezocht: Persoon): boolean {
  const woorden = naamwoorden(gezocht.achternaam || gezocht.naam.split(/\s+/).slice(-1)[0] || "")
  if (woorden.length === 0) return false
  const hooi = ` ${naamwoorden(tekst).join(" ")} `
  return woorden.every((w) => hooi.includes(` ${w} `))
}

/* ---------- the documents ---------- */

const gelezen = (ctx: Context, soort: string) => ctx.stukken.filter((s) => s.status === "gelezen" && s.soort === soort && s.velden)
const veld = (s: StukRecord, sleutel: string) => (s.velden ? s.velden[sleutel] : undefined)
const tekstveld = (s: StukRecord, sleutel: string) => str(veld(s, sleutel))
const lijstveld = (s: StukRecord, sleutel: string): Record<string, unknown>[] => {
  const v = veld(s, sleutel)
  return Array.isArray(v) ? (v.filter((x) => x && typeof x === "object") as Record<string, unknown>[]) : []
}

// Why a document is not known: nothing was read yet, or documents are waiting.
function nietGelezenTekst(ctx: Context, wat: string): string {
  if (ctx.stukken.length === 0) return `Geen ${wat} bekend: de stukken van dit dossier zijn nog niet gelezen (bovenaan deze lijst, bij Stukken).`
  const niet = ctx.stukken.filter((s) => s.status === "niet_gelezen").length
  if (niet > 0) return `Geen ${wat} gelezen. ${niet} ${niet === 1 ? "stuk" : "stukken"} in het dossier ${niet === 1 ? "is" : "zijn"} niet gelezen: kijk zelf of het erbij zit.`
  return `Geen ${wat} tussen de gelezen stukken.`
}

/* ---------- the checks ---------- */

type Regels = Map<number, Oordeel>

function persoonEnAdres(ctx: Context, uit: Regels) {
  const a = ctx.aanvraag
  const mist: string[] = []
  const personen = personenVan(a)
  if (personen.length === 0) mist.push("de naam van de aanvrager ontbreekt")
  for (const p of personen) {
    const iso = isoDatum(p.dob)
    if (!p.dob) mist.push(`de geboortedatum van de ${p.rol} ontbreekt`)
    else if (!iso) mist.push(`de geboortedatum van de ${p.rol} is niet te lezen`)
    else {
      const jaren = leeftijd(iso, ctx.nu)
      if (jaren < 18) mist.push(`de ${p.rol} is volgens de geboortedatum jonger dan 18`)
      if (jaren > 100) mist.push(`de geboortedatum van de ${p.rol} is onwaarschijnlijk`)
    }
    if (p.naam.split(/\s+/).length < 2) mist.push(`van de ${p.rol} is maar een naam ingevuld`)
  }
  const adres = str(a.adres)
  if (!adres) mist.push("het adres ontbreekt")
  else if (!/\d/.test(adres)) mist.push("het adres heeft geen huisnummer")
  if (isBedrijf(a) && str(a.kvkNummer).replace(/\D/g, "").length !== 8) mist.push("het KvK-nummer ontbreekt of is geen 8 cijfers")
  uit.set(1, mist.length
    ? { uitkomst: "let_op", tekst: `Niet volledig: ${opsomming(mist)}.` }
    : { uitkomst: "goed", tekst: "Naam, geboortedatum en adres zijn ingevuld en te lezen." })
}

function identiteit(ctx: Context, uit: Regels) {
  const personen = personenVan(ctx.aanvraag)
  const ids = gelezen(ctx, "passport")
  if (ids.length === 0) {
    uit.set(2, { uitkomst: "onbekend", tekst: nietGelezenTekst(ctx, "identiteitsbewijs") })
    return
  }
  const vandaag = new Date(ctx.nu).toISOString().slice(0, 10)
  const geldig: Oordeel[] = ids.map((s) => {
    const tot = isoDatum(tekstveld(s, "date_of_expiry"))
    const wie = tekstveld(s, "full_name") || s.naam
    if (!tot) return { uitkomst: "onbekend", tekst: `Van het identiteitsbewijs van ${wie} is geen geldigheidsdatum gelezen.` }
    return tot < vandaag
      ? { uitkomst: "let_op", tekst: `Het identiteitsbewijs van ${wie} is verlopen op ${dagIso(tot)}.` }
      : { uitkomst: "goed", tekst: "" }
  })
  uit.set(2, samen(geldig, `${ids.length === 1 ? "Het identiteitsbewijs is" : `${ids.length} identiteitsbewijzen zijn`} gelezen en niet verlopen.`))

  // The same person as in the aanvraag: the surname and the date of birth.
  const gelijk: Oordeel[] = personen.map((p) => {
    const eigen = isoDatum(p.dob)
    const past = ids.find((s) => naamIn(tekstveld(s, "full_name"), p))
    if (!past) return { uitkomst: "let_op", tekst: `Geen identiteitsbewijs gelezen op naam van de ${p.rol} (${p.naam}).` }
    const opId = isoDatum(tekstveld(past, "date_of_birth"))
    if (!eigen || !opId) return { uitkomst: "onbekend", tekst: `Van de ${p.rol} is de geboortedatum niet te vergelijken met het identiteitsbewijs.` }
    return eigen === opId
      ? { uitkomst: "goed", tekst: "" }
      : { uitkomst: "let_op", tekst: `De geboortedatum van de ${p.rol} in de aanvraag (${dagIso(eigen)}) is een andere dan op het identiteitsbewijs (${dagIso(opId)}).` }
  })
  if (gelijk.length) uit.set(3, samen(gelijk, "Naam en geboortedatum op het identiteitsbewijs zijn gelijk aan de aanvraag."))
}

function woonadres(ctx: Context, uit: Regels) {
  const brp = gelezen(ctx, "brp_extract")
  if (brp.length === 0) return
  const adres = norm(str(ctx.aanvraag.adres))
  if (!adres) return
  const past = brp.some((s) => {
    const straat = norm(tekstveld(s, "address"))
    const postcode = norm(tekstveld(s, "postal_code"))
    return (straat.length >= 4 && adres.includes(straat)) || (postcode.length === 6 && adres.includes(postcode))
  })
  uit.set(10, past
    ? { uitkomst: "goed", tekst: "Het adres in de aanvraag staat ook op het uittreksel BRP." }
    : { uitkomst: "let_op", tekst: "Het adres in de aanvraag is een ander dan op het uittreksel BRP." })
}

function bedrijf(ctx: Context, uit: Regels) {
  const a = ctx.aanvraag
  if (!isBedrijf(a)) {
    for (const c of CHECKS) if (c.onderdeel === "B") uit.set(c.nr, { uitkomst: "nvt", tekst: "De aanvrager is een particulier." })
    for (const nr of [30, 31, 32, 39, 44]) uit.set(nr, { uitkomst: "nvt", tekst: "De aanvrager is een particulier." })
    return
  }
  const uittreksels = gelezen(ctx, "kvk_extract")
  if (uittreksels.length > 0) {
    const s = uittreksels[0]
    const bestuurders = tekstveld(s, "directors")
    uit.set(17, bestuurders
      ? { uitkomst: "onbekend", tekst: `Bestuurders volgens het uittreksel: ${bestuurders.slice(0, 300)}. Sinds wanneer beoordeel je zelf.` }
      : { uitkomst: "onbekend", tekst: "Het uittreksel KvK is gelezen, zonder bestuurders. Kijk in het stuk zelf." })
    const personen = personenVan(a)
    const tekenaars = `${bestuurders} ${tekstveld(s, "authorized_signatories")}`
    if (personen.length && tekenaars.trim()) {
      const buiten = personen.filter((p) => !naamIn(tekenaars, p))
      uit.set(18, buiten.length === 0
        ? { uitkomst: "goed", tekst: `${opsomming(personen.map((p) => p.naam))} ${personen.length === 1 ? "staat" : "staan"} als bestuurder of tekenbevoegde op het uittreksel KvK. Of dat alleen of samen is, staat in het stuk.` }
        : { uitkomst: "let_op", tekst: `${opsomming(buiten.map((p) => p.naam))} ${buiten.length === 1 ? "staat" : "staan"} niet als bestuurder of tekenbevoegde op het uittreksel KvK.` })
    }
    const kvk = str(a.kvkNummer).replace(/\D/g, "")
    const opStuk = tekstveld(s, "kvk_number").replace(/\D/g, "")
    if (kvk.length === 8 && opStuk.length === 8) {
      uit.set(109, kvk === opStuk
        ? { uitkomst: "goed", tekst: "Het KvK-nummer in de aanvraag is gelijk aan het uittreksel KvK. De vergelijking met het Kadaster volgt nog." }
        : { uitkomst: "let_op", tekst: `Het KvK-nummer in de aanvraag (${kvk}) is een ander dan op het uittreksel KvK (${opStuk}).` })
    }
  }
  const ubo = gelezen(ctx, "ubo_statement")
  if (ubo.length > 0 && tekstveld(ubo[0], "ubo_names")) {
    uit.set(21, { uitkomst: "onbekend", tekst: `UBO volgens de verklaring: ${tekstveld(ubo[0], "ubo_names").slice(0, 200)}. Beoordeel zelf of dit klopt met de structuur.` })
  }
  // Only the representatives the applicant named go through the registers.
  const rest = "De bestuurders en de UBO volgen uit de KvK-koppeling."
  uit.set(31, { uitkomst: "onbekend", tekst: `Alleen de opgegeven vertegenwoordigers zijn in het insolventieregister gezocht (zie 28 en 29). ${rest}` })
  uit.set(44, { uitkomst: "onbekend", tekst: `Alleen de opgegeven vertegenwoordigers zijn gescreend (zie 38 en 40). ${rest}` })
}

/* ---------- the registers ---------- */

const NIET_GERAADPLEEGD = "De registers zijn voor deze aanvraag nog niet geraadpleegd (knop Registers raadplegen)."

function curatele(ctx: Context, uit: Regels) {
  if (!ctx.registers) { uit.set(6, { uitkomst: "onbekend", tekst: NIET_GERAADPLEEGD }); uit.set(7, { uitkomst: "onbekend", tekst: NIET_GERAADPLEEGD }); return }
  const op = dag(ctx.registers.op)
  const personen = ctx.registers.subjecten.filter((s) => s.type === "natural_person")
  const voor = (soort: "curatele" | "bewind"): Oordeel => {
    const delen: Oordeel[] = personen.map((p) => {
      if (!p.curatele || !p.curatele.result) return { uitkomst: "onbekend", tekst: `${p.naam}: niet gezocht. ${p.curatele?.error || ""}`.trim() }
      const treffers = p.curatele.result.treffers.filter((t) => t.volledigeMatch && new RegExp(soort, "i").test(t.soortRegister))
      const loopt = treffers.find((t) => t.actief !== false)
      if (loopt) {
        return soort === "curatele"
          ? { uitkomst: "stop", tekst: `${p.naam} staat onder curatele${loopt.actief === undefined ? " (of dit nog loopt is niet vast te stellen)" : ""} en kan niet zelf geldig tekenen.` }
          : { uitkomst: "let_op", tekst: `${p.naam} staat onder bewind${loopt.actief === undefined ? " (of dit nog loopt is niet vast te stellen)" : ""}: de bewindvoerder tekent mee.` }
      }
      if (treffers.length) return { uitkomst: "let_op", tekst: `${p.naam}: een eerdere ${soort === "curatele" ? "curatele" : "bewindvoering"} die is geëindigd${treffers[0].datumEinde ? ` op ${dagIso(treffers[0].datumEinde)}` : ""}.` }
      return { uitkomst: "goed", tekst: "" }
    })
    if (personen.length === 0) return { uitkomst: "onbekend", tekst: "Er is geen persoon om te zoeken." }
    return samen(delen, `Geen ${soort === "curatele" ? "curatele" : "bewind"} gevonden voor ${opsomming(personen.map((p) => p.naam))} (register geraadpleegd op ${op}).`)
  }
  uit.set(6, voor("curatele"))
  uit.set(7, voor("bewind"))
}

function insolventie(ctx: Context, uit: Regels) {
  const zakelijk = isBedrijf(ctx.aanvraag)
  if (!ctx.registers) {
    for (const nr of zakelijk ? [28, 29, 30] : [28, 29]) uit.set(nr, { uitkomst: "onbekend", tekst: NIET_GERAADPLEEGD })
    return
  }
  const op = dag(ctx.registers.op)
  const personen = ctx.registers.subjecten.filter((s) => s.type === "natural_person")
  const voor = (faillissement: boolean): Oordeel => {
    const wat = faillissement ? "faillissement" : "surseance of schuldsanering"
    const delen: Oordeel[] = personen.map((p) => {
      const r = p.insolventie.result
      if (!r) return { uitkomst: "onbekend", tekst: `${p.naam}: niet gezocht. ${p.insolventie.error || ""}`.trim() }
      const zaken = r.publicaties.filter((z) => (z.soort === "Faillissement") === faillissement)
      const loopt = zaken.find((z) => z.actief !== false)
      const waar = (z: { publicatienummer: string; rechtbank: string }) => [z.publicatienummer, z.rechtbank].filter(Boolean).join(", ")
      if (loopt) return { uitkomst: "stop", tekst: `${p.naam}: ${loopt.soort.toLowerCase()}${loopt.actief === null ? ", of dit nog loopt is niet vast te stellen" : ", loopt"} (${waar(loopt)}).` }
      if (zaken.length) return { uitkomst: "let_op", tekst: `${p.naam}: ${zaken[0].soort.toLowerCase()} dat is geëindigd (${waar(zaken[0])}).` }
      if (r.nietGelezen) return { uitkomst: "let_op", tekst: `${p.naam}: het register noemt nog ${r.nietGelezen} ${r.nietGelezen === 1 ? "zaak die niet is" : "zaken die niet zijn"} opgehaald.` }
      return { uitkomst: "goed", tekst: "" }
    })
    if (personen.length === 0) return { uitkomst: "onbekend", tekst: "Er is geen persoon om te zoeken." }
    return samen(delen, `Geen ${wat} gevonden voor ${opsomming(personen.map((p) => p.naam))} (register geraadpleegd op ${op}). Het register bewaart een zaak tot zes maanden na het einde.`)
  }
  uit.set(28, voor(true))
  uit.set(29, voor(false))

  if (!zakelijk) return
  const bedrijven = ctx.registers.subjecten.filter((s) => s.type === "legal_entity")
  const delen: Oordeel[] = bedrijven.map((b) => {
    const r = b.insolventie.result
    if (!r) return { uitkomst: "onbekend", tekst: `${b.naam}: niet gezocht. ${b.insolventie.error || ""}`.trim() }
    const exact = zoekwijzeExact(r)
    const loopt = lopendeZaken(r)[0]
    const waar = (z: { publicatienummer: string; rechtbank: string; naam: string }) => [exact ? "" : z.naam, z.publicatienummer, z.rechtbank].filter(Boolean).join(", ")
    if (loopt) {
      return exact
        ? { uitkomst: "stop", tekst: `${b.naam}: ${loopt.soort.toLowerCase()}${loopt.actief === null ? ", of dit nog loopt is niet vast te stellen" : ", loopt"} (${waar(loopt)}).` }
        : { uitkomst: "let_op", tekst: `Op de naam ${b.naam} is een ${loopt.soort.toLowerCase()} gevonden (${waar(loopt)}). Er is op naam gezocht, niet op KvK-nummer: kijk of het om hetzelfde bedrijf gaat.` }
    }
    if (r.publicaties.length) return { uitkomst: "let_op", tekst: `${b.naam}: ${r.publicaties[0].soort.toLowerCase()} dat is geëindigd (${waar(r.publicaties[0])}).` }
    if (r.nietGelezen) return { uitkomst: "let_op", tekst: `${b.naam}: het register noemt ${r.nietGelezen} ${r.nietGelezen === 1 ? "zaak die niet is" : "zaken die niet zijn"} opgehaald.` }
    return exact
      ? { uitkomst: "goed", tekst: "" }
      : { uitkomst: "onbekend", tekst: `Op de naam ${b.naam} is niets gevonden. Zonder KvK-nummer is dat geen zekerheid.` }
  })
  if (bedrijven.length) uit.set(30, samen(delen, `Geen faillissement of surseance gevonden voor ${opsomming(bedrijven.map((b) => b.naam))} (register geraadpleegd op ${op}).`))
}

const LIJST: Record<TopicSoort, { nr: number; naam: string; wie: "persoon" | "bedrijf" | "alle" }[]> = {
  sanctie: [{ nr: 38, naam: "een sanctielijst", wie: "persoon" }, { nr: 39, naam: "een sanctielijst", wie: "bedrijf" }],
  pep: [{ nr: 40, naam: "een lijst van politiek prominente personen", wie: "persoon" }],
  rca: [{ nr: 41, naam: "een lijst van familie en naaste relaties van politiek prominente personen", wie: "persoon" }],
  opsporing: [{ nr: 42, naam: "een opsporingslijst of een lijst van strafzaken", wie: "alle" }],
  toezicht: [{ nr: 43, naam: "een lijst van maatregelen en waarschuwingen van toezichthouders", wie: "alle" }],
}

// A hit on a sanctions list or a wanted list stops until a colleague has
// looked, also when it is only possible. The other lists ask for a look.
function uitkomstVan(soort: TopicSoort, niveau: Niveau): Uitkomst {
  if (soort === "sanctie" || soort === "opsporing") return niveau === "zwak" ? "let_op" : "stop"
  return "let_op"
}

function sancties(ctx: Context, uit: Regels) {
  const zakelijk = isBedrijf(ctx.aanvraag)
  const nrs = Object.values(LIJST).flat().filter((l) => zakelijk || l.wie !== "bedrijf").map((l) => l.nr)
  if (!ctx.registers) { for (const nr of nrs) uit.set(nr, { uitkomst: "onbekend", tekst: NIET_GERAADPLEEGD }); return }
  const op = dag(ctx.registers.op)

  for (const [soort, checks] of Object.entries(LIJST) as [TopicSoort, typeof LIJST[TopicSoort]][]) {
    for (const check of checks) {
      if (check.wie === "bedrijf" && !zakelijk) continue
      const subjecten = ctx.registers.subjecten.filter((s) => check.wie === "alle" || (check.wie === "persoon") === (s.type === "natural_person"))
      if (subjecten.length === 0) { uit.set(check.nr, { uitkomst: "onbekend", tekst: check.wie === "bedrijf" ? "Er is geen bedrijf gescreend." : "Er is geen persoon gescreend." }); continue }
      let naamgenoten = 0
      const delen: Oordeel[] = subjecten.map((s) => {
        if (!s.sancties.result) return { uitkomst: "onbekend", tekst: `${s.naam}: niet gescreend. ${s.sancties.error || ""}`.trim() }
        const o = sanctieOordeel(s, s.sancties.result)
        naamgenoten += o.naamgenoten
        const gevonden = o.oordelen.find((x) => x.soort === soort)
        if (!gevonden) return { uitkomst: "goed", tekst: "" }
        const hoe = gevonden.niveau === "treffer" ? "Treffer, naam en geboortedatum komen overeen" : gevonden.niveau === "mogelijk" ? "Mogelijke treffer" : "Een naam die erop lijkt"
        return { uitkomst: uitkomstVan(soort, gevonden.niveau), tekst: `${s.naam}: ${hoe.toLowerCase()} op ${check.naam}: ${gevonden.namen.join(", ")}.${gevonden.niveau === "treffer" ? "" : " Vergelijk geboortedatum en land in OpenSanctions."}` }
      })
      const erbij = naamgenoten && soort === "sanctie" ? ` ${naamgenoten} ${naamgenoten === 1 ? "naamgenoot" : "naamgenoten"} met een andere geboortedatum ${naamgenoten === 1 ? "telt" : "tellen"} niet mee.` : ""
      uit.set(check.nr, samen(delen, `Geen treffer op ${check.naam} voor ${opsomming(subjecten.map((s) => s.naam))} (gescreend op ${op}).${erbij}`))
    }
  }
}

/* ---------- the achtergrondcheck ---------- */

const CATEGORIE: Record<string, number> = { strafrechtelijk: 49, faillissement: 50, civiel: 51, toezichthouder: 52, adverse_media: 54, netwerk: 55, sector: 56 }
const ERNST: Record<string, number> = { CRITICAL: 5, HIGH: 4, MEDIUM: 3, LOW: 2, INFO: 1 }
const ERNST_NAAM: Record<string, string> = { CRITICAL: "kritiek", HIGH: "hoog", MEDIUM: "middel", LOW: "laag", INFO: "ter informatie" }

function alsMs(v: unknown): number {
  if (typeof v === "number") return v
  if (typeof v === "string") return Date.parse(v) || 0
  const d = (v as { toDate?: () => Date } | null)?.toDate?.()
  return d instanceof Date ? d.getTime() : 0
}

function achtergrond(ctx: Context, uit: Regels) {
  const a = ctx.aanvraag
  const nrs = Object.values(CATEGORIE)
  const lijst = Array.isArray(a.reputationScanResults) ? (a.reputationScanResults as { result?: Record<string, unknown> | null }[]) : []
  const alle = lijst.map((r) => r?.result).filter((r): r is Record<string, unknown> => !!r && typeof r === "object")
  // A report made from the registers alone (lib/register-rapport.ts) did not
  // search the internet: no finding there is not "nothing found".
  const resultaten = alle.filter((r) => r.zonderAi !== true)
  if (resultaten.length === 0) {
    const tekst = alle.length
      ? "De laatste achtergrondcheck raadpleegde alleen de registers: de zoekopdrachten op internet door de AI staan uit. Zoek zo nodig zelf."
      : "Er is nog geen achtergrondcheck met de zoekopdrachten op internet voor deze aanvraag."
    for (const nr of nrs) uit.set(nr, { uitkomst: "onbekend", tekst })
    return
  }
  const wanneer = alsMs(a.reputationScanCompleted)
  const van = wanneer ? ` van ${dag(wanneer)}` : ""
  const perCheck = new Map<number, { ernst: string; zeker: boolean }[]>()
  for (const r of resultaten) {
    for (const f of Array.isArray(r.detailedFindings) ? (r.detailedFindings as Record<string, unknown>[]) : []) {
      const nr = CATEGORIE[str(f?.category)]
      if (!nr) continue
      perCheck.set(nr, [...(perCheck.get(nr) ?? []), { ernst: str(f.severity).toUpperCase(), zeker: str(f.matchConfidence).toUpperCase() === "HIGH" }])
    }
  }
  for (const nr of nrs) {
    const vondsten = perCheck.get(nr) ?? []
    const zwaar = vondsten.filter((v) => (ERNST[v.ernst] ?? 0) >= 3)
    if (zwaar.length === 0) {
      uit.set(nr, { uitkomst: "goed", tekst: vondsten.length
        ? `Alleen lichte of neutrale bevindingen (${vondsten.length}) in de achtergrondcheck${van}.`
        : `Geen bevindingen in de achtergrondcheck${van}.` })
      continue
    }
    const top = zwaar.reduce((x, y) => ((ERNST[y.ernst] ?? 0) > (ERNST[x.ernst] ?? 0) ? y : x))
    uit.set(nr, {
      uitkomst: top.ernst === "CRITICAL" && top.zeker ? "stop" : "let_op",
      tekst: `${zwaar.length} ${zwaar.length === 1 ? "bevinding" : "bevindingen"} in de achtergrondcheck${van}, de zwaarste: ${ERNST_NAAM[top.ernst] || top.ernst.toLowerCase()}${top.zeker ? "" : ", niet zeker dezelfde persoon of hetzelfde bedrijf"}. Open de achtergrondcheck voor de bronnen.`,
    })
  }
}

/* ---------- figures ---------- */

function cijfers(ctx: Context, uit: Regels) {
  const stukken = gelezen(ctx, "annual_accounts")
  const jaren = stukken
    .map((s) => ({
      jaar: tekstveld(s, "fiscal_year") || String(getal(veld(s, "fiscal_year")) ?? ""), ev: getal(veld(s, "total_equity")), vv: getal(veld(s, "total_liabilities")), winst: getal(veld(s, "net_profit")),
      // What the rule reader was not sure of (lib/jaarrekening-lezen.ts): its sums did not come out, or a figure was not found.
      onzeker: Array.isArray(s.letOp) ? str(s.letOp[0]) : "",
      vorigJaar: tekstveld(s, "previous_fiscal_year"), vorigEv: getal(veld(s, "total_equity_previous")), vorigWinst: getal(veld(s, "net_profit_previous")),
    }))
    .sort((x, y) => y.jaar.localeCompare(x.jaar))
  if (jaren.length === 0) return
  const namen = jaren.map((j) => j.jaar).filter(Boolean)
  uit.set(61, { uitkomst: "onbekend", tekst: `Jaarrekening gelezen${namen.length ? ` over ${opsomming(namen)}` : ""}. Of dit de jaren zijn die nodig zijn, beoordeel je zelf.` })
  const laatste = jaren[0]
  // Figures that were not read with certainty are not judged: a wrong figure
  // must not end as "goed". They stand with the document for a colleague to read.
  if (laatste.onzeker) {
    const tekst = `De jaarrekening${laatste.jaar ? ` van ${laatste.jaar}` : ""} is niet met zekerheid gelezen: ${laatste.onzeker}. Lees het stuk zelf.`
    uit.set(62, { uitkomst: "onbekend", tekst })
    uit.set(63, { uitkomst: "onbekend", tekst })
    return
  }
  if (laatste.ev !== null && laatste.vv !== null && laatste.ev + laatste.vv > 0) {
    uit.set(62, { uitkomst: "onbekend", tekst: `Eigen vermogen ${euro(laatste.ev)}, vreemd vermogen ${euro(laatste.vv)}, solvabiliteit ${pct((laatste.ev / (laatste.ev + laatste.vv)) * 100)}${laatste.jaar ? ` (jaarrekening ${laatste.jaar})` : ""}. Of dit genoeg is, beoordeel je zelf.` })
  }
  // The years to look at for a loss: every jaarrekening that was read with
  // certainty, and for the year before one of those, when its own jaarrekening
  // is not there, the comparison column of the later one.
  const zeker = jaren.filter((j) => !j.onzeker)
  const kolom = zeker.filter((j) => j.vorigJaar && j.vorigWinst !== null && !jaren.some((x) => x.jaar === j.vorigJaar)).map((j) => ({ jaar: j.vorigJaar, winst: j.vorigWinst }))
  const reeks = [...zeker.map((j) => ({ jaar: j.jaar, winst: j.winst })), ...kolom.filter((k, i) => kolom.findIndex((x) => x.jaar === k.jaar) === i)].sort((x, y) => y.jaar.localeCompare(x.jaar))
  const zorgen: string[] = []
  if (laatste.ev !== null && laatste.ev < 0) zorgen.push(`negatief eigen vermogen (${euro(laatste.ev)}) in ${laatste.jaar || "het laatste jaar"}`)
  const verlies = reeks.filter((j) => j.winst !== null && j.winst < 0)
  if (verlies.length >= 2) zorgen.push(`verlies in ${opsomming(verlies.map((j) => j.jaar || "een jaar"))}`)
  else if (verlies.length === 1 && reeks.length === 1) zorgen.push(`verlies in ${verlies[0].jaar || "het enige gelezen jaar"}`)
  if (laatste.ev !== null || reeks.some((j) => j.winst !== null)) {
    const over = zeker.map((j) => j.jaar).filter(Boolean)
    const erbij = kolom.map((k) => k.jaar).filter((j, i, a) => a.indexOf(j) === i)
    const jarenTekst = over.length ? ` (${opsomming(over)}${erbij.length ? `, met de vergelijkende cijfers van ${opsomming(erbij)}` : ""})` : ""
    uit.set(63, zorgen.length
      ? { uitkomst: "let_op", tekst: `Volgens de gelezen jaarrekening: ${opsomming(zorgen)}.` }
      : { uitkomst: "goed", tekst: `Geen negatief eigen vermogen en geen verlies jaar op jaar in de gelezen jaarrekening${jarenTekst}.` })
  }
}

function krediet(ctx: Context, uit: Regels) {
  const bkr = gelezen(ctx, "bkr_overview")
  if (bkr.length === 0) return
  const achterstand = bkr.some((s) => veld(s, "has_arrears") === true)
  const weet = bkr.some((s) => typeof veld(s, "has_arrears") === "boolean")
  if (!weet) return
  uit.set(33, achterstand
    ? { uitkomst: "let_op", tekst: "Het BKR-overzicht van de aanvrager noemt een achterstand of een bijzonderheid." }
    : { uitkomst: "goed", tekst: "Het BKR-overzicht van de aanvrager noemt geen achterstand." })
}

/* ---------- the onderpand ---------- */

interface Hypotheekstuk { adres: string; hypotheken: { houder: string; bedrag: number }[]; beslagen: number; onzeker: string[] }

function hypotheekstukken(ctx: Context): Hypotheekstuk[] {
  return gelezen(ctx, "kadaster_hypotheek").map((s) => ({
    adres: tekstveld(s, "property_address") || tekstveld(s, "cadastral_designation") || s.naam,
    hypotheken: lijstveld(s, "mortgages").map((h) => ({ houder: str(h.lender), bedrag: getal(h.amount) ?? 0 })),
    beslagen: lijstveld(s, "attachments").length,
    onzeker: Array.isArray(s.letOp) ? s.letOp.filter((x): x is string => typeof x === "string") : [],
  }))
}

function onderpand(ctx: Context, uit: Regels) {
  const a = ctx.aanvraag
  const stukken = hypotheekstukken(ctx)
  const aantal = onderpandenVan(a).length

  if (stukken.length > 0) {
    const waarvoor = `${stukken.length} ${stukken.length === 1 ? "stuk" : "stukken"} hypotheekinformatie van het Kadaster${aantal > stukken.length ? `, voor ${aantal} onderpanden` : ""}`
    const metHypotheek = stukken.filter((s) => s.hypotheken.length > 0)
    const regels = metHypotheek.map((s) => `${s.adres}: ${s.hypotheken.map((h) => [h.houder, h.bedrag ? euro(h.bedrag) : ""].filter(Boolean).join(" ")).join("; ")}`)
    const tekort = aantal > stukken.length ? " Niet van elk onderpand is hypotheekinformatie gelezen." : ""
    uit.set(77, metHypotheek.length
      ? { uitkomst: "let_op", tekst: `Ingeschreven hypotheken volgens ${waarvoor}. ${regels.join(". ")}. De rang van de nieuwe hypotheek hangt af van wat wordt afgelost.${tekort}` }
      : { uitkomst: aantal > stukken.length ? "onbekend" : "goed", tekst: `Geen hypotheek ingeschreven volgens ${waarvoor}.${tekort}` })

    const metBeslag = stukken.filter((s) => s.beslagen > 0)
    const onzeker = stukken.filter((s) => s.onzeker.length > 0)
    uit.set(78, metBeslag.length
      ? { uitkomst: "stop", tekst: `Beslag op ${opsomming(metBeslag.map((s) => s.adres))} volgens de hypotheekinformatie van het Kadaster.` }
      : onzeker.length
        ? { uitkomst: "let_op", tekst: `De hypotheekinformatie van ${opsomming(onzeker.map((s) => s.adres))} is niet met zekerheid gelezen: ${onzeker[0].onzeker[0]}` }
        : { uitkomst: aantal > stukken.length ? "onbekend" : "goed", tekst: `Geen beslag volgens ${waarvoor}.${tekort}` })
  }

  // The owner according to the Kadaster, when the eigendomsinformatie was read.
  const eigendom = gelezen(ctx, "kadaster_eigendom")
  const eigenaren = eigendom.flatMap((s) => lijstveld(s, "owners").map((o) => str(o.name))).filter(Boolean)
  if (eigenaren.length > 0) {
    const kandidaten = [...personenVan(a), ...(isBedrijf(a) ? [{ naam: str(a.bedrijfsnaam), achternaam: str(a.bedrijfsnaam), dob: "", rol: "bedrijf" }] : [])]
    const vreemd = eigenaren.filter((e) => !kandidaten.some((k) => naamIn(e, k)))
    uit.set(73, vreemd.length === 0
      ? { uitkomst: "goed", tekst: `Eigenaar volgens het Kadaster: ${opsomming([...new Set(eigenaren)])}. Dat is de aanvrager.` }
      : { uitkomst: "let_op", tekst: `Eigenaar volgens het Kadaster: ${opsomming([...new Set(eigenaren)])}. ${opsomming([...new Set(vreemd)])} ${vreemd.length === 1 ? "is" : "zijn"} niet de aanvrager. Bij een aankoop is dat de verkoper.` })
    const lasten = eigendom.map((s) => tekstveld(s, "encumbrances")).filter(Boolean)
    if (lasten.length) uit.set(79, { uitkomst: "let_op", tekst: `Aantekeningen bij het Kadaster: ${lasten.join(" ").slice(0, 300)}` })
  }

  // The valuation report: there, and how old.
  const taxaties = gelezen(ctx, "property_appraisal")
  if (taxaties.length > 0) {
    const delen: Oordeel[] = taxaties.map((s) => {
      const op = isoDatum(tekstveld(s, "appraisal_date"))
      const waar = tekstveld(s, "property_address") || s.naam
      if (!op) return { uitkomst: "onbekend", tekst: `Van de taxatie van ${waar} is geen datum gelezen.` }
      const maanden = (ctx.nu - Date.parse(op)) / (30.44 * 24 * 3600 * 1000)
      return maanden > TAXATIE_MAX_MAANDEN
        ? { uitkomst: "let_op", tekst: `De taxatie van ${waar} is van ${dagIso(op)} en ouder dan ${TAXATIE_MAX_MAANDEN} maanden.` }
        : { uitkomst: "goed", tekst: "" }
    })
    uit.set(87, samen(delen, `${taxaties.length === 1 ? "Het taxatierapport is" : `${taxaties.length} taxatierapporten zijn`} gelezen en niet ouder dan ${TAXATIE_MAX_MAANDEN} maanden. Of het volledig is, beoordeel je zelf.`))
  }

  ltv(ctx, uit, stukken)
}

// All debt on the onderpand over its value, as the firm says it on its site:
// the existing mortgage counts. What the Kadaster holds is the registered
// amount, not what is owed now, and an existing mortgage may be paid off with
// the new loan. So the rule gives both figures and only judges by itself
// what does not depend on that.
function ltv(ctx: Context, uit: Regels, stukken: Hypotheekstuk[]) {
  const a = ctx.aanvraag
  // The loan as it stands now: the termsheet or the quote-mail that was saved
  // last goes before what the adviser asked for (lib/leningen.ts).
  const condities = actueleCondities(a as AanvraagForLening)
  const lening = condities.velden.hoofdsom ?? null
  const volgens = condities.bron === "termsheet" ? " volgens de termsheet" : condities.bron === "quote" ? " volgens de quote-mail" : ""
  const objecten = Array.isArray(a.objects) ? (a.objects as Record<string, unknown>[]) : []
  const waarden = objecten.map((o) => parseBedrag(o?.waarde)).filter((w): w is number => w !== null && w > 0)
  const waarde = waarden.reduce((s, w) => s + w, 0)
  if (!lening || !waarde || waarden.length < Math.max(1, objecten.length)) {
    uit.set(92, { uitkomst: "onbekend", tekst: !lening ? "Het leenbedrag is niet bekend." : "Niet van elk onderpand is een waarde ingevuld in de aanvraag." })
    return
  }
  const goedTot = LTV_GOED_TOT
  const maximum = LTV_MAXIMUM
  const ingeschreven = stukken.flatMap((s) => s.hypotheken).reduce((s, h) => s + h.bedrag, 0)
  const alleen = (lening / waarde) * 100
  const metAlles = ((lening + ingeschreven) / waarde) * 100
  const basis = `Lening ${euro(lening)}${volgens} op een opgegeven waarde van ${euro(waarde)}: ${pct(alleen)}.`
  const grens = `Grens: tot ${goedTot}% gewoon, maximaal ${maximum}%.`
  const bron = " De waarde komt uit de aanvraag, niet uit een taxatie."

  if (alleen > maximum) { uit.set(92, { uitkomst: "stop", tekst: `${basis} Dat is boven het maximum van ${maximum}%.${bron}` }); return }
  if (ingeschreven > 0) {
    uit.set(92, { uitkomst: "let_op", tekst: `${basis} Met de hypotheken die nu zijn ingeschreven (${euro(ingeschreven)}) is het ${pct(metAlles)}. Wat telt hangt af van wat wordt afgelost en van wat er nog openstaat. ${grens}${bron}` })
    return
  }
  const zonderKadaster = stukken.length === 0 ? " Bestaande hypotheken zijn niet meegeteld: er is geen hypotheekinformatie van het Kadaster gelezen." : ""
  uit.set(92, alleen > goedTot
    ? { uitkomst: "let_op", tekst: `${basis} Dat is boven ${goedTot}% en binnen het maximum van ${maximum}%.${zonderKadaster}${bron}` }
    : { uitkomst: stukken.length === 0 ? "onbekend" : "goed", tekst: `${basis} ${grens}${zonderKadaster}${bron}` })
}

/* ---------- the dossier as a whole ---------- */

function samenhang(ctx: Context, uit: Regels) {
  const personen = personenVan(ctx.aanvraag)
  // The names in the documents that are about a person.
  const NAAMVELD: [string, string][] = [["passport", "full_name"], ["brp_extract", "full_name"], ["bkr_overview", "person_name"], ["tax_document", "taxpayer_name"], ["payslip", "employee_name"]]
  const namen = NAAMVELD.flatMap(([soort, sleutel]) => gelezen(ctx, soort).map((s) => ({ stuk: s.naam, naam: tekstveld(s, sleutel) }))).filter((n) => n.naam)
  if (namen.length > 0 && personen.length > 0) {
    const vreemd = namen.filter((n) => !personen.some((p) => naamIn(n.naam, p)))
    uit.set(108, vreemd.length === 0
      ? { uitkomst: "goed", tekst: `De naam in ${namen.length} gelezen ${namen.length === 1 ? "stuk" : "stukken"} is die van de aanvrager of de mede-aanvrager. Adressen en geboortedata zijn niet in elk stuk te vergelijken.` }
      : { uitkomst: "let_op", tekst: `Een andere naam dan de aanvrager in ${opsomming(vreemd.slice(0, 4).map((v) => v.stuk))}.` })
  }

  if (ctx.eerder.length === 0) {
    uit.set(114, { uitkomst: "goed", tekst: "Niet eerder gezien: geen andere aanvraag in het portaal met dezelfde persoon, hetzelfde bedrijf of hetzelfde onderpand." })
  } else {
    const regels = ctx.eerder.slice(0, 5).map((e) => `${e.naam}${e.datum || e.afgewezen ? ` (${[e.datum ? dagIso(e.datum) : "", e.afgewezen ? "afgewezen" : ""].filter(Boolean).join(", ")})` : ""}: ${opsomming(e.gelijk)}`)
    uit.set(114, { uitkomst: "let_op", tekst: `Eerder gezien in het portaal. ${regels.join(". ")}.${ctx.eerder.length > 5 ? ` En nog ${ctx.eerder.length - 5}.` : ""}` })
  }
}

/**
 * What the portal can say now, per number of the catalogue. A check that is
 * not in the answer has no outcome of the system.
 */
export function beoordeel(ctx: Context): Map<number, Oordeel> {
  const uit: Regels = new Map()
  persoonEnAdres(ctx, uit)
  identiteit(ctx, uit)
  woonadres(ctx, uit)
  curatele(ctx, uit)
  insolventie(ctx, uit)
  sancties(ctx, uit)
  achtergrond(ctx, uit)
  cijfers(ctx, uit)
  krediet(ctx, uit)
  onderpand(ctx, uit)
  samenhang(ctx, uit)
  // Last, so "does not apply" wins for a private applicant.
  bedrijf(ctx, uit)
  return uit
}

/* ---------- seen before ---------- */

const straat = (adres: string) => norm(adres.split(",")[0])

/**
 * What an other aanvraag shares with this one: the KvK number, a person (name
 * and date of birth) or an onderpand (street with house number and postcode
 * or place). Empty when it shares nothing.
 */
export function gelijkAan(dit: Record<string, unknown>, ander: Record<string, unknown>): string[] {
  const gelijk: string[] = []
  const kvk = (a: Record<string, unknown>) => str(a.kvkNummer).replace(/\D/g, "")
  if (kvk(dit).length === 8 && kvk(dit) === kvk(ander)) gelijk.push("hetzelfde bedrijf")

  const sleutel = (p: Persoon) => (isoDatum(p.dob) ? `${norm(p.achternaam || p.naam.split(/\s+/).slice(-1)[0] || "")}|${isoDatum(p.dob)}` : "")
  const eigen = new Set(personenVan(dit).map(sleutel).filter((s) => s.length > 12))
  if (personenVan(ander).some((p) => eigen.has(sleutel(p)))) gelijk.push("dezelfde persoon")

  const pand = (o: { adres: string; postcode: string; plaats: string }) => (straat(o.adres).length >= 4 ? `${straat(o.adres)}|${norm(o.postcode) || norm(o.plaats)}` : "")
  const panden = new Set(onderpandenVan(dit).map(pand).filter(Boolean))
  if (onderpandenVan(ander).some((o) => panden.has(pand(o)))) gelijk.push("hetzelfde onderpand")
  return gelijk
}
