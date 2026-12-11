// A jaarrekening, read by fixed rules and without the model.
//
// Olivier, 2026-12-09: "Als we dan bijvoorbeeld een jaarrekening is is het
// belangrijk om daar het volgende uit te halen: de accountant, boekjaar,
// bedrijfsnaam, omzet, bedrijfsresultaat na belastingen etc etc. [...] Wat ik
// niet weet is of er in jaarrekeningen verschillende namen worden gegeven aan
// dezelfde posten. Dat moet dus uitgezocht worden en als dat zo is moet dit
// worden meegenomen in de regels." This is that second layer, for the first
// kind of document. The plan of all layers is on the wiki page
// Tech/Beoordeling Aanvraag.
//
// WHAT WAS FOUND OUT (2026-12-10, on 43 real jaarrekeningen of 16 dossiers,
// looked at on Olivier's own computer with every name and every digit masked;
// nothing of those documents is in this file or in the tests)
//   Yes, the same item has several names. Omzet is "netto-omzet", "netto
//   omzet" or "omzet"; the result before tax is "resultaat voor belastingen",
//   "resultaat voor belasting" or "resultaat uit gewone bedrijfsuitoefening
//   (voor belastingen)"; the result after tax is "resultaat na belastingen",
//   "netto resultaat", "resultaat boekjaar" or just "resultaat"; the balance
//   total is "totaal activa", "totaal activazijde" or "totaal van activa", or
//   has no name at all and is the last line of amounts. The names are the
//   lists further down (NAMEN). The layout differs as much as the names:
//     - amounts the Dutch way (1.234.567), a minus in front or brackets around;
//     - this year first and last year second, in every document seen;
//     - a note number between the name and the amounts, bare ("4"), in
//       brackets ("(4)" or "[4]") or as "2.1";
//     - totals on a line of their own without a name, under the lines they add up;
//     - in the version filed with the KvK: the name on one line and each
//       amount on a line of its own, and no profit and loss account at all for
//       a small company;
//     - an accountant's report in front with the same items in another table
//       (this year, last year, the difference), which must not be taken for
//       the profit and loss account itself;
//     - in the documents of one accounting package the letters "ti" and "tt"
//       come out of the pdf as one odd sign ("belas?ngen", "ne?o-omzet").
//
// HOW IT READS
//   1. It finds the balance sheet and the profit and loss account by their
//      headings ("Balans per ...", "Winst-en-verliesrekening over ..."), and
//      skips the table of contents and the accountant's report by asking that
//      real lines of figures follow the heading.
//   2. Inside each it looks for the lines by their names. A heading without
//      amounts ("Eigen vermogen", then its parts) gets the total under its
//      parts.
//   3. It checks its own answer with the bookkeeping itself: the total of the
//      activa must equal the total of the passiva; equity, provisions and
//      debts must add up to that total; result before tax and tax must give
//      the result after tax. What does not add up is said (`waarom`), and the
//      screen then asks to read the document itself.
//
//   Think of a colleague who knows where in a jaarrekening the figures stand,
//   copies them onto a form, and then adds them up to see whether he copied
//   them right. When the sum fails he does not guess: he writes on the form
//   what does not fit.
//
// WHAT IT CANNOT DO
//   A scan has no text. A balance sheet printed with activa and passiva side
//   by side comes out of the pdf with its lines mixed and fails the checks.
//   The name of the company and of the accountant's office are found by their
//   shape ("... B.V.", "... Accountants"), which is weaker than a figure that
//   adds up: they are for the reader, not for a decision.
//
// TRIED (2026-12-11, version 1, on the same 43 documents, on Olivier's own
// computer; only counts came back)
//   42 are a jaarrekening and all 42 were read. The 43rd is a report that
//   works out an entrepreneur's income; it is rightly not read, and the rules
//   of lib/stuk-herkennen.ts no longer call it a jaarrekening.
//   The sums: activa equal passiva in 42 of 42; equity, provisions and debts
//   add up to the total in 41 of 41; result before tax and tax give the result
//   after tax in 35 of 35. In one document the equity is no line of its own
//   and is worked out, which the reading says.
//   A check that does not rest on those sums: for 10 pairs of two years of the
//   same company, what the later jaarrekening shows as last year was held
//   against the earlier jaarrekening itself. 84 figures are the same, 4 differ
//   (two pairs; both documents pass their own sums, so the later one changed
//   its comparison figures), 1 was found in only one of the two.
//   Found: balance total, equity and current liabilities in 42, cash in 41,
//   result after tax in 38 (4 are a balance sheet only), result before tax and
//   operating result in 35, omzet in 26 (a holding has none, some show only
//   the gross margin), gross margin in 23, interest in 18, long-term debt in
//   17, provisions in 9. The year in 42 (the same as in the file name wherever
//   that names one), a company name in 42, a KvK number in 34, the kind of
//   statement in 22, the accountant's office in 7.
//   The rules were written on these same documents. So this says they fit
//   what was seen, not how they do on the next jaarrekening. The measurement
//   in Beheer > Instellingen counts that on the live dossiers: per kind, how
//   many were read by rule and how many of those the rule was not sure of.
//
// Plain logic, no network, no database: testable (test/dossier/jaarrekening.test.ts).

/** Raise when the rules change in a way that makes earlier readings stale: every jaarrekening read by rule is read again. */
export const JAARREKENING_VERSIE = 1

export interface JaarCijfers {
  omzet: number | null
  brutomarge: number | null
  bedrijfsresultaat: number | null
  /** As a positive amount, however the document prints it. */
  rentelasten: number | null
  resultaatVoorBelasting: number | null
  resultaatNaBelasting: number | null
  balanstotaal: number | null
  eigenVermogen: number | null
  voorzieningen: number | null
  langlopend: number | null
  kortlopend: number | null
  liquide: number | null
}

export type Verklaring = "" | "Samenstellingsverklaring" | "Beoordelingsverklaring" | "Controleverklaring"

export interface Jaarrekening {
  bedrijfsnaam: string
  kvk: string
  boekjaar: string
  vorigBoekjaar: string
  accountant: string
  verklaring: Verklaring
  /** The figures are those of the group (the first balance sheet in the document is the consolidated one). */
  geconsolideerd: boolean
  nu: JaarCijfers
  vorig: JaarCijfers
  /** Only a balance sheet: the version a small company files with the KvK. */
  alleenBalans: boolean
  /** The sums that were made, and whether they came out. */
  controles: { naam: string; klopt: boolean }[]
  /** false: something does not add up or was not found. `waarom` says what. */
  zeker: boolean
  waarom: string[]
  /** Things to know that are no doubt about the reading. */
  opmerkingen: string[]
  /** How it was read, for the tests and for trying the rules on examples. No name and no amount is in here. */
  spoor: { balans: [number, number] | null; wv: [number, number] | null; nootKolom: boolean; omgekeerd: boolean; duizenden: boolean }
}

/* ---------- signs and numbers ---------- */

// The characters below are written by their number, so no dash other than the
// plain hyphen stands in this file.
const teken = (...codes: number[]) => String.fromCharCode(...codes)
// Every sign a pdf uses for a minus or a dash.
const STREEP = "\\-" + teken(0x2212, 0x2010, 0x2011, 0x2012, 0x2013, 0x2014, 0x2015)
const RE_STREEP = new RegExp(`[${STREEP}]`, "g")
const RE_LEEG = new RegExp(`^[${STREEP}]{1,2}$`)
const RE_LIJN = new RegExp(`^[${STREEP}_=.* ]+$`)
const RE_MIN_VOOR = new RegExp(`^[${STREEP}]`)
const RE_MIN_ACHTER = new RegExp(`[${STREEP}]$`)
const RE_WIT = new RegExp(`[\\t${teken(0xa0)}${teken(0x2007)}${teken(0x202f)}]`, "g")
const RE_ZACHT = new RegExp(teken(0xad), "g")
const RE_ACCENT = new RegExp(`[${teken(0x300)}-${teken(0x36f)}]`, "g")
// The curly apostrophes: "shareholders' equity", "auditor's report".
const RE_APOSTROF = new RegExp(`[${teken(0x2018, 0x2019, 0x02bc, 0x60, 0xb4)}]`, "g")

interface Getal {
  waarde: number
  /** A dash: nothing in this column. */
  leeg: boolean
  /** A whole number from 1 to 99 without a sign: an amount, or the number of a note. */
  klein: boolean
  /** "17,18": two small numbers with a comma. In a statement in whole euros that is two notes, not an amount with cents. */
  dubbel: boolean
  haak: boolean
}

/** A token as an amount, or null when it is none. "1.234", "(1.234)", "-1.234", "1.234-", "1.234,50", "1,234" (English), "-". */
export function alsGetal(tok: string): Getal | null {
  let t = tok.replace(/^€/, "").replace(/[;:]$/, "")
  if (!t) return null
  if (RE_LEEG.test(t)) return { waarde: 0, leeg: true, klein: false, dubbel: false, haak: false }
  const haak = /^\(.+\)$/.test(t)
  if (haak) t = t.slice(1, -1)
  const min = RE_MIN_VOOR.test(t) || RE_MIN_ACHTER.test(t)
  t = t.replace(RE_MIN_VOOR, "").replace(RE_MIN_ACHTER, "").replace(/^€/, "")
  let n: number
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(t)) n = Number(t.replace(/\./g, "").replace(",", "."))
  // Thousands with a comma: an annual report written the English way.
  else if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(t)) n = Number(t.replace(/,/g, ""))
  else if (/^\d+(,\d{1,2})?$/.test(t)) n = Number(t.replace(",", "."))
  else return null
  if (!Number.isFinite(n)) return null
  return { waarde: haak || min ? -n : n, leeg: false, klein: !min && /^[1-9]\d?$/.test(t), dubbel: !min && /^[1-9]\d?,\d{1,2}$/.test(t), haak }
}

// "[4]" and "2.1": the number of a note, never an amount.
const RE_NOOT = /^(\[\d{1,2}\]|\d{1,2}(\.\d{1,2}){1,2})$/
const RE_JAAR = /^(19|20)\d\d$/
const RE_PROCENT = new RegExp(`^(?:\\(?[${STREEP}]?\\d{1,3}(?:\\.\\d{3})*(?:,\\d+)?\\)?)?%$`)

/** A line as its name and the amounts behind it. */
function splits(regel: string): { naam: string; g: Getal[] } {
  const toks = regel.split(" ")
  const g: Getal[] = []
  let i = toks.length - 1
  for (; i >= 0; i--) {
    const tok = toks[i]
    if (tok === "€" || /^eur$/i.test(tok)) continue
    // "37,5%": a column of percentages next to the amounts. And "%" alone.
    if (RE_PROCENT.test(tok)) continue
    if (RE_NOOT.test(tok)) continue
    // A year is the head of a column or part of the name, not an amount.
    if (RE_JAAR.test(tok)) break
    const x = alsGetal(tok)
    if (!x) break
    g.unshift(x)
  }
  return { naam: toks.slice(0, i + 1).join(" "), g }
}

/* ---------- names ---------- */

/** Lower case, no accents, every dash a plain hyphen, one space between words. */
function plat(s: string): string {
  return s.replace(RE_WIT, " ").replace(RE_ZACHT, "").replace(RE_APOSTROF, "'").normalize("NFKD").replace(RE_ACCENT, "").toLowerCase().replace(RE_STREEP, "-").replace(/\s+/g, " ").trim()
}

/** The name of a line as letters only, and whether it says "totaal". */
function labelVan(naam: string): { label: string; totaal: boolean } {
  let t = naam
    .replace(/\([^()]*[a-z][^()]*\)/g, " ")
    .replace(/\b\d{1,2}-\d{1,2}-\d{2,4}\b/g, " ")
    .replace(/\b(19|20)\d\d\b/g, " ")
    .replace(/^\s*\d{1,2}(\.\d{1,2}){0,2}[.)]?\s+/, " ")
  // A digit inside a word is a letter the pdf lost ("belas0ngen"); it goes, and the pattern allows the gap.
  t = t.replace(/[^a-z]+/g, " ").trim()
  const m = /^(totaal van de|totaal van|totaal|total)\b ?(.*)$/.exec(t)
  if (m) return { label: m[2].replace(/ /g, ""), totaal: true }
  return { label: t.replace(/ /g, ""), totaal: false }
}

// The pairs of letters a font can draw as one sign. In some pdfs that sign
// comes out as nothing or as one other character.
const RE_LIGATUUR = /ffi|ffl|ti|tt|ft|fi|fl|ff|tf/g
function patroon(naam: string): RegExp {
  const s = naam.toLowerCase().replace(/[^a-z]/g, "")
  return new RegExp(`^${s.replace(RE_LIGATUUR, (m) => `(?:${m}|[a-z]?)`)}$`)
}
const patronen = (...namen: string[]) => namen.map(patroon)
const past = (label: string, lijst: RegExp[]) => label.length > 0 && lijst.some((p) => p.test(label))

// Equity under the names that leave no doubt.
const EIGEN_VERMOGEN = patronen("eigen vermogen", "groepsvermogen", "ondernemingsvermogen", "eigen vermogen en reserves", "shareholders equity", "equity", "group equity", "capital and reserves")
// A firm of partners, a foundation, an association: "firmavermogen", "stichtingsvermogen" and the like. One word
// that ends in "vermogen" on the passiva side is the equity, unless it is one of the words for something else.
const RE_SOORT_VERMOGEN = /^(?!vreemd|garantie|aansprakelijk|werkzaam|netto|totaal)[a-z]{3,25}vermogen$/

// The names one item goes by. Strongest first: the first name that is found wins.
const NAMEN = {
  eigenVermogen: [...EIGEN_VERMOGEN, RE_SOORT_VERMOGEN, ...patronen("vennootschappelijk vermogen", "kapitaal vennoten", "kapitaal firmanten", "vermogen", "kapitaal")],
  voorzieningen: patronen("voorzieningen", "provisions"),
  langlopend: patronen("langlopende schulden", "langlopende verplichtingen", "schulden op lange termijn", "schulden met een looptijd van meer dan een jaar", "schulden met een looptijd langer dan een jaar", "long-term liabilities", "non-current liabilities", "long-term debts"),
  kortlopend: patronen("kortlopende schulden", "kortlopende schulden en overlopende passiva", "kortlopende verplichtingen", "schulden op korte termijn", "schulden met een looptijd van ten hoogste een jaar", "schulden met een looptijd korter dan een jaar", "current liabilities", "short-term liabilities"),
  // The micro form of the KvK names only "schulden" as a whole.
  schulden: patronen("schulden", "liabilities"),
  liquide: patronen("liquide middelen", "geldmiddelen", "cash and cash equivalents", "cash equivalents", "cash at bank and in hand", "cash at banks and in hand", "cash and bank balances", "cash"),
  // Other parts of the passiva, only for the sum.
  overigPassiva: patronen("aandeel derden", "aandeel van derden", "aandeel derden in het groepsvermogen", "aandeel van derden in het groepsvermogen", "minderheidsbelang", "belang derden", "achtergestelde leningen", "achtergestelde schulden", "egalisatierekening", "non-controlling interest", "minority interest", "minority interests"),
  totaalActiva: patronen("activa", "activazijde", "actief", "assets"),
  totaalPassiva: patronen("passiva", "passivazijde", "passief", "eigen vermogen en verplichtingen", "eigen vermogen en schulden", "equity and liabilities", "liabilities and equity", "shareholders equity and liabilities", "group equity and liabilities"),
  balanstotaal: patronen("balanstotaal", "som der activa", "som der passiva"),
  omzet: patronen("netto-omzet", "omzet", "net turnover", "turnover", "net revenue", "revenue", "revenues", "net sales"),
  omzetZwak: patronen("som der bedrijfsopbrengsten", "bedrijfsopbrengsten", "opbrengsten", "huuropbrengsten", "huurinkomsten", "huuropbrengst", "baten"),
  brutomarge: patronen("brutomarge", "bruto bedrijfsresultaat", "brutowinst", "bruto omzetresultaat", "brutoresultaat", "gross margin", "gross profit", "gross operating result", "gross result"),
  bedrijfsresultaat: patronen("bedrijfsresultaat", "exploitatieresultaat", "operating result", "operating profit", "result from operations"),
  rentelasten: patronen("rentelasten en soortgelijke kosten", "rentelasten", "rentelasten en soortgelijke lasten", "kosten van schulden andere rentelasten en soortgelijke kosten", "andere rentelasten en soortgelijke kosten", "financieringslasten", "rentekosten", "interest expenses and similar charges", "interest and similar expenses", "interest expenses", "interest expense", "financial expenses"),
  voorBelasting: patronen(
    "resultaat voor belastingen", "resultaat voor belasting", "resultaat uit gewone bedrijfsuitoefening voor belastingen", "resultaat uit gewone bedrijfsuitoefening voor belasting", "resultaat uit gewone bedrijfsuitoefening",
    "resultaat gewone bedrijfsuitoefening voor belastingen", "resultaat uit gewone bedrijfsvoering voor belastingen", "winst voor belastingen", "winst voor belasting", "resultaat voor vennootschapsbelasting",
    "result before taxation", "result before tax", "result before taxes", "profit before taxation", "profit before tax", "result from ordinary activities before taxation", "result on ordinary activities before taxation", "profit loss before taxation",
  ),
  belasting: patronen(
    "belastingen", "vennootschapsbelasting", "belastingen over de winst of het verlies", "belastingen resultaat uit gewone bedrijfsuitoefening", "belastingen over het resultaat", "belasting over het resultaat", "belastingen resultaat",
    "belasting resultaat uit gewone bedrijfsuitoefening", "belastingen over resultaat uit gewone bedrijfsuitoefening", "belastingen uit gewone bedrijfsuitoefening", "belastingen over het resultaat uit gewone bedrijfsuitoefening",
    "corporate income tax", "taxation", "income tax", "income tax expense", "taxation on result", "taxation on result from ordinary activities", "tax on result", "taxes",
  ),
  deelnemingen: patronen(
    "resultaat deelnemingen", "resultaat uit deelnemingen", "aandeel in resultaat van ondernemingen waarin wordt deelgenomen", "aandeel in het resultaat van deelnemingen", "aandeel in resultaat deelnemingen", "aandeel in resultaat van deelnemingen",
    "aandeel in winst verlies van ondernemingen waarin wordt deelgenomen", "aandeel in het resultaat van ondernemingen waarin wordt deelgenomen", "share in result of participations", "result from participations", "share of result of participating interests", "share in result of participating interests",
  ),
  naBelasting: patronen(
    "resultaat na belastingen", "resultaat na belasting", "netto resultaat", "netto resultaat na belastingen", "netto resultaat na belasting", "resultaat boekjaar", "winst na belastingen", "winst na belasting", "nettowinst",
    "result after taxation", "result after tax", "result after taxes", "net result", "net result after taxation", "net result after tax", "net profit", "net profit after tax", "profit after taxation", "profit after tax", "result for the year", "net income",
  ),
  naBelastingZwak: patronen("resultaat", "saldo winstberekening", "saldo fiscale winstberekening", "winst", "verlies", "saldo", "exploitatiesaldo", "resultaat uit onderneming", "result"),
}
// Where a part of the balance sheet starts: a group that is being added up ends here.
// The share of third parties is not in here: in a group it is a line of the group equity.
const KOPPEN = [...NAMEN.eigenVermogen, ...NAMEN.voorzieningen, ...NAMEN.langlopend, ...NAMEN.kortlopend, ...patronen("passiva", "activa", "vaste activa", "vlottende activa", "assets", "fixed assets", "current assets")]
// The parts whose amount is read as a group: a heading, its lines, a total.
const GROEPEN = [...NAMEN.eigenVermogen, ...NAMEN.voorzieningen, ...NAMEN.langlopend, ...NAMEN.kortlopend, ...NAMEN.liquide]

/* ---------- lines ---------- */

interface Regel {
  /** As it stands in the document, white space made plain. */
  ruw: string
  /** `plat`: for the patterns. */
  n: string
}

interface Rij {
  /** The place of the line in the document. */
  i: number
  label: string
  /** The label with the label of the line before it in front, when that line had no amounts: a name over two lines. */
  label2: string
  /**
   * The second line of a name that ran over two lines ("Overige schulden en
   * overlopende" / "passiva"): the line before it has no amounts and ends in a
   * word that cannot end a name. Such a line is never a heading or a total.
   */
  vervolg: boolean
  totaal: boolean
  g: Getal[]
}

// The number of a paragraph in front of a heading: "2", "2.1", "B."
const NR = "(?:(?:\\d{1,2}(?:\\.\\d{1,2}){0,2}|[a-h])[.)]? )?"
const WV = "(?:winst[- ]{0,2}en[- ]{0,2}verliesrekening|resultatenrekening|staat van baten en lasten|exploitatierekening|profit and loss account|income statement|statement of income)"
const SOORT = "(?:(geconsolideerde|consolidated|enkelvoudige|vennootschappelijke|company|company-only|separate) )?"
const RE_BALANS = new RegExp(`^${NR}${SOORT}(?:balans|balance sheet)\\b(?!.*\\b(?:toelich(?:ti|.?)ng|grondslagen|specificatie|notes)\\b)`)
const RE_WV = new RegExp(`^${NR}${SOORT}${WV}\\b(?!.*\\b(?:toelich(?:ti|.?)ng|grondslagen|specificatie|notes)\\b)`)
// A line "toelichting" alone can be the head of the notes column, so it ends nothing.
const RE_EIND = new RegExp(`^${NR}(?:kasstroomoverzicht|fiscale positie|financiele positie|kengetallen|meerjarenoverzicht|grondslagen|toelich(?:ti|.?)ng(?:en)? (?:op|bij|behorende|van|tot)|algemene toelich(?:ti|.?)ng|overige gegevens|overige toelich(?:ti|.?)ng|ondertekening|cash flow|statement of cash|consolidated cash|notes to|accounting policies|general notes)\\b`)
// "ti" and "tt" can be one lost sign (see RE_LIGATUUR): "ac?va", "vlo?ende".
const ACTIVA = "ac(?:ti|.?)va"
// A line that names the activa, the first of them, or one of them: "Activa", "Actief", "Balans activa", "Materiele vaste activa".
const RE_ACTIVA = new RegExp(`\\b(?:${ACTIVA}|actief|assets)\\b`)
const RE_PASSIVA = /^(?:balans )?(?:passiva\b|passief\b|(?:[a-z']+ ){0,2}equity and liabilities\b|liabilities and (?:shareholders' |group )?equity\b|liabilities\b)/
// What stands at the top or the bottom of every page.
const RE_PAGINA = new RegExp(`(?:\\bpagina \\d+(?: van \\d+)?$|\\bpage \\d+(?: of \\d+)?$|\\bblad \\d+(?: van \\d+)?$|^- ?\\d+ ?-|samenstellingsverklaring afgegeven|zie (?:samenstellings|beoordelings|controle)verklaring|zonder accountantscontrole|geen accountantscontrole toegepast)`)

const MAX_BALANS = 160
const MAX_WV = 110

// A line that ends in one of these words goes on on the next line.
const RE_OPEN = /(?: |^)(?:en|van|de|het|der|op|aan|in|uit|voor|met|of|tot|bij|ter|overlopende|overige|andere|and|of|the|to)$/

function rijenVan(regels: Regel[], start: number, eind: number): Rij[] {
  const uit: Rij[] = []
  let vorige: Rij | null = null
  let vorigeOpen = false
  for (let i = start; i < eind; i++) {
    const r = regels[i]
    if (RE_LIJN.test(r.n) || RE_PAGINA.test(r.n)) continue
    const s = splits(r.n)
    const { label, totaal } = labelVan(s.naam)
    // A line of nothing but small numbers is the number of a page or of a note, not a total.
    if (!label && !totaal && (s.g.length === 0 || s.g.every((x) => x.klein))) continue
    const naVorige = !!vorige && vorige.g.length === 0 && !!vorige.label && !vorige.totaal && vorige.i >= i - 2
    // The amounts of a name that ran over two lines can stand on a line of their own under it.
    // Not under a heading of the balance sheet: a line of amounts there is a total.
    if (vorige && naVorige && !label && !totaal && s.g.length > 0 && (vorige.vervolg || !past(vorige.label, KOPPEN))) {
      vorige.g = s.g
      continue
    }
    const rij: Rij = { i, label, label2: vorige && naVorige ? vorige.label + label : "", vervolg: naVorige && vorigeOpen && !!label, totaal, g: s.g }
    uit.push(rij)
    vorige = rij
    vorigeOpen = s.g.length === 0 && RE_OPEN.test(s.naam.replace(/[^a-z ]+/g, " ").trim())
  }
  return uit
}

/**
 * Where the balance sheet stands: the first heading "Balans ..." with the
 * activa right under it and lines of figures after that. The line of the table
 * of contents has neither.
 */
function vindBalans(regels: Regel[]): { start: number; eind: number; geconsolideerd: boolean } | null {
  for (let i = 0; i < regels.length; i++) {
    const m = RE_BALANS.exec(regels[i].n)
    if (!m) continue
    let eind = Math.min(regels.length, i + MAX_BALANS)
    for (let k = i + 1; k < eind; k++) {
      if (RE_EIND.test(regels[k].n) || RE_WV.test(regels[k].n)) { eind = k; break }
    }
    let activa = false
    for (let k = i + 1; k < Math.min(eind, i + 14); k++) if (RE_ACTIVA.test(regels[k].n)) activa = true
    if (!activa) continue
    if (rijenVan(regels, i + 1, eind).filter((r) => r.g.some((x) => Math.abs(x.waarde) >= 100)).length < 3) continue
    return { start: i, eind, geconsolideerd: m[1] === "geconsolideerde" || m[1] === "consolidated" }
  }
  return null
}

// The lines a profit and loss account is known by.
const WV_NAMEN = [...NAMEN.omzet, ...NAMEN.omzetZwak, ...NAMEN.brutomarge, ...NAMEN.bedrijfsresultaat, ...NAMEN.rentelasten, ...NAMEN.voorBelasting, ...NAMEN.belasting, ...NAMEN.naBelasting, ...patronen("som der kosten", "som der bedrijfslasten", "financiele baten en lasten", "som der financiele baten en lasten", "total operating expenses", "financial income and expense", "saldo winstberekening", "saldo fiscale winstberekening", "lonen en salarissen", "personeelskosten", "afschrijvingen", "overige bedrijfskosten", "overige kosten")]

/**
 * Where the profit and loss account stands: the first heading that is followed
 * by at least two of its own lines with amounts, in a table of one or two
 * columns. A table of three or more (this year, last year, the difference) is
 * the accountant's report and is passed over; it is used only when there is
 * nothing else.
 */
function vindWv(regels: Regel[]): { start: number; eind: number; zeker: boolean } | null {
  let nood: { start: number; eind: number; zeker: boolean } | null = null
  for (let i = 0; i < regels.length; i++) {
    if (!RE_WV.test(regels[i].n)) continue
    let eind = Math.min(regels.length, i + MAX_WV)
    for (let k = i + 1; k < eind; k++) {
      if (RE_EIND.test(regels[k].n) || RE_BALANS.test(regels[k].n) || (k > i + 6 && RE_WV.test(regels[k].n) && !/vervolg/.test(regels[k].n) && regels[k].n !== regels[i].n)) { eind = k; break }
    }
    const rijen = rijenVan(regels, i + 1, eind)
    const eigen = rijen.filter((r) => r.g.length > 0 && (past(r.label, WV_NAMEN) || past(r.label2, WV_NAMEN)))
    if (eigen.length < 2) continue
    const breed = eigen.filter((r) => r.g.filter((x) => !x.klein).length >= 3).length
    if (breed * 2 > eigen.length) { nood = nood ?? { start: i, eind, zeker: false }; continue }
    return { start: i, eind, zeker: true }
  }
  return nood
}

/* ---------- years ---------- */

const RE_JAREN = /\b(?:19|20)\d\d\b(?![.,]\d)/g
const MAAND = "(?:januari|februari|maart|april|mei|juni|juli|augustus|september|oktober|november|december|january|february|march|may|june|july|august|october)"
const RE_DATUMWOORDEN = new RegExp(`\\b\\d{1,2}-\\d{1,2}-\\d{2,4}\\b|\\b\\d{1,2} ${MAAND}\\b|\\b${MAAND} \\d{1,2}\\b|\\b(?:19|20)\\d\\d\\b|€`, "g")

/**
 * The years of the two columns, in the order they stand. The heads of the
 * columns are a short line with two different years; in some documents that
 * line comes after the figures of the page.
 */
function jarenVan(regels: Regel[], start: number, eind: number): { eerste: string; tweede: string } {
  const jaren = (n: string): string[] => Array.from(n.matchAll(RE_JAREN), (m) => m[0])
  const kort = (n: string) => n.replace(RE_DATUMWOORDEN, " ").replace(/[^a-z]+/g, " ").trim().split(" ").filter(Boolean).length <= 5
  for (let i = start; i < eind; i++) {
    const j = jaren(regels[i].n)
    if (j.length >= 2 && j[0] !== j[j.length - 1] && kort(regels[i].n)) return { eerste: j[0], tweede: j[j.length - 1] }
  }
  // Each year on a line of its own, close together.
  const los: { i: number; jaar: string }[] = []
  for (let i = start; i < Math.min(eind, start + 14); i++) {
    const j = jaren(regels[i].n)
    if (j.length === 1 && kort(regels[i].n)) los.push({ i, jaar: j[0] })
  }
  for (let k = 1; k < los.length; k++) if (los[k].jaar !== los[k - 1].jaar && los[k].i - los[k - 1].i <= 3) return { eerste: los[k - 1].jaar, tweede: los[k].jaar }
  return { eerste: los[0]?.jaar ?? jaren(regels[start].n)[0] ?? "", tweede: "" }
}

/* ---------- reading a part ---------- */

const leeg = (): JaarCijfers => ({ omzet: null, brutomarge: null, bedrijfsresultaat: null, rentelasten: null, resultaatVoorBelasting: null, resultaatNaBelasting: null, balanstotaal: null, eigenVermogen: null, voorzieningen: null, langlopend: null, kortlopend: null, liquide: null })

/** This year and last year. */
type Paar = [number | null, number | null]

class Deel {
  constructor(private rijen: Rij[], private omgekeerd: boolean, private factor: number) {}

  private paar(g: Getal[]): Paar | null {
    if (g.length === 0) return null
    const w = g.map((x) => x.waarde * this.factor)
    if (w.length === 1) return [w[0], null]
    return this.omgekeerd ? [w[1], w[0]] : [w[0], w[1]]
  }

  /** The amounts of a line: on the line itself, or on the lines under it when those hold nothing but amounts. */
  waarde(k: number): Paar | null {
    const r = this.rijen[k]
    if (r.g.length > 0) return this.paar(r.g)
    const g: Getal[] = []
    for (let x = k + 1; x < Math.min(this.rijen.length, k + 5) && g.length < 2; x++) {
      const v = this.rijen[x]
      if (v.label || v.totaal || v.g.length === 0) break
      g.push(...v.g)
    }
    return this.paar(g)
  }

  /** The first line (or the last) with one of these names that has amounts. */
  vind(lijst: RegExp[], opties: { totaal?: boolean; laatste?: boolean; van?: number; tot?: number; opRegel?: boolean } = {}): { k: number; paar: Paar } | null {
    const van = opties.van ?? 0
    const tot = opties.tot ?? this.rijen.length
    // `opRegel`: only a line that has its amounts on the line itself.
    const is = (r: Rij, p: RegExp) => (opties.totaal === undefined || r.totaal === opties.totaal) && (!opties.opRegel || (r.g.length > 0 && !r.vervolg)) && (p.test(r.label) || (!!r.label2 && p.test(r.label2)))
    // The bottom line: the last line that has any of the names.
    if (opties.laatste) {
      for (let k = Math.min(tot, this.rijen.length) - 1; k >= van; k--) {
        if (!lijst.some((p) => is(this.rijen[k], p))) continue
        const paar = this.waarde(k)
        if (paar) return { k, paar }
      }
      return null
    }
    // The names are in order of strength: a stronger name further on beats a weaker one before it.
    for (const p of lijst) {
      for (let k = van; k < Math.min(tot, this.rijen.length); k++) {
        if (!is(this.rijen[k], p)) continue
        const paar = this.waarde(k)
        if (paar) return { k, paar }
      }
    }
    return null
  }

  /**
   * A part of the passiva. With amounts on its own line that is the answer.
   * Without: a heading, and the answer is the total under its lines, or its
   * one line, or the sum of its lines when no total is printed.
   */
  groep(lijst: RegExp[], van: number, tot: number): Paar | null {
    // "Totaal eigen vermogen" says it outright.
    const totaal = this.vind(lijst, { totaal: true, van, tot })
    if (totaal) return totaal.paar
    for (let k = van; k < tot; k++) {
      const kop = this.rijen[k]
      if (kop.totaal || !past(kop.label, lijst)) continue
      if (kop.g.length > 0) return this.paar(kop.g)
      const delen: Paar[] = []
      for (let x = k + 1; x < Math.min(tot, k + 40); x++) {
        const r = this.rijen[x]
        if (!r.label && !r.totaal) {
          if (r.g.length === 0) continue
          const p = this.paar(r.g)
          // Not the sum of the lines above it, and nothing with amounts after it:
          // the total of the balance sheet, not of this group. The group has no total of its own.
          const som = delen.reduce((t, d) => t + (d[0] ?? 0), 0)
          if (delen.length > 0 && p && p[0] !== null && !gelijk(som, p[0]) && !this.rijen.slice(x + 1, tot).some((y) => y.g.length > 0)) break
          return p
        }
        // The next part of the balance sheet. The same name again is a name over two lines, not a new part.
        if (r.totaal || (past(r.label, KOPPEN) && r.label !== kop.label && !r.vervolg)) break
        if (r.g.length > 0) { const p = this.paar(r.g); if (p) delen.push(p) }
      }
      if (delen.length === 1) return delen[0]
      if (delen.length > 1) return [delen.reduce((s, p) => s + (p[0] ?? 0), 0), delen.some((p) => p[1] !== null) ? delen.reduce((s, p) => s + (p[1] ?? 0), 0) : null]
    }
    return null
  }

  /** The last line of nothing but amounts. */
  laatsteTotaal(van: number, tot: number): Paar | null {
    for (let k = Math.min(tot, this.rijen.length) - 1; k >= van; k--) {
      const r = this.rijen[k]
      if (!r.label && r.g.length > 0) return this.paar(r.g)
    }
    return null
  }
}

/* ---------- the notes column ---------- */

/**
 * Takes the numbers of notes off the lines. A note number stands between the
 * name and the amounts. It is told apart from an amount in two ways: the line
 * has one number more than there are columns, or the small numbers in front
 * count up through the document (1, 2, 3 ...) the way notes do.
 */
function zonderNoten(delen: { rijen: Rij[]; kolommen: number }[]): boolean {
  const eerst: number[] = []
  for (const d of delen) for (const r of d.rijen) if (r.label && r.g.length > 0 && r.g[0].klein) eerst.push(Math.abs(r.g[0].waarde))
  let stappen = 0
  for (let i = 1; i < eerst.length; i++) if (eerst[i] - eerst[i - 1] >= 0 && eerst[i] - eerst[i - 1] <= 2) stappen++
  const kolom = eerst.length >= 3 && stappen >= 0.7 * (eerst.length - 1)
  let laatste = 0
  for (const d of delen) {
    for (const r of d.rijen) {
      if (!r.label || r.g.length === 0) continue
      // "17,18" in front of the amounts: two notes.
      if (r.g[0].dubbel && r.g.length === d.kolommen + 1) { r.g = r.g.slice(1); continue }
      if (!r.g[0].klein) continue
      const v = Math.abs(r.g[0].waarde)
      const volgt = kolom && v >= laatste && v <= laatste + 3
      if (r.g.length === 1) {
        // "Eigen vermogen (4)": a heading with its note. A lone "(4)" is never an amount. Neither is a
        // lone small number behind the name of a group, in two columns, with the lines of the group under it.
        const volgende = d.rijen[d.rijen.indexOf(r) + 1]
        const kop = d.kolommen >= 2 && past(r.label, GROEPEN) && !!volgende && !!volgende.label && volgende.g.length > 0 && !past(volgende.label, KOPPEN)
        if (volgt || r.g[0].haak || kop) { r.g = []; if (volgt) laatste = v }
      } else if (r.g.length === d.kolommen + 1 || volgt) {
        r.g = r.g.slice(1)
        if (volgt) laatste = v
      }
    }
  }
  return kolom
}

/**
 * How many columns of amounts a part has. Two when its heads name two years.
 * Otherwise what most lines have that cannot start with a note number: the
 * totals without a name, and the lines whose first number is no small one.
 */
function kolommenVan(rijen: Rij[], jaren: { eerste: string; tweede: string }): number {
  if (jaren.tweede) return 2
  const tel = new Map<number, number>()
  for (const r of rijen) if (r.g.length > 0 && (!r.label || !r.g[0].klein)) tel.set(r.g.length, (tel.get(r.g.length) ?? 0) + 1)
  let beste = 0
  for (const [n, keer] of tel) if (keer > (tel.get(beste) ?? 0)) beste = n
  return beste || 2
}

/* ---------- name, number, accountant ---------- */

// In capitals only: "b.v." in a sentence is "bijvoorbeeld".
const RE_VORM = /^(B\.?V\.?|N\.?V\.?|V\.?O\.?F\.?|C\.?V\.?)[,.;:)]*$/
// The office that made the jaarrekening, the notary, the bank: named in the document, not the company itself.
const RE_NIET_HET_BEDRIJF = /accountan|administratiekantoor|administraties?$|belastingadvis|audit|boekhoud|notaris|advocat|bank$|hypothe|verzeker|lease/i
const AANLOOP = new Set(["jaarrekening", "jaarrapport", "jaarstukken", "jaarverslag", "jaarcijfers", "rapport", "financieel", "verslag", "inzake", "betreft", "betreffende", "aan", "directie", "bestuur", "aandeelhouders", "aandeelhouder", "vergadering", "algemene", "over", "boekjaar", "naam", "rechtspersoon", "vennootschap", "besloten", "onderneming", "publicatiestukken", "annual", "report", "financial", "statements", "accounts", "management", "board"])
const AANLOOP_KLEIN = new Set(["van", "de", "het", "der", "te", "of", "the", "to", "bij", "voor", "en"])

/** The name that stands in front of "B.V." most often, without the words that lead up to it. */
function bedrijfsnaamVan(regels: Regel[]): string {
  // SBR, the form of the KvK: the name is a field.
  for (const r of regels.slice(0, 200)) {
    const m = /^naam van de rechtspersoon:? (.{2,80})$/i.exec(r.ruw)
    if (m) return m[1].trim()
  }
  const groepen = new Map<string, { woorden: string[][]; vorm: string; eerst: number }>()
  regels.forEach((r, i) => {
    const toks = r.ruw.split(" ")
    for (let j = 1; j < toks.length; j++) {
      if (!RE_VORM.test(toks[j])) continue
      let woorden = toks.slice(Math.max(0, j - 7), j)
      // Not across a comma or a colon: what stands before it is another part of the sentence.
      const knip = woorden.map((w) => /[,:;]$/.test(w)).lastIndexOf(true)
      if (knip >= 0) woorden = woorden.slice(knip + 1)
      if (woorden.length === 0 || woorden.some((w) => RE_NIET_HET_BEDRIJF.test(w))) continue
      const sleutel = woorden[woorden.length - 1].toLowerCase()
      const g = groepen.get(sleutel) ?? { woorden: [], vorm: toks[j].replace(/[,;:)]+$/, ""), eerst: i }
      g.woorden.push(woorden)
      groepen.set(sleutel, g)
    }
  })
  let beste: { woorden: string[][]; vorm: string; eerst: number } | null = null
  for (const g of groepen.values()) if (!beste || g.woorden.length > beste.woorden.length || (g.woorden.length === beste.woorden.length && g.eerst < beste.eerst)) beste = g
  if (!beste || beste.woorden.length < 2) return ""
  // What every mention has in common, counted from the end.
  let naam = beste.woorden[0]
  for (const w of beste.woorden.slice(1)) {
    let n = 0
    while (n < naam.length && n < w.length && naam[naam.length - 1 - n].toLowerCase() === w[w.length - 1 - n].toLowerCase()) n++
    naam = naam.slice(naam.length - n)
  }
  while (naam.length > 0) {
    const w = naam[0].replace(/[^\p{L}\p{N}]/gu, "")
    if (!w || /^\d+$/.test(w) || AANLOOP.has(w.toLowerCase()) || (AANLOOP_KLEIN.has(w) && w === w.toLowerCase())) naam = naam.slice(1)
    else break
  }
  if (naam.length === 0) return ""
  return `${naam.join(" ")} ${beste.vorm}`
}

/** The number at the KvK, from a sentence about the company itself and not from the letterhead of the accountant. */
function kvkVan(regels: Regel[]): string {
  const briefhoofd = (n: string) => /\b(btw|iban|bic|becon|tel|telefoon|fax|www|e-mail|email|bank|postbus)\b/.test(n)
  const RE = /(?:koophandel|kvk|k\.v\.k\.?|handelsregister|commerce|register)[^0-9]{0,90}(\d{8})\b/
  const zin = new Map<string, number>()
  const los = new Set<string>()
  for (let i = 0; i < regels.length; i++) {
    const n = regels[i].n
    if (!/kamer van koophandel|\bkvk\b|k\.v\.k|handelsregister|chamber of commerce|trade register/.test(n)) continue
    // A letterhead or footer: the number next to the bank account and the VAT number is the accountant's own.
    if (briefhoofd(n)) continue
    // The number stands on the line, or the sentence runs on to the next line.
    const tekst = RE.test(n) ? n : `${n} ${regels[i + 1]?.n ?? ""}`
    const m = RE.exec(tekst)
    if (!m) continue
    if (/ingeschreven|geregistreerd|registered|registratienummer|onder (?:dossier)?nummer|under number|statutair/.test(tekst.slice(0, m.index + m[0].length))) zin.set(m[1], (zin.get(m[1]) ?? 0) + 1)
    // A bare number among the lines of a letterhead is the accountant's as well.
    else if (![-2, -1, 1, 2].some((d) => briefhoofd(regels[i + d]?.n ?? ""))) los.add(m[1])
  }
  // A sentence about the company ("is ingeschreven bij de Kamer van Koophandel onder nummer ...") is the best sign.
  let beste = ""
  for (const [nr, keer] of zin) if (keer > (zin.get(beste) ?? 0)) beste = nr
  // A bare "KvK 12345678" only when the document names one such number.
  return beste || (los.size === 1 ? [...los][0] : "")
}

const RE_KANTOOR = /\b(accountants?|accountancy|registeraccountants|administratiekantoor|administratie(?:s|consulenten)?|belastingadviseurs|adviseurs|audit|fiscalisten|boekhoudkantoor)\b/i
const GEEN_NAAMWOORD = new Set(["de", "het", "een", "van", "is", "zijn", "wij", "ons", "onze", "uw", "u", "voor", "door", "met", "op", "aan", "in", "bij", "dat", "die", "dit", "deze", "wordt", "worden", "heeft", "hebben", "als", "om", "te", "tot", "uit", "naar", "over", "onder", "of", "niet", "geen", "zoals", "the", "of", "to", "by", "our", "we"])
const GEEN_KANTOOR = /verklaring|verslag|rapport|kosten|controle|opdracht|honorar|onafhankelijk|toelichting|bijlage|inhoud|pagina|werkzaamheden|standaard|beroeps|nba\b|vgba|wet\b|samenstel|beoordel|aan de |van de /i

/** The office that made the jaarrekening: a short line that is a name and holds "Accountants", "Administratiekantoor" and the like. */
function accountantVan(regels: Regel[]): string {
  const tel = new Map<string, { keer: number; tekst: string }>()
  for (const r of regels) {
    if (!RE_KANTOOR.test(r.ruw) || GEEN_KANTOOR.test(r.ruw)) continue
    const woorden = r.ruw.split(" ")
    if (woorden.length > 8 || woorden.length < 2) continue
    if (woorden.some((w) => GEEN_NAAMWOORD.has(w) || /\d{3}/.test(w) || /[@:]/.test(w))) continue
    // A name starts with a capital, and so does at least one other word of it.
    if (!/^\p{Lu}/u.test(woorden[0]) || woorden.filter((w) => /^\p{Lu}/u.test(w)).length < 2) continue
    const tekst = r.ruw.replace(/[,;]+$/, "")
    const sleutel = tekst.toLowerCase()
    const t = tel.get(sleutel) ?? { keer: 0, tekst }
    t.keer++
    tel.set(sleutel, t)
  }
  let beste: { keer: number; tekst: string } | null = null
  for (const t of tel.values()) if (!beste || t.keer > beste.keer) beste = t
  return beste ? beste.tekst.slice(0, 120) : ""
}

function verklaringVan(heel: string): Verklaring {
  // "Mededeling omtrent het ontbreken van een controleverklaring" says there is none.
  const t = heel.replace(/ontbre(?:ken|ekt) (?:van )?(?:een |de )?(?:accountants|controle)verklaring/g, " ").replace(/(?:geen|zonder) (?:accountants|controle)verklaring/g, " ")
  if (/controleverklaring van de onafhankelijke accountant|\bindependent auditor'?s'? report\b/.test(t)) return "Controleverklaring"
  if (/\bbeoordelingsverklaring\b|\breview report\b/.test(t)) return "Beoordelingsverklaring"
  if (/\bsamenstellingsverklaring\b|\bcompilation report\b/.test(t)) return "Samenstellingsverklaring"
  // The word alone, in a document that does not say the company is exempt from an audit.
  if (/\bcontroleverklaring\b/.test(t) && !/vrijgesteld|vrijstelling|geen accountantscontrole|niet gecontroleerd/.test(t)) return "Controleverklaring"
  return ""
}

/* ---------- the reader ---------- */

// The share of others in the result of a group, in a label written as letters only.
const RE_DERDEN = /noncontrollinginterest|minorityinterest|aandeel(?:van)?derden|belang(?:van)?derden|minderheidsbelang|thirdpart/

/** Amounts are whole euros that were added up by someone else: a euro or two of rounding is no difference. */
const gelijk = (a: number, b: number, speling = 2) => Math.abs(a - b) <= speling

/**
 * Reads a jaarrekening. null when the text holds neither a balance sheet nor a
 * profit and loss account the rules can find; the caller then treats the
 * document as not read by rule.
 */
export function leesJaarrekening(tekst: string): Jaarrekening | null {
  const regels: Regel[] = []
  for (const r of tekst.split(/\r?\n/)) {
    const ruw = r.replace(RE_WIT, " ").replace(RE_ZACHT, "").replace(/\s+/g, " ").trim()
    if (ruw) regels.push({ ruw, n: plat(ruw) })
  }
  const heel = regels.map((r) => r.n).join(" ")
  const b = vindBalans(regels)
  const w = vindWv(regels)
  if (!b && !w) return null

  // "(x € 1.000)": the amounts are thousands.
  const duizenden = /\bx ?(?:€|eur|euro)? ?1[. ]?000\b|\bin duizenden euro|\bin thousands of euro|\b€ ?000\b/.test(heel)
  const factor = duizenden ? 1000 : 1
  const speling = duizenden ? 2000 : 2

  const bJaren = b ? jarenVan(regels, b.start, b.eind) : { eerste: "", tweede: "" }
  const wJaren = w ? jarenVan(regels, w.start, w.eind) : { eerste: "", tweede: "" }
  const bRijen = b ? rijenVan(regels, b.start + 1, b.eind) : []
  const wRijen = w ? rijenVan(regels, w.start + 1, w.eind) : []
  const nootKolom = zonderNoten([{ rijen: bRijen, kolommen: kolommenVan(bRijen, bJaren) }, { rijen: wRijen, kolommen: kolommenVan(wRijen, wJaren) }])
  // Last year in the first column: seen in no document, checked all the same.
  const om = (j: { eerste: string; tweede: string }) => !!j.tweede && Number(j.eerste) < Number(j.tweede)
  const jaren = bJaren.eerste ? bJaren : wJaren
  const omgekeerd = om(jaren)
  let boekjaar = omgekeerd ? jaren.tweede : jaren.eerste
  if (!boekjaar) {
    // No year at the statements: the title, or the field of the form of the KvK.
    const m = /einddatum van de periode waarop de jaarrekening betrekking heeft \d{1,2} [a-z]+ ((?:19|20)\d\d)/.exec(heel) ?? /\b(?:jaarrekening|jaarrapport|jaarstukken|jaarverslag|jaarcijfers|financieel verslag|annual report|financial statements|financial report)(?: over)?(?: het)?(?: boekjaar)? ((?:19|20)\d\d)\b/.exec(heel.slice(0, 6000))
    if (m) boekjaar = m[1]
  }
  const vorigBoekjaar = jaren.tweede ? (omgekeerd ? jaren.eerste : jaren.tweede) : ""

  const nu = leeg()
  const vorig = leeg()
  const zet = (sleutel: keyof JaarCijfers, p: Paar | null | undefined, positief = false) => {
    if (!p) return
    nu[sleutel] = p[0] === null ? null : positief ? Math.abs(p[0]) : p[0]
    vorig[sleutel] = p[1] === null ? null : positief ? Math.abs(p[1]) : p[1]
  }
  const controles: Jaarrekening["controles"] = []
  const waarom: string[] = []
  const opmerkingen: string[] = []

  /* the balance sheet */
  if (b) {
    const deel = new Deel(bRijen, om(bJaren), factor)
    // Where the passiva start. The activa stand before it.
    let grens = bRijen.findIndex((r) => r.g.length === 0 && !r.vervolg && RE_PASSIVA.test(regels[r.i].n))
    // No heading "Passiva": they start where the equity starts.
    if (grens < 0) grens = bRijen.findIndex((r) => !r.totaal && past(r.label, EIGEN_VERMOGEN))
    const einde = bRijen.length
    const passivaVan = grens < 0 ? 0 : grens
    // "Totaal activa", or "Activa" with amounts behind it, or the last line of nothing but amounts.
    const activa = (deel.vind(NAMEN.totaalActiva, { totaal: true }) ?? deel.vind(NAMEN.totaalActiva, { totaal: false, opRegel: true }))?.paar ?? (grens > 0 ? deel.laatsteTotaal(0, grens) : null)
    const passiva = (deel.vind(NAMEN.totaalPassiva, { totaal: true }) ?? deel.vind(NAMEN.totaalPassiva, { totaal: false, opRegel: true, van: Math.max(grens, 0) + 1 }))?.paar ?? (grens >= 0 ? deel.laatsteTotaal(grens, einde) : null)
    const genoemd = deel.vind(NAMEN.balanstotaal)?.paar ?? null
    const totaal = activa ?? passiva ?? genoemd
    zet("balanstotaal", totaal)
    if (activa && passiva && activa[0] !== null && passiva[0] !== null) {
      const klopt = gelijk(activa[0], passiva[0], speling) && (activa[1] === null || passiva[1] === null || gelijk(activa[1], passiva[1], speling))
      controles.push({ naam: "activa = passiva", klopt })
      if (!klopt) waarom.push("het totaal van de activa is niet gelijk aan het totaal van de passiva")
    } else if (!totaal) waarom.push("het balanstotaal is niet gevonden")

    const ev = deel.groep(NAMEN.eigenVermogen, passivaVan, einde)
    const vz = deel.groep(NAMEN.voorzieningen, passivaVan, einde)
    const ll = deel.groep(NAMEN.langlopend, passivaVan, einde)
    const kl = deel.groep(NAMEN.kortlopend, passivaVan, einde)
    zet("eigenVermogen", ev)
    zet("voorzieningen", vz)
    zet("langlopend", ll)
    zet("kortlopend", kl)
    zet("liquide", deel.vind(NAMEN.liquide, { tot: grens < 0 ? einde : grens })?.paar ?? deel.groep(NAMEN.liquide, 0, grens < 0 ? einde : grens))
    const rechts = passiva ?? totaal
    if (ev && rechts && ev[0] !== null && rechts[0] !== null) {
      let overig: Paar = [0, 0]
      for (let k = passivaVan; k < einde; k++) {
        const r = bRijen[k]
        if (r.g.length > 0 && !r.totaal && past(r.label, NAMEN.overigPassiva)) { const p = deel.waarde(k); if (p) overig = [(overig[0] ?? 0) + (p[0] ?? 0), (overig[1] ?? 0) + (p[1] ?? 0)] }
      }
      // The micro form names its debts as one amount.
      const schulden = !ll && !kl ? deel.vind(NAMEN.schulden, { totaal: true, van: passivaVan })?.paar : null
      const som = (ev[0] ?? 0) + (vz?.[0] ?? 0) + (ll?.[0] ?? 0) + (kl?.[0] ?? 0) + (schulden?.[0] ?? 0)
      // The share of third parties stands next to the equity, or is a part of the group equity that was already counted.
      const klopt = gelijk(som + (overig[0] ?? 0), rechts[0], speling) || gelijk(som, rechts[0], speling)
      controles.push({ naam: "eigen vermogen + voorzieningen + schulden = balanstotaal", klopt })
      if (!klopt) waarom.push("eigen vermogen, voorzieningen en schulden tellen niet op tot het balanstotaal; er kan een post ontbreken of verkeerd gelezen zijn")
    } else if (!ev && rechts && rechts[0] !== null && (ll || kl)) {
      // No line "eigen vermogen": a small balance sheet names only its parts.
      zet("eigenVermogen", [rechts[0] - (vz?.[0] ?? 0) - (ll?.[0] ?? 0) - (kl?.[0] ?? 0), rechts[1] === null ? null : rechts[1] - (vz?.[1] ?? 0) - (ll?.[1] ?? 0) - (kl?.[1] ?? 0)])
      waarom.push("het eigen vermogen staat niet als eigen post in de balans; het is berekend als balanstotaal min voorzieningen en schulden")
    } else if (!ev) waarom.push("het eigen vermogen is niet gevonden")
  } else waarom.push("de balans is niet gevonden")

  /* the profit and loss account */
  let alleenBalans = false
  if (w) {
    const deel = new Deel(wRijen, om(wJaren.eerste ? wJaren : bJaren), factor)
    if (!w.zeker) waarom.push("de winst-en-verliesrekening is alleen gevonden als overzicht met meer dan twee kolommen; de kolommen kunnen verwisseld zijn")
    zet("omzet", (deel.vind(NAMEN.omzet) ?? deel.vind(NAMEN.omzetZwak))?.paar)
    zet("brutomarge", deel.vind(NAMEN.brutomarge)?.paar)
    zet("bedrijfsresultaat", deel.vind(NAMEN.bedrijfsresultaat)?.paar)
    zet("rentelasten", deel.vind(NAMEN.rentelasten)?.paar, true)
    const voor = deel.vind(NAMEN.voorBelasting)
    const na = deel.vind(NAMEN.naBelasting, { laatste: true }) ?? deel.vind(NAMEN.naBelastingZwak, { laatste: true, van: voor ? voor.k + 1 : 0 })
    zet("resultaatVoorBelasting", voor?.paar)
    zet("resultaatNaBelasting", na?.paar)
    if (!na) waarom.push("het resultaat na belastingen is niet gevonden")
    if (voor && na && voor.paar[0] !== null && na.paar[0] !== null && na.k > voor.k) {
      // Everything between the two lines: the tax, and the result of participations.
      const tussen: number[] = []
      for (let k = voor.k + 1; k < na.k; k++) {
        const r = wRijen[k]
        if (r.g.length === 0 || !r.label) continue
        if (past(r.label, NAMEN.belasting) || past(r.label2, NAMEN.belasting) || past(r.label, NAMEN.deelnemingen) || past(r.label2, NAMEN.deelnemingen) || RE_DERDEN.test(r.label)) { const p = deel.waarde(k); if (p && p[0] !== null) tussen.push(p[0]) }
      }
      // A cost is printed with or without a minus: every way of signs is tried.
      let klopt = false
      for (let m = 0; m < 1 << tussen.length && !klopt; m++) {
        let som = voor.paar[0]
        tussen.forEach((t, x) => { som += m & (1 << x) ? -t : t })
        klopt = gelijk(som, na.paar[0], Math.max(speling, 2 * tussen.length))
      }
      controles.push({ naam: "resultaat voor belastingen en belastingen = resultaat na belastingen", klopt })
      if (!klopt) waarom.push("het resultaat voor belastingen en de belastingen geven samen niet het resultaat na belastingen")
    }
  } else if (/datum deponering|publicatiestukken|publicatiebalans|deponeringsstukken|classificatie van de rechtspersoon/.test(heel)) {
    alleenBalans = true
    opmerkingen.push("dit stuk heeft alleen een balans en geen winst-en-verliesrekening: het is de versie die bij de KvK wordt gedeponeerd")
  } else waarom.push("de winst-en-verliesrekening is niet gevonden")

  if (!boekjaar) waarom.push("het boekjaar is niet gevonden")
  if (duizenden) opmerkingen.push("de bedragen staan in het stuk in duizenden euro's en zijn hier omgerekend naar euro's")

  return {
    bedrijfsnaam: bedrijfsnaamVan(regels),
    kvk: kvkVan(regels),
    boekjaar,
    vorigBoekjaar,
    accountant: accountantVan(regels),
    verklaring: verklaringVan(heel),
    geconsolideerd: !!b?.geconsolideerd,
    nu,
    vorig,
    alleenBalans,
    controles,
    zeker: waarom.length === 0,
    waarom,
    opmerkingen,
    spoor: { balans: b ? [b.start, b.eind] : null, wv: w ? [w.start, w.eind] : null, nootKolom, omgekeerd, duizenden },
  }
}

/**
 * The reading as the fields of the kind "annual_accounts" (lib/stuksoorten.ts).
 * Vreemd vermogen is the balance total less equity, so equity over the two
 * together is the solvency the checklist works out.
 */
export function jaarrekeningVelden(j: Jaarrekening): Record<string, string | number | boolean | null> {
  const vreemd = j.nu.balanstotaal !== null && j.nu.eigenVermogen !== null ? j.nu.balanstotaal - j.nu.eigenVermogen : null
  return {
    company_name: j.bedrijfsnaam || null,
    kvk_number: j.kvk || null,
    fiscal_year: j.boekjaar || null,
    accountant: j.accountant || null,
    statement_type: j.verklaring || null,
    consolidated: j.geconsolideerd ? true : null,
    revenue: j.nu.omzet,
    gross_margin: j.nu.brutomarge,
    operating_profit: j.nu.bedrijfsresultaat,
    interest_expenses: j.nu.rentelasten,
    result_before_tax: j.nu.resultaatVoorBelasting,
    net_profit: j.nu.resultaatNaBelasting,
    balance_total: j.nu.balanstotaal,
    total_equity: j.nu.eigenVermogen,
    provisions: j.nu.voorzieningen,
    long_term_debt: j.nu.langlopend,
    short_term_debt: j.nu.kortlopend,
    total_liabilities: vreemd,
    cash: j.nu.liquide,
    previous_fiscal_year: j.vorigBoekjaar || null,
    revenue_previous: j.vorig.omzet,
    operating_profit_previous: j.vorig.bedrijfsresultaat,
    net_profit_previous: j.vorig.resultaatNaBelasting,
    total_equity_previous: j.vorig.eigenVermogen,
    balance_total_previous: j.vorig.balanstotaal,
  }
}
