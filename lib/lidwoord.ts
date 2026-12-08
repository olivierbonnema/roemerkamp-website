// "de" or "het" in front of the description of a registergoed.
//
// Olivier, 2026-12-08: an akte can start a description without an article
// ("bedrijfsgebouw met ondergrond en erf, ..."), and in a termsheet it has to
// read "het bedrijfsgebouw ...". The article is not in the deed, so the portal
// adds it and says that it did.
//
// Why that is allowed: what identifies a registergoed is its kadastrale
// aanduiding (gemeente, sectie, nummer). The words before it are the "aard",
// a description of what stands there, which art. 20 Kadasterwet asks for next
// to the kadastrale aanduiding. An article changes neither. And a termsheet is
// not a deed that is registered: the notary writes the description in the
// mortgage deed.
//
// How the article is chosen: the first word is a compound whose last part
// decides ("bedrijfsGEBOUW" het, "bovenWONING" de). Only when the first word
// is a noun the list knows; otherwise nothing is added and the screen asks the
// adviser to do it.

const HET = [
  "gebouw", "pand", "huis", "perceel", "terrein", "recht", "kantoor", "complex", "land", "bedrijf", "appartement", "object", "erf", "hotel",
  "restaurant", "cafe", "café", "centrum", "bos", "water", "station", "magazijn", "atelier", "landgoed", "kasteel", "klooster", "park",
  "chalet", "paviljoen", "depot", "verblijf", "veld", "plein",
]
const DE = [
  "woning", "ruimte", "hal", "loods", "schuur", "garage", "winkel", "boerderij", "villa", "bungalow", "flat", "hoeve", "stal", "plaats",
  "box", "berging", "kelder", "zolder", "etage", "verdieping", "werkplaats", "fabriek", "opslag", "unit", "praktijk", "studio", "kamer",
  "grond", "tuin", "weg", "kavel", "strook", "sloot", "dijk", "akker", "weide", "boomgaard", "kwekerij", "manege", "molen", "kerk", "school",
  "zaal", "showroom", "kantine", "stalling", "maisonnette", "camping", "haven", "steiger", "inrit", "oprit",
]
// More than one: always "de".
const MEERVOUD = [
  "gebouwen", "panden", "huizen", "percelen", "terreinen", "rechten", "kantoren", "complexen", "appartementen", "woningen", "ruimten", "ruimtes",
  "hallen", "loodsen", "schuren", "garages", "winkels", "plaatsen", "boxen", "bergingen", "units", "gronden", "kavels", "stroken", "kamers",
  "landerijen", "opstallen",
]
// The description already says which or how many.
const AL = new Set([
  "de", "het", "een", "'t", "één", "twee", "drie", "vier", "vijf", "zes", "zeven", "acht", "negen", "tien", "elf", "twaalf", "beide", "alle",
  "diverse", "enige", "enkele", "meerdere", "dit", "deze", "dat", "die",
])

const eindigt = (woord: string, lijst: string[]) => lijst.some((s) => woord === s || (woord.endsWith(s) && woord.length > s.length + 1))

/** The article the first word of a description takes; "" when it has one already; null when the word is not known. */
export function lidwoordVoor(omschrijving: string): "de" | "het" | "" | null {
  const eerste = (omschrijving.trim().split(/[\s,;:]+/)[0] || "").toLowerCase().replace(/[^\p{L}\p{N}'-]/gu, "")
  if (!eerste) return null
  if (AL.has(eerste) || /^\d/.test(eerste)) return ""
  // A little one is always "het": huisje, schuurtje.
  if (eerste.length > 5 && /(?:tje|pje|kje|etje|sje)$/.test(eerste)) return "het"
  if (eindigt(eerste, MEERVOUD)) return "de"
  // The longest ending decides: "winkelpand" is a pand, not a winkel.
  const het = HET.filter((s) => eerste === s || eerste.endsWith(s)).sort((a, b) => b.length - a.length)[0]
  const de = DE.filter((s) => eerste === s || eerste.endsWith(s)).sort((a, b) => b.length - a.length)[0]
  if (het && (!de || het.length >= de.length)) return "het"
  if (de) return "de"
  return null
}

export interface MetLidwoord {
  tekst: string
  // The article that was put in front, or "" when none was needed.
  toegevoegd: "de" | "het" | ""
  // The first word is not known: nothing was added and the adviser has to look.
  onbekend: boolean
}

/** The description with its article in front, when it had none and the first word is known. */
export function metLidwoord(omschrijving: string): MetLidwoord {
  const tekst = omschrijving.trim()
  const l = lidwoordVoor(tekst)
  if (l === null) return { tekst, toegevoegd: "", onbekend: tekst.length > 0 }
  if (l === "") return { tekst, toegevoegd: "", onbekend: false }
  // A deed that starts the description with a capital: after the article it is an ordinary word.
  return { tekst: `${l} ${tekst.charAt(0).toLowerCase()}${tekst.slice(1)}`, toegevoegd: l, onbekend: false }
}
