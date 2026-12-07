// Beheer > Dashboard: the overview of loans that are being prepared, the digital
// version of the whiteboard at the office (Olivier, 2026-11-26: "Wij doen dit nu
// op een whiteboard bij ons op kantoor maar willen dit digitaliseren").
//
// One row per loan, with the columns of the board. A row is added by hand or
// from an aanvraag. After the notary the row goes to the archive. The rows live
// in a collection of their own (`leningen`) and never change an aanvraag.
//
// Since 2026-11-26 (second round, Olivier): the overview is split in three
// phases (termsheet afgegeven, quote verstuurd, recent ontvangen), only the
// bruto rente is filled in and the other two rates follow from it, and the
// passeerdatum is a real date the rows are sorted on.
//
// Since 2026-11-27 the overview is the dashboard of Beheer (`/admin`), no longer
// a page of its own. The collection and the routes kept their name.
//
// Since 2026-12-04 a row follows its aanvraag (Olivier: "dat alles wat er
// gebeurt terug komt in het overzicht van de status van de leningen"): a new
// aanvraag gets a row by itself, and a saved quote-mail, a saved termsheet, a
// change of status and a rejection are carried to the row by the server
// (lib/lening-sync.ts). What a row takes from a quote-mail or a termsheet is
// decided here (leningVeldenUitQuote, leningVeldenUitTermsheet).
//
// This file has no server imports: the page and the routes both use it.

import { computeLtv, type LtvObject } from "./generators/ltv"
import { leningdelenTotal, loanPartsBaseTotal } from "./generators/leningdelen"

export const LENINGEN_COLLECTION = "leningen"

export type LeningStatus = "actief" | "archief"

// A row that left the overview stands in one of two lists (Olivier,
// 2026-12-07: "Dat moeten 'Overzicht', 'Gefund' en Afgevallen/afgewezen of iets
// dergelijks"): "gefund" for a loan that went through, "afgevallen" for one
// that did not (withdrawn, rejected, the aanvraag removed). Stored as `lijst`
// beside `status: "archief"`. A row that was archived before the lists existed
// has no `lijst`: lijstVan reads it from why it was archived.
export type LeningLijst = "gefund" | "afgevallen"
export const LENING_LIJSTEN: { id: LeningLijst; label: string; leeg: string }[] = [
  { id: "gefund", label: "Gefund", leeg: "Nog geen leningen. Een lening komt hier als hij is gefund en gepasseerd." },
  { id: "afgevallen", label: "Afgevallen", leeg: "Nog geen leningen. Een lening komt hier als hij niet doorgaat of is afgewezen." },
]

// The reason a colleague gives when a row goes to Afgevallen (Olivier,
// 2026-12-07: "als we een lening op afgevallen zetten moet er een functie
// komen om een reden te geven"). Free text, not required.
export const AFGEVALLEN_REDEN_MAX = 500

/**
 * What the list Afgevallen shows as the reason of a row: what the colleague
 * wrote, otherwise why the server put the row there.
 */
export function afgevallenRedenTekst(l: Pick<Lening, "afgevallenReden" | "archiefReden">): string {
  return l.afgevallenReden || (l.archiefReden === "afgewezen" ? "Aanvraag afgewezen" : l.archiefReden === "verwijderd" ? "Aanvraag verwijderd" : "")
}

/** The list of a stored row that is not on the overview. */
export function lijstVan(d: { lijst?: unknown; archiefReden?: unknown }): LeningLijst {
  if (d.lijst === "gefund" || d.lijst === "afgevallen") return d.lijst
  return d.archiefReden === "afgewezen" || d.archiefReden === "verwijderd" ? "afgevallen" : "gefund"
}

export interface LeningFields {
  project: string
  hoofdsom: number
  // "Gefund" on the board: the investors have committed the money.
  gefund: boolean
  // A quote-mail went out.
  quote: boolean
  // The column "start" on the board: is there a termsheet, and is it paid.
  termsheet: boolean
  betaald: boolean
  // The rate of the quote, percent per year. null = not filled in. What the
  // borrower pays and what the investor gets follow from it (renteLeningnemer,
  // renteNetto).
  brutoRente: number | null
  duurMaanden: number | null
  // Free text, as on the board: "1e", "2e", "1e (2x)".
  zekerheid: string
  // Free text, as on the board: "50%", "<70%", "50-70%".
  ltv: string
  // "YYYY-MM-DD", or "" when not known yet.
  passeerDatum: string
  opmerking: string
  // The behandelingskosten of the loan in whole euros, as the quote-mail or
  // the termsheet names them, or typed on the overview. null = not filled in.
  // The dashboard adds them up for the loans that are funded (Olivier,
  // 2026-12-07: "een teller die bijhoudt hoeveel behandelingskosten we hebben
  // gefactureerd"; asked where the amount comes from: the quote or termsheet).
  behandelingskosten: number | null
}

export interface Lening extends LeningFields {
  id: string
  status: LeningStatus
  // Rows from before the passeerdatum was a date carry the text of the board
  // ("half dec"). As long as such a row has not been saved with a date, the
  // date above is an estimate from this text, and the text is shown with it.
  passeerTekst: string
  // The aanvraag this row belongs to, "" when added by hand and never linked.
  aanvraagId: string
  // Kept on the row by the server for a row with an aanvraag, so the list is
  // one read: the status of the aanvraag ("" when not known), the office it
  // came through and the person who submitted it.
  aanvraagStatus: string
  kantoor: string
  indiener: string
  // Why the server put the row in the archive ("afgewezen", "verwijderd"),
  // "" when a colleague did or when it is on the overview.
  archiefReden: string
  // The list a row that left the overview stands in, "" on the overview.
  lijst: LeningLijst | ""
  // Why a colleague put the row under Afgevallen, in his own words. "" when
  // none was given or the row is not there.
  afgevallenReden: string
  createdAt: string | null
  updatedAt: string | null
  archivedAt: string | null
}

export const LENING_LIMITS = {
  project: 120,
  short: 40,
  opmerking: 1000,
  hoofdsom: 1_000_000_000,
  rente: 100,
  duur: 600,
  behandelingskosten: 100_000_000,
}

export const EMPTY_LENING: LeningFields = {
  project: "",
  hoofdsom: 0,
  gefund: false,
  quote: false,
  termsheet: false,
  betaald: false,
  brutoRente: null,
  duurMaanden: null,
  zekerheid: "",
  ltv: "",
  passeerDatum: "",
  opmerking: "",
  behandelingskosten: null,
}

// The status of the aanvraag a row belongs to, as the row shows it. The same
// words and colours as on the card of the aanvraag in Beheer. "verwijderd" is
// not a status of an aanvraag: the server puts it on the row of an aanvraag
// that was removed.
export const AANVRAAG_STATUS_OP_RIJ: Record<string, { label: string; color: string; bg: string }> = {
  ingediend: { label: "Ingediend", color: "#1E3A5F", bg: "#EFF6FF" },
  in_behandeling: { label: "In behandeling", color: "#92400E", bg: "#FFFBEB" },
  aanvullend_nodig: { label: "Aanvullende info nodig", color: "#7C3AED", bg: "#F5F3FF" },
  goedgekeurd: { label: "Goedgekeurd", color: "#065F46", bg: "#ECFDF5" },
  afgewezen: { label: "Afgewezen", color: "#991B1B", bg: "#FEF2F2" },
  verwijderd: { label: "Aanvraag verwijderd", color: "#4B5563", bg: "#F3F4F6" },
}

/* ---------- the three rates ---------- */

// Olivier, 2026-11-26: "als wij een quote opmaken staat daar de bruto rente in
// en daar komen 0,07% administratiekosten bovenop voor de leningnemer [...]
// Van de bruto rente gaat er 0,08% per maand af voor de investeerder. Dat wordt
// dan de netto rente". Both are percent per month. The same 0,07 is in the
// quote-mail and the same 0,08 is the default beheervergoeding of the pitch.
export const ADMINISTRATIEKOSTEN_PCT_PER_MAAND = 0.07
export const BEHEERVERGOEDING_PCT_PER_MAAND = 0.08

const round3 = (n: number) => Math.round(n * 1000) / 1000

/** What the borrower pays per year: the bruto rente plus the administratiekosten. */
export function renteLeningnemer(bruto: number | null): number | null {
  return bruto === null ? null : round3(bruto + ADMINISTRATIEKOSTEN_PCT_PER_MAAND * 12)
}

/** What the investor gets per year: the bruto rente minus the beheervergoeding. */
export function renteNetto(bruto: number | null): number | null {
  return bruto === null ? null : round3(bruto - BEHEERVERGOEDING_PCT_PER_MAAND * 12)
}

/* ---------- the three phases ---------- */

export type LeningFase = "termsheet" | "quote" | "ontvangen"

export const LENING_FASEN: { id: LeningFase; label: string; leeg: string }[] = [
  { id: "termsheet", label: "Termsheet afgegeven", leeg: "Nog geen lening met een termsheet." },
  { id: "quote", label: "Quote verstuurd", leeg: "Geen lening waar alleen een quote voor is verstuurd." },
  { id: "ontvangen", label: "Recent ontvangen", leeg: "Geen nieuwe leningen." },
]

/** The furthest step counts: a termsheet goes before a quote. */
export function leningFase(l: Pick<LeningFields, "termsheet" | "quote">): LeningFase {
  return l.termsheet ? "termsheet" : l.quote ? "quote" : "ontvangen"
}

/* ---------- the passeerdatum ---------- */

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

/** "YYYY-MM-DD" that is a real day on the calendar. */
export function isIsoDatum(v: unknown): v is string {
  if (typeof v !== "string") return false
  const m = v.match(ISO_DATE)
  if (!m) return false
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  if (y < 2000 || y > 2100) return false
  const date = new Date(Date.UTC(y, mo - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d
}

const MAANDEN = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"]
const maandVan = (word: string) => {
  const w = word.slice(0, 3)
  return w === "maa" ? 2 : MAANDEN.indexOf(w)
}
const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate()

/**
 * A date for the text the board had before the passeerdatum became a date.
 * Olivier, 2026-11-26, chose estimates for the vague ones: "half dec" is the
 * 15th, a month alone is its last day, "kerst" is 24 December. "01-12" and
 * "30 nov" are read as they are. The year is the one of `createdIso` (when the
 * row was made), or the next when that day lies more than half a year before
 * it. Returns "" when the text is not understood.
 */
export function schatPasseerdatum(tekst: string, createdIso: string | null): string {
  const t = tekst.toLowerCase().replace(/[?.]/g, " ").trim().replace(/\s+/g, " ")
  if (!t) return ""
  let month = -1
  let day = 0 // 0 = the last day of the month
  let m: RegExpMatchArray | null
  if ((m = t.match(/^(\d{1,2})[-/](\d{1,2})$/))) { day = Number(m[1]); month = Number(m[2]) - 1 }
  else if ((m = t.match(/^(\d{1,2}) ?([a-z]{3,})$/))) { day = Number(m[1]); month = maandVan(m[2]) }
  else if ((m = t.match(/^half ([a-z]{3,})$/))) { day = 15; month = maandVan(m[1]) }
  else if (/^kerst/.test(t)) { day = 24; month = 11 }
  else if ((m = t.match(/^([a-z]{3,})$/))) { month = maandVan(m[1]) }
  if (month < 0 || month > 11) return ""

  const created = createdIso ? new Date(createdIso) : new Date()
  const base = Number.isNaN(created.getTime()) ? new Date() : created
  let year = base.getUTCFullYear()
  const at = (y: number) => {
    const d = day === 0 ? lastDay(y, month) : day
    return d >= 1 && d <= lastDay(y, month) ? Date.UTC(y, month, d) : NaN
  }
  if (Number.isNaN(at(year))) return ""
  if (at(year) < base.getTime() - 183 * 86_400_000) year += 1
  const d = day === 0 ? lastDay(year, month) : day
  return d <= lastDay(year, month) ? iso(year, month, d) : ""
}

/**
 * Whether the date made from this text of the board is a guess: the text has a
 * question mark or names no day ("half dec", "dec", "kerst?"). "01-12" and
 * "30 nov" are exact.
 */
export function passeerIsSchatting(tekst: string): boolean {
  const t = tekst.toLowerCase().trim()
  if (!t) return false
  return t.includes("?") || !/^\d{1,2}([-/]\d{1,2}| ?[a-z]{3,}\.?)$/.test(t)
}

/** "1 dec 2026" for "2026-12-01". */
export function fmtDatum(isoDate: string): string {
  const m = isoDate.match(ISO_DATE)
  if (!m) return ""
  return `${Number(m[3])} ${MAANDEN[Number(m[2]) - 1]} ${m[1]}`
}

/** Whole days from `today` ("YYYY-MM-DD") to `isoDate`. null when either is no date. */
export function dagenTot(isoDate: string, today: string): number | null {
  const a = isoDate.match(ISO_DATE)
  const b = today.match(ISO_DATE)
  if (!a || !b) return null
  return Math.round((Date.UTC(+a[1], +a[2] - 1, +a[3]) - Date.UTC(+b[1], +b[2] - 1, +b[3])) / 86_400_000)
}

/** "over 5 dagen", "morgen", "vandaag", "3 dagen geleden". */
export function fmtDagenTot(n: number | null): string {
  if (n === null) return ""
  if (n === 0) return "vandaag"
  if (n === 1) return "morgen"
  if (n === -1) return "gisteren"
  return n > 0 ? `over ${n} dagen` : `${-n} dagen geleden`
}

const TEXT_LIMIT: Record<"project" | "zekerheid" | "ltv" | "opmerking", number> = {
  project: LENING_LIMITS.project,
  zekerheid: LENING_LIMITS.short,
  ltv: LENING_LIMITS.short,
  opmerking: LENING_LIMITS.opmerking,
}
const TEXT_FIELDS = Object.keys(TEXT_LIMIT) as (keyof typeof TEXT_LIMIT)[]
const BOOL_FIELDS = ["gefund", "quote", "termsheet", "betaald"] as const

/**
 * An amount as people write it: "450000", "€ 450.000,-", "300k", "1,1 mln",
 * "2.1 mio". Returns whole euros, or null when it is not an amount.
 */
export function parseBedrag(input: unknown): number | null {
  if (typeof input === "number") return Number.isFinite(input) && input >= 0 ? Math.round(input) : null
  if (typeof input !== "string") return null
  let s = input.toLowerCase().replace(/€|eur(o)?|\s/g, "").replace(/,-+$/, "").replace(/\.-+$/, "")
  if (!s) return null
  let factor = 1
  const unit = s.match(/(k|mln|mio|miljoen|m)\.?$/)
  if (unit) {
    factor = unit[1] === "k" ? 1_000 : 1_000_000
    s = s.slice(0, unit.index)
  }
  if (!/^[\d.,]+$/.test(s)) return null
  let n: number
  if (factor > 1) {
    // "1,1 mln" and "2.1 mln": one separator is the decimal sign.
    n = parseFloat(s.replace(",", "."))
  } else if (/^\d{1,3}([.,]\d{3})+$/.test(s)) {
    // "450.000" and "1,100,000": separators between thousands.
    n = parseFloat(s.replace(/[.,]/g, ""))
  } else if (/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(s)) {
    n = parseFloat(s.replace(/\./g, "").replace(",", "."))
  } else if (/^\d+([.,]\d{1,2})?$/.test(s)) {
    n = parseFloat(s.replace(",", "."))
  } else {
    return null
  }
  if (!Number.isFinite(n)) return null
  const euros = Math.round(n * factor)
  return euros >= 0 ? euros : null
}

/** A percentage as people write it: "7,5", "7.75%", 8. null when empty or not a number. */
export function parsePct(input: unknown): number | null {
  if (typeof input === "number") return Number.isFinite(input) ? input : null
  if (typeof input !== "string") return null
  const s = input.replace(/%|\s/g, "").replace(",", ".")
  if (!/^\d+(\.\d+)?$/.test(s)) return null
  return parseFloat(s)
}

/** Months from "24", "24 maanden", "36 mnd", "2 jaar". null when empty or unclear. */
export function parseDuur(input: unknown): number | null {
  if (typeof input === "number") return Number.isFinite(input) && input > 0 ? Math.round(input) : null
  if (typeof input !== "string") return null
  const m = input.toLowerCase().match(/(\d+(?:[.,]\d+)?)\s*(jaar|jr|j\b|maanden|maand|mnd|m\b)?/)
  if (!m) return null
  const n = parseFloat(m[1].replace(",", "."))
  if (!Number.isFinite(n) || n <= 0) return null
  const years = m[2] === "jaar" || m[2] === "jr" || m[2] === "j"
  return Math.round(years ? n * 12 : n)
}

export type LeningPatch = Partial<LeningFields>

/**
 * Checks what the form sent. Only fields that are present are returned, so the
 * same function serves a new row (`requireProject`) and a change of one field.
 * Returns the Dutch message for the screen when something is not right.
 */
export function sanitizeLening(raw: unknown, opts: { requireProject: boolean }): { ok: true; fields: LeningPatch } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "Ongeldige invoer." }
  const r = raw as Record<string, unknown>
  const fields: LeningPatch = {}

  for (const key of TEXT_FIELDS) {
    if (r[key] === undefined) continue
    if (typeof r[key] !== "string") return { ok: false, error: "Ongeldige invoer." }
    const value = (r[key] as string).trim()
    if (value.length > TEXT_LIMIT[key]) return { ok: false, error: `De tekst bij ${LENING_LABELS[key].toLowerCase()} is te lang.` }
    fields[key] = value
  }
  if (opts.requireProject && !fields.project) return { ok: false, error: "Vul een naam in bij project." }
  if (fields.project !== undefined && !fields.project) return { ok: false, error: "Vul een naam in bij project." }

  for (const key of BOOL_FIELDS) {
    if (r[key] === undefined) continue
    if (typeof r[key] !== "boolean") return { ok: false, error: "Ongeldige invoer." }
    fields[key] = r[key] as boolean
  }

  if (r.hoofdsom !== undefined) {
    const n = r.hoofdsom === "" || r.hoofdsom === null ? 0 : parseBedrag(r.hoofdsom)
    if (n === null || n > LENING_LIMITS.hoofdsom) return { ok: false, error: "De hoofdsom is geen geldig bedrag." }
    fields.hoofdsom = n
  }

  if (r.brutoRente !== undefined) {
    if (r.brutoRente === null || r.brutoRente === "") fields.brutoRente = null
    else {
      const n = parsePct(r.brutoRente)
      if (n === null || n < 0 || n > LENING_LIMITS.rente) return { ok: false, error: "De bruto rente is geen geldig percentage." }
      fields.brutoRente = round3(n)
    }
  }

  if (r.passeerDatum !== undefined) {
    if (r.passeerDatum === null || r.passeerDatum === "") fields.passeerDatum = ""
    else if (isIsoDatum(r.passeerDatum)) fields.passeerDatum = r.passeerDatum
    else return { ok: false, error: "De passeerdatum is geen geldige datum." }
  }

  if (r.duurMaanden !== undefined) {
    if (r.duurMaanden === null || r.duurMaanden === "") fields.duurMaanden = null
    else {
      const n = parseDuur(r.duurMaanden)
      if (n === null || n > LENING_LIMITS.duur) return { ok: false, error: "De duur is geen geldig aantal maanden." }
      fields.duurMaanden = n
    }
  }

  if (r.behandelingskosten !== undefined) {
    if (r.behandelingskosten === null || r.behandelingskosten === "") fields.behandelingskosten = null
    else {
      const n = parseBedrag(r.behandelingskosten)
      if (n === null || n > LENING_LIMITS.behandelingskosten) return { ok: false, error: "De behandelingskosten zijn geen geldig bedrag." }
      fields.behandelingskosten = n
    }
  }

  return { ok: true, fields }
}

export const LENING_LABELS: Record<keyof LeningFields, string> = {
  project: "Project",
  hoofdsom: "Hoofdsom",
  gefund: "Gefund",
  quote: "Quote",
  termsheet: "Termsheet",
  betaald: "Betaald",
  brutoRente: "Bruto rente",
  duurMaanden: "Duur",
  zekerheid: "Zekerheid",
  ltv: "LTV",
  passeerDatum: "Passeerdatum",
  opmerking: "Opmerking",
  behandelingskosten: "Behandelingskosten",
}

/**
 * What is stored of a row, read back defensively (a field may be missing).
 *
 * Rows from the first version (2026-11-26, the 13 of the board) are read as
 * they are, nothing is rewritten:
 *   - they hold `nettoRente` and no bruto: the bruto is the netto plus the
 *     beheervergoeding, so the netto on screen is the one of the board;
 *   - they hold the passeerdatum as text (`passeerdatum`): the date is the
 *     estimate of schatPasseerdatum, and the text comes along as `passeerTekst`.
 * The first time such a row is saved from the form, the route stores the bruto
 * and the date and drops the old fields.
 */
export function leningFromStored(id: string, d: Record<string, unknown>, toIso: (v: unknown) => string | null): Lening {
  const text = (v: unknown) => (typeof v === "string" ? v : "")
  const pct = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null)
  const createdAt = toIso(d.createdAt)

  const oldNetto = pct(d.nettoRente)
  const brutoRente = pct(d.brutoRente) ?? (oldNetto === null ? null : round3(oldNetto + BEHEERVERGOEDING_PCT_PER_MAAND * 12))

  const hasDate = typeof d.passeerDatum === "string"
  const oldText = hasDate ? "" : text(d.passeerdatum).trim()
  const passeerDatum = hasDate ? (isIsoDatum(d.passeerDatum) ? (d.passeerDatum as string) : "") : schatPasseerdatum(oldText, createdAt)

  return {
    id,
    project: text(d.project),
    hoofdsom: typeof d.hoofdsom === "number" && Number.isFinite(d.hoofdsom) ? d.hoofdsom : 0,
    gefund: d.gefund === true,
    quote: d.quote === true,
    termsheet: d.termsheet === true,
    betaald: d.betaald === true,
    brutoRente,
    duurMaanden: typeof d.duurMaanden === "number" && Number.isFinite(d.duurMaanden) ? d.duurMaanden : null,
    behandelingskosten: typeof d.behandelingskosten === "number" && Number.isFinite(d.behandelingskosten) && d.behandelingskosten >= 0 ? d.behandelingskosten : null,
    zekerheid: text(d.zekerheid),
    ltv: text(d.ltv),
    passeerDatum,
    passeerTekst: oldText,
    opmerking: text(d.opmerking),
    status: d.status === "archief" ? "archief" : "actief",
    aanvraagId: text(d.aanvraagId),
    aanvraagStatus: text(d.aanvraagStatus),
    kantoor: text(d.kantoor),
    indiener: text(d.indiener),
    archiefReden: text(d.archiefReden),
    lijst: d.status === "archief" ? lijstVan(d) : "",
    afgevallenReden: d.status === "archief" && lijstVan(d) === "afgevallen" ? text(d.afgevallenReden) : "",
    createdAt,
    updatedAt: toIso(d.updatedAt),
    archivedAt: toIso(d.archivedAt),
  }
}

/** The nearest passeerdatum first; rows without a date last, oldest first. */
export function sortLeningen<T extends Pick<Lening, "passeerDatum" | "createdAt" | "id">>(rows: T[]): T[] {
  return [...rows].sort((a, b) =>
    (a.passeerDatum ? 0 : 1) - (b.passeerDatum ? 0 : 1)
    || a.passeerDatum.localeCompare(b.passeerDatum)
    || String(a.createdAt || "").localeCompare(String(b.createdAt || ""))
    || a.id.localeCompare(b.id))
}

// Olivier, 2026-12-07: "De behandelingskosten zijn 1% van de hoofdsom met een
// minimum van € 3.000,-. Voer dit door". The same rule the quote-mail starts
// from (lib/generators/quote-generator.ts).
export const BEHANDELINGSKOSTEN_PCT = 1
export const BEHANDELINGSKOSTEN_MINIMUM = 3000

/** The behandelingskosten the rule gives for a hoofdsom, null without a hoofdsom. */
export function behandelingskostenVolgensRegel(hoofdsom: number): number | null {
  return hoofdsom > 0 ? Math.max(Math.round((hoofdsom * BEHANDELINGSKOSTEN_PCT) / 100), BEHANDELINGSKOSTEN_MINIMUM) : null
}

/**
 * The behandelingskosten of a loan: the amount on the row when there is one
 * (from the quote-mail, the termsheet or typed), otherwise what the rule gives
 * for its hoofdsom. `berekend` says it is the rule, `minimum` that the rule
 * landed on the minimum. The rule is worked out when it is shown and not
 * stored, so it follows the hoofdsom.
 */
export function behandelingskostenVan(l: { hoofdsom?: number; behandelingskosten?: number | null }): { bedrag: number | null; berekend: boolean; minimum: boolean } {
  if (typeof l.behandelingskosten === "number") return { bedrag: l.behandelingskosten, berekend: false, minimum: false }
  const bedrag = behandelingskostenVolgensRegel(l.hoofdsom || 0)
  return { bedrag, berekend: bedrag !== null, minimum: bedrag === BEHANDELINGSKOSTEN_MINIMUM && (l.hoofdsom || 0) * BEHANDELINGSKOSTEN_PCT / 100 < BEHANDELINGSKOSTEN_MINIMUM }
}

export interface LeningTotals {
  aantal: number
  hoofdsom: number
  gefund: number
  gefundAantal: number
  // No tile shows these two any more since 2026-12-07; kept for whoever asks.
  nogTeFunden: number
  nogTeFundenAantal: number
  // The behandelingskosten of the funded loans together (behandelingskostenVan),
  // and how many of the funded loans have an amount: all but those without a
  // hoofdsom and without an amount of their own.
  behandelingskosten: number
  behandelingskostenAantal: number
}

/**
 * The amounts on top of the dashboard. `rows` are the loans on the overview,
 * `gefundeLijst` the loans in the list Gefund.
 *
 * "Gefund" counts both: the loans in the list Gefund and the loans that still
 * stand on the overview with the tick Gefund (Olivier, 2026-12-07: "het blok
 * 'gefund' in het dashboard is niet gekoppeld aan de aanvragen die gefund
 * zijn"). Before, it only counted the tick, so a loan lost its place in the
 * amount the moment it was put in the list Gefund.
 */
export function leningTotals(
  rows: (Pick<Lening, "hoofdsom" | "gefund" | "termsheet"> & { behandelingskosten?: number | null })[],
  gefundeLijst: (Pick<Lening, "hoofdsom"> & { behandelingskosten?: number | null })[] = [],
): LeningTotals {
  const hoofdsom = rows.reduce((sum, r) => sum + (r.hoofdsom || 0), 0)
  const aangevinkt = rows.filter((r) => r.gefund)
  const gefundeLeningen = [...aangevinkt, ...gefundeLijst]
  const gefund = gefundeLeningen.reduce((sum, r) => sum + (r.hoofdsom || 0), 0)
  const kosten = gefundeLeningen.map((r) => behandelingskostenVan(r).bedrag).filter((b): b is number => b !== null)
  // Still to fund: the loans with a termsheet whose money is not committed yet
  // (Olivier, 2026-12-07: "het tegeltje nog te funden moet alleen het bedrag
  // staan van de openstaande termsheets"). Before, it was every loan that was
  // not funded, the quotes and the new aanvragen included.
  const open = rows.filter((r) => r.termsheet && !r.gefund)
  return {
    aantal: rows.length, hoofdsom, gefund, gefundAantal: gefundeLeningen.length,
    nogTeFunden: open.reduce((sum, r) => sum + (r.hoofdsom || 0), 0), nogTeFundenAantal: open.length,
    behandelingskosten: kosten.reduce((sum, b) => sum + b, 0), behandelingskostenAantal: kosten.length,
  }
}

/** Under the tile Behandelingskosten: of how many funded loans the amount is known. */
// "ingevuld bij x van y" only shows for a funded loan that has no hoofdsom and no amount of its own.
export function behandelingskostenTekst(t: Pick<LeningTotals, "gefundAantal" | "behandelingskostenAantal">): string {
  const leningen = (n: number) => `${n} gefunde ${n === 1 ? "lening" : "leningen"}`
  return t.behandelingskostenAantal === t.gefundAantal ? leningen(t.gefundAantal) : `bekend bij ${t.behandelingskostenAantal} van ${leningen(t.gefundAantal)}`
}

/**
 * Per phase: how many loans and for how much. These are the three amounts on
 * top of the dashboard (Olivier, 2026-11-27): aanvragen ingediend is the phase
 * "recent ontvangen", uitstaande quotes the phase "quote verstuurd", termsheet
 * uitgebracht the phase "termsheet afgegeven". Together they are the total.
 */
export function faseTotals(rows: Pick<Lening, "hoofdsom" | "termsheet" | "quote">[]): Record<LeningFase, { aantal: number; hoofdsom: number }> {
  const out: Record<LeningFase, { aantal: number; hoofdsom: number }> = {
    termsheet: { aantal: 0, hoofdsom: 0 },
    quote: { aantal: 0, hoofdsom: 0 },
    ontvangen: { aantal: 0, hoofdsom: 0 },
  }
  for (const r of rows) {
    const f = out[leningFase(r)]
    f.aantal += 1
    f.hoofdsom += r.hoofdsom || 0
  }
  return out
}

/* ---------- what a row takes from a quote-mail and from a termsheet ---------- */

const tekst = (v: unknown) => (typeof v === "string" ? v.trim() : "")
const positief = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null)
const objectenVan = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]).filter((o) => o && typeof o === "object") : [])

/** "1e", "1e en 2e": the ranks of the objects, each once. */
function rangen(objects: Record<string, unknown>[]): string {
  return [...new Set(objects.map((o) => tekst(o.hypotheekRank)).filter(Boolean))].join(" en ").slice(0, LENING_LIMITS.short)
}

/**
 * The LTV as the quote-mail and the pitch state it: our loan plus what stands
 * before it on the objects, over the value (lib/generators/ltv.ts). "" when
 * the loan or the value is not known.
 */
function ltvTekst(hoofdsom: number, waarde: number, objects: Record<string, unknown>[]): string {
  const pct = computeLtv(hoofdsom, waarde, objects as LtvObject[]).pct
  return pct === null ? "" : `${Math.round(pct)}%`
}

/** The summed value of the objects in a saved quote-mail, 0 when there is none. */
export function waardeUitQuote(quoteData: unknown): number {
  if (!quoteData || typeof quoteData !== "object") return 0
  return objectenVan((quoteData as Record<string, unknown>).objects).reduce((sum, o) => sum + (positief(o.waarde) ?? 0), 0)
}

/**
 * What a row takes from a quote-mail (`quote.data` on the aanvraag). Only what
 * the quote really says is returned, so an empty field in the quote never
 * empties the row. `hoofdsomAnders` is the amount to work the LTV out with
 * when the quote names none.
 */
export function leningVeldenUitQuote(quoteData: unknown, hoofdsomAnders = 0): LeningPatch {
  if (!quoteData || typeof quoteData !== "object") return {}
  const q = quoteData as Record<string, unknown>
  const out: LeningPatch = {}

  const hoofdsom = positief(q.loanAmount)
  if (hoofdsom !== null) out.hoofdsom = Math.min(Math.round(hoofdsom), LENING_LIMITS.hoofdsom)
  const duur = positief(q.looptijdMaanden)
  if (duur !== null && duur <= LENING_LIMITS.duur) out.duurMaanden = Math.round(duur)
  const rente = positief(q.rentePct)
  if (rente !== null && rente <= LENING_LIMITS.rente) out.brutoRente = round3(rente)
  const kosten = positief(q.behandelingskosten)
  if (kosten !== null && kosten <= LENING_LIMITS.behandelingskosten) out.behandelingskosten = Math.round(kosten)

  const objects = objectenVan(q.objects)
  const zekerheid = rangen(objects)
  if (zekerheid) out.zekerheid = zekerheid
  const ltv = ltvTekst(out.hoofdsom ?? hoofdsomAnders, waardeUitQuote(q), objects)
  if (ltv) out.ltv = ltv
  return out
}

/**
 * What a row takes from a saved termsheet (the data of the form). A termsheet
 * names no value of the objects, so the LTV is worked out with `waarde`, the
 * value in the quote-mail of the same aanvraag, and left alone without one.
 */
export function leningVeldenUitTermsheet(termsheetData: unknown, waarde = 0): LeningPatch {
  if (!termsheetData || typeof termsheetData !== "object") return {}
  const t = termsheetData as Record<string, unknown>
  const out: LeningPatch = {}

  const delen = Array.isArray(t.leningdelen) ? t.leningdelen : []
  const hoofdsom = delen.length ? leningdelenTotal(delen as never) : loanPartsBaseTotal(Array.isArray(t.loanParts) ? (t.loanParts as never) : [])
  if (Number.isFinite(hoofdsom) && hoofdsom > 0) out.hoofdsom = Math.min(Math.round(hoofdsom), LENING_LIMITS.hoofdsom)
  const duur = parseDuur(tekst(t.looptijd))
  if (duur !== null && duur <= LENING_LIMITS.duur) out.duurMaanden = duur
  const rente = positief(t.rentePct)
  if (rente !== null && rente <= LENING_LIMITS.rente) out.brutoRente = round3(rente)
  // The termsheet calls the behandelingskosten "afsluitkosten" (entreekosten.afsluit).
  const entree = t.entreekosten && typeof t.entreekosten === "object" ? (t.entreekosten as Record<string, unknown>) : {}
  const kosten = positief(entree.afsluit)
  if (kosten !== null && kosten <= LENING_LIMITS.behandelingskosten) out.behandelingskosten = Math.round(kosten)

  const objects = objectenVan(t.objects)
  const zekerheid = rangen(objects)
  if (zekerheid) out.zekerheid = zekerheid
  const ltv = out.hoofdsom ? ltvTekst(out.hoofdsom, waarde, objects) : ""
  if (ltv) out.ltv = ltv
  return out
}

// What is kept on the aanvraag of its last saved termsheet (`termsheet`), so
// the card in Beheer and a new row know the terms without opening the document.
export interface TermsheetStand {
  docId: string
  naam: string
  savedAt: string
  savedBy: string
  velden: LeningPatch
}

/** The fields of a stored TermsheetStand, read back defensively. */
function veldenUitStand(v: unknown): LeningPatch {
  if (!v || typeof v !== "object") return {}
  const r = v as Record<string, unknown>
  const out: LeningPatch = {}
  if (positief(r.hoofdsom) !== null) out.hoofdsom = Math.round(r.hoofdsom as number)
  if (positief(r.duurMaanden) !== null) out.duurMaanden = Math.round(r.duurMaanden as number)
  if (positief(r.brutoRente) !== null) out.brutoRente = r.brutoRente as number
  if (tekst(r.zekerheid)) out.zekerheid = tekst(r.zekerheid).slice(0, LENING_LIMITS.short)
  if (tekst(r.ltv)) out.ltv = tekst(r.ltv).slice(0, LENING_LIMITS.short)
  if (positief(r.behandelingskosten) !== null) out.behandelingskosten = Math.round(r.behandelingskosten as number)
  return out
}

// The part of an aanvraag a row is filled from. `quote` is the saved quote-mail
// (lib/generators/quote-generator.ts) and `termsheet` what is kept of the last
// saved termsheet, when there is one.
export interface AanvraagForLening {
  naam?: unknown
  bedrijfsnaam?: unknown
  leningBedrag?: unknown
  looptijd?: unknown
  quote?: { savedAt?: unknown; data?: unknown } | null
  termsheet?: { savedAt?: unknown; velden?: unknown } | null
}

/**
 * The terms of an aanvraag as they stand now: what the adviser asked for, with
 * the saved quote-mail and the saved termsheet laid over it. Of those two the
 * one that was saved last goes first, because that is the latest word.
 * `bron` says where the amount comes from.
 */
export function actueleCondities(a: AanvraagForLening): { velden: LeningPatch; bron: "aanvraag" | "quote" | "termsheet"; op: string } {
  const quote = a.quote && typeof a.quote === "object" ? a.quote : null
  const termsheet = a.termsheet && typeof a.termsheet === "object" ? a.termsheet : null
  const quoteOp = tekst(quote?.savedAt)
  const termsheetOp = tekst(termsheet?.savedAt)

  const basis: LeningPatch = {}
  const gevraagd = parseBedrag(tekst(a.leningBedrag))
  if (gevraagd !== null && gevraagd > 0) basis.hoofdsom = Math.min(gevraagd, LENING_LIMITS.hoofdsom)
  const duur = parseDuur(tekst(a.looptijd))
  if (duur !== null && duur <= LENING_LIMITS.duur) basis.duurMaanden = duur

  const uitQuote = quote ? leningVeldenUitQuote(quote.data, basis.hoofdsom ?? 0) : {}
  const uitTermsheet = termsheet ? veldenUitStand(termsheet.velden) : {}
  const termsheetLaatst = !!termsheet && termsheetOp >= quoteOp
  const velden = termsheetLaatst ? { ...basis, ...uitQuote, ...uitTermsheet } : { ...basis, ...uitTermsheet, ...uitQuote }

  const heeft = (v: LeningPatch) => Object.keys(v).length > 0
  const bron = termsheetLaatst && heeft(uitTermsheet) ? "termsheet" : heeft(uitQuote) ? "quote" : heeft(uitTermsheet) ? "termsheet" : "aanvraag"
  return { velden, bron, op: bron === "termsheet" ? termsheetOp : bron === "quote" ? quoteOp : "" }
}

/**
 * A row for an aanvraag, as it stands now: the terms of actueleCondities, and
 * the ticks Quote and Termsheet for a quote-mail and a termsheet that are
 * saved. Whatever is not known stays empty and is filled in on the overview.
 */
export function leningFromAanvraag(a: AanvraagForLening): LeningFields {
  const { velden } = actueleCondities(a)
  return {
    ...EMPTY_LENING,
    project: (tekst(a.bedrijfsnaam) || tekst(a.naam)).slice(0, LENING_LIMITS.project),
    ...velden,
    quote: !!a.quote && typeof a.quote === "object" && !!tekst(a.quote.savedAt),
    termsheet: !!a.termsheet && typeof a.termsheet === "object" && !!tekst(a.termsheet.savedAt),
  }
}

/* ---------- how the screen writes things ---------- */

export function fmtBedrag(n: number): string {
  return n > 0 ? `€ ${Math.round(n).toLocaleString("nl-NL")}` : ""
}

/** Short, as on the board: "300k", "1,1 mln". */
export function fmtBedragKort(n: number): string {
  if (!(n > 0)) return "€ 0"
  if (n >= 1_000_000) return `€ ${(n / 1_000_000).toLocaleString("nl-NL", { maximumFractionDigits: 2 })} mln`
  if (n >= 1_000) return `€ ${(n / 1_000).toLocaleString("nl-NL", { maximumFractionDigits: 0 })}k`
  return `€ ${n.toLocaleString("nl-NL")}`
}

/** Two decimals, so the three rates line up in the list: "7,50%". */
export function fmtPct(n: number | null): string {
  return n === null ? "" : `${n.toLocaleString("nl-NL", { minimumFractionDigits: 2, maximumFractionDigits: 3 })}%`
}

export function fmtDuur(n: number | null): string {
  return n === null ? "" : `${n} mnd`
}
