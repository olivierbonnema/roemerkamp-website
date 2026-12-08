// The kadastrale omschrijving out of a notarial deed, without a model.
//
// Olivier, 2026-12-08: "Waarom moet het langs een AI. We kunnen toch gewoon een
// systeem creeren dat de gegevens eruit haalt?" For this one thing a rule is
// enough, and better: a notary describes a registergoed in one fixed shape,
//
//   <what it is>, <where it is>, kadastraal bekend gemeente <G>, sectie <S>,
//   nummer <N>, groot <size>
//
// and what the termsheet needs is that description word for word. A rule that
// cuts it out of the text cannot rephrase it. The shapes below come from four
// real deeds Olivier gave (three with text, one scan); nothing of those deeds
// is in this file or in the tests.
//
// What the rule does:
//   - every "kadastraal bekend gemeente" is a registergoed, unless it falls
//     inside the description before it (an apartment right names the parcel
//     it was split from);
//   - the description starts after the colon or semicolon before it ("levert
//     aan koper het volgende registergoed:", or the end of the item before),
//     without a number or letter the notary put in front of it;
//   - it ends at the semicolon or full stop after the size, or where the deed
//     gives it a name ("hierna te noemen ..."); parcels listed one per line
//     under "nummers:" belong to it.
// When the start or the end is not found that way, the item is marked as not
// certain and the screen asks to lay it next to the deed.
//
// A scan has no text and cannot be read this way.

export interface AkteOmschrijving {
  // The description as the deed has it, with the line breaks of the pdf taken out.
  tekst: string
  // Gemeente, sectie and nummer(s), for showing and matching: "Voorbeeldstad B 1234".
  aanduiding: string
  // false: the start or the end was not found the usual way.
  zeker: boolean
}

const MAX_TERUG = 900
const MAX_VOORUIT = 1800

// A line that is only the number of a page, between the lines of the deed.
const PAGINA = /^\s*(?:-\s*)?(?:blad|pagina|page)?\s*\d{1,3}(?:\s*-|\s*\/\s*\d{1,3})?\s*$/i

/** The text as one line: pages numbers out, line breaks to spaces. */
export function plat(tekst: string): string {
  const regels = tekst.replace(/\r/g, "").replace(/\f/g, "\n\n").split("\n")
  const uit: string[] = []
  regels.forEach((r, i) => {
    const leegVoor = i === 0 || !regels[i - 1].trim()
    const leegNa = i === regels.length - 1 || !regels[i + 1].trim()
    // Only where the page breaks: a parcel number alone on a line inside a sentence stays.
    if (PAGINA.test(r) && (leegVoor || leegNa)) return
    uit.push(r)
  })
  return uit
    .join("\n")
    // A word the pdf split at the end of a line ("kadas-" / "traal"), but not "publiek- of privaatrechtelijk".
    .replace(/([a-zà-ÿ])-\n\s*(?!(?:of|en)\b)([a-zà-ÿ])/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim()
}

const ANKER = /kadastraal\s+bekend(?:\s+als)?:?\s+(?:de\s+)?gemeente\b/gi

// A colon that is part of the description, not the start of it: "plaatselijk bekend: Dorpsstraat 1".
const BINNEN = /(?:bekend(?:\s+als)?|gelegen(?:\s+(?:te|aan))?|adres|genaamd|\bte)\s*$/i

function begin(t: string, anker: number): { pos: number; zeker: boolean } {
  const ondergrens = Math.max(0, anker - MAX_TERUG)
  for (let i = anker - 1; i >= ondergrens; i--) {
    const c = t[i]
    if (c === ";") return { pos: i + 1, zeker: true }
    if (c === ":" && !BINNEN.test(t.slice(Math.max(0, i - 40), i))) return { pos: i + 1, zeker: true }
  }
  // No colon or semicolon: the start of the sentence, and say it is a guess.
  for (let i = anker - 1; i >= ondergrens; i--) {
    if (t[i] === "." && /^\s+[A-ZÀ-Ý]/.test(t.slice(i + 1, i + 4)) && !/\b(?:St|Mr|Dr|nr|nrs|no|[A-Z])$/i.test(t.slice(Math.max(0, i - 4), i))) return { pos: i + 1, zeker: false }
  }
  return { pos: Math.max(ondergrens, t.lastIndexOf(" ", Math.max(0, anker - 300)) + 1), zeker: false }
}

// Where the deed stops describing and starts naming: "verder ook te noemen", "hierna tezamen te noemen".
const NAAM = /^,?\s+(?:verder|hierna|hieronder)\b[^.;:]{0,60}?\b(?:te\s+noemen|aan\s+te\s+duiden|aangeduid)/i
// After a semicolon: the next parcel of the same registergoed ("2786 ter grootte van ...").
// The pdf reader of the portal keeps the dash a notary's list has in front of each line.
const VOLGEND_PERCEEL = /^\s*(?:[-\u2013\u2022*]\s*)?\d{1,5}(?:\s*,|\s+en\b|\s+ter\s+grootte|\s+groot\b)/i

function einde(t: string, van: number): { pos: number; zeker: boolean } {
  const grens = Math.min(t.length, van + MAX_VOORUIT)
  for (let i = van; i < grens; i++) {
    const c = t[i]
    if (c === ";") {
      if (VOLGEND_PERCEEL.test(t.slice(i + 1, i + 40))) continue
      return { pos: i, zeker: true }
    }
    if (c === "." && (i + 1 >= t.length || /^\s+[A-ZÀ-Ý]/.test(t.slice(i + 1, i + 4))) && !/\b(?:St|Mr|Dr|nr|nrs|no)$/i.test(t.slice(Math.max(0, i - 4), i))) return { pos: i, zeker: true }
    if ((c === "," || c === " ") && NAAM.test(t.slice(i, i + 90))) return { pos: i, zeker: true }
  }
  return { pos: grens, zeker: false }
}

/** Gemeente, sectie and nummer(s) out of the part after "kadastraal bekend". */
function aanduidingVan(deel: string): string {
  const m = /gemeente\s+(.+?)[,:]?\s+sectie\s+([A-Z]{1,3})\b[,:]?\s*(.*)$/i.exec(deel)
  if (!m) return ""
  const rest = m[3]
  const nummers: string[] = []
  const app = /complexaanduiding\s+(\d{1,5})\s*-?\s*A[,\s]+(?:appartementsindex|index)\s+(\d{1,4})/i.exec(rest)
  if (app) nummers.push(`${app[1]} A ${app[2]}`)
  else {
    const eerste = /(?:nummers?|nrs?\.?|no\.?)\s*:?\s*([^;]*?)(?=\s*(?:,\s*)?(?:ter\s+grootte|groot\b|\(|;|$))/i.exec(rest)
    for (const n of (eerste?.[1] || "").match(/\d{1,5}/g) || []) nummers.push(n)
    for (const v of rest.matchAll(/;\s*(\d{1,5})(?=\s+(?:ter\s+grootte|groot\b))/gi)) nummers.push(v[1])
  }
  return [m[1].replace(/\s+/g, " ").trim(), m[2].toUpperCase(), [...new Set(nummers)].join(", ")].filter(Boolean).join(" ")
}

const letters = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "")

/** Every registergoed a deed describes, in the order of the deed. */
export function akteOmschrijvingen(tekst: string): AkteOmschrijving[] {
  const t = plat(tekst)
  const uit: AkteOmschrijving[] = []
  const gezien = new Set<string>()
  let tot = 0
  for (const m of t.matchAll(ANKER)) {
    const anker = m.index ?? 0
    // Inside the description before it: the parcel an apartment right was split from.
    if (anker < tot) continue
    const b = begin(t, anker)
    const e = einde(t, anker + m[0].length)
    tot = e.pos
    const stuk = t.slice(Math.max(b.pos, 0), e.pos)
      .trim()
      // A number or letter the notary put in front of the item: "I.", "2.", "a)", "-".
      .replace(/^(?:(?:[IVX]{1,4}|\d{1,2}|[a-z])[.)]|[-\u2013\u2022])\s+/i, "")
      .replace(/[\s,]+$/, "")
      // The dash in front of each parcel of a list ("nummers: - 2001 ...; - 2002 ..."):
      // layout of the deed, not a word of it.
      .replace(/([:;])\s+[-\u2013\u2022*]\s+(?=\d)/g, "$1 ")
    const na = stuk.slice(stuk.search(/kadastraal\s+bekend/i))
    const aanduiding = aanduidingVan(na)
    const sleutel = letters(stuk)
    if (!stuk || gezien.has(sleutel)) continue
    gezien.add(sleutel)
    const zeker = b.zeker && e.zeker && stuk.length >= 40 && stuk.length <= 1500 && /sectie/i.test(na) && /\d/.test(na)
      // Words of the deed around the description: the cut went too far.
      && !/\b(?:te\s+noemen|comparant\w*|verklaarde\w*|verscheen|koopprijs|levert|verkoper|koper|verkocht|aanvaardt)\b/i.test(stuk)
      // A sentence ends between the start and "kadastraal bekend": the colon found was not the start.
      && !/\.\s+[A-ZÀ-Ý]/.test(stuk.slice(0, stuk.search(/kadastraal\s+bekend/i)).replace(/\b(?:St|Mr|Dr|nr|nrs|no)\.\s/gi, " "))
      // "nummers" and only one number found: a parcel was cut off.
      && !(/\bnummers\b/i.test(na) && !/,/.test(aanduiding.replace(/^.*\s[A-Z]{1,3}\s/, "")))
    uit.push({ tekst: stuk, aanduiding, zeker })
  }
  return uit
}

/** A deed a notary made: the only kind of document the rule is used on. */
export function isNotarieleAkte(tekst: string): boolean {
  const kop = tekst.slice(0, 6000)
  return /notaris/i.test(kop) && /\b(?:verscheen|verschenen|verschijnen|comparant|comparanten)\b/i.test(kop)
}

/** A deed that transfers a registergoed (akte van levering, transportakte). */
export function isAkteVanLevering(tekst: string): boolean {
  if (!isNotarieleAkte(tekst)) return false
  const kop = tekst.slice(0, 12000)
  const hypotheek = /\b(?:hypotheekakte|akte\s+van\s+hypotheek|hypotheekstelling|verleent\s+(?:hierbij\s+)?(?:aan\s+\w+\s+)?(?:het\s+)?recht\s+van\s+hypotheek)\b/i.test(kop.slice(0, 3000))
  return !hypotheek && /\b(?:levering|leveringsakte|transportakte|in\s+eigendom\s+over\s+te\s+dragen|levert\b[^.]{0,80}\baan\s+koper)\b/i.test(kop)
}

/**
 * Whether a description is about the onderpand at this address of the
 * application form ("Dorpsstraat 1, 1234 AB Voorbeeldstad"): the street with
 * the same house number is in it. Number 1 is not number 12 or 1a.
 */
export function hoortBij(omschrijving: string, adres: string): boolean {
  const kort = adres.split(",")[0].split(/\s+te\s+/i)[0].trim()
  const m = /^(.*?\D)\s*(\d{1,5})\s*[-\s]?\s*([a-zA-Z]{0,3})\b(?:\s*[-/]\s*\d.*)?$/.exec(kort)
  if (!m) return false
  const straat = m[1].trim().toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+")
  if (straat.replace(/\\s\+/g, "").length < 3) return false
  const toevoeging = m[3].toLowerCase()
  const re = new RegExp(`(?:^|[^a-z0-9])${straat}\\s+${m[2]}${toevoeging ? `\\s*-?\\s*${toevoeging}(?![a-z0-9])` : "(?![0-9]|\\s?-?\\s?[a-z](?![a-z])|\\s?-\\s?\\d)"}`, "i")
  return re.test(omschrijving.toLowerCase())
}

export interface AkteBron {
  // The name of the document.
  naam: string
  levering: boolean
  items: AkteOmschrijving[]
}

export interface Geplaatst {
  tekst: string
  // The registergoederen in `tekst`, each on its own.
  delen: string[]
  uit: string
  zeker: boolean
  // How many registergoederen of the deed are in the text.
  aantal: number
}

/**
 * Which description goes to which onderpand of the application form.
 *
 * A description belongs to the onderpand whose street and house number are in
 * it. With one onderpand on the form, everything the deed transfers goes to
 * it: a deed often describes the building and, apart from it, a strip of land
 * or parking places that are part of the same security. With several
 * onderpanden only what matches by address is placed; the rest is handed back
 * for the adviser to see. Deeds of transfer go before other notarial deeds.
 */
export function plaatsOmschrijvingen(adressen: string[], bronnen: AkteBron[]): { perObject: (Geplaatst | null)[]; nietGeplaatst: { tekst: string; uit: string }[] } {
  const geordend = [...bronnen].filter((b) => b.items.length > 0).sort((a, b) => Number(b.levering) - Number(a.levering))
  const perObject: (Geplaatst | null)[] = adressen.map(() => null)
  const nietGeplaatst: { tekst: string; uit: string }[] = []
  const gebruikt = new Set<AkteOmschrijving>()
  const zet = (i: number, bron: AkteBron, items: AkteOmschrijving[], zeker = true) => {
    perObject[i] = { tekst: items.map((x) => x.tekst).join("; "), delen: items.map((x) => x.tekst), uit: bron.naam, zeker: zeker && items.every((x) => x.zeker), aantal: items.length }
    items.forEach((x) => gebruikt.add(x))
  }
  adressen.forEach((adres, i) => {
    for (const bron of geordend) {
      const eigen = bron.items.filter((x) => !gebruikt.has(x) && hoortBij(x.tekst, adres))
      if (eigen.length === 0) continue
      zet(i, bron, adressen.length === 1 ? bron.items.filter((x) => !gebruikt.has(x)) : eigen)
      return
    }
  })
  // One onderpand, one deed of transfer, and the address is written another
  // way in it: it is still the deed of this onderpand, but say it is a guess.
  const leveringen = geordend.filter((b) => b.levering)
  if (adressen.length === 1 && !perObject[0] && leveringen.length === 1) zet(0, leveringen[0], leveringen[0].items, false)
  // What a deed that was used also describes and no onderpand took.
  for (const bron of geordend) {
    if (!bron.items.some((x) => gebruikt.has(x))) continue
    for (const x of bron.items) if (!gebruikt.has(x)) nietGeplaatst.push({ tekst: x.tekst, uit: bron.naam })
  }
  return { perObject, nietGeplaatst }
}
