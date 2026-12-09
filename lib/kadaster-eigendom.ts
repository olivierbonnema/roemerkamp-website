// The eigendomsinformatie of the Kadaster, read by rule and without a model.
//
// Olivier, 2026-12-09, with two real overviews: "Je kan toch ook een systeem
// bouwen om de eigendomsinformatie te lezen. Bouw deze". Like the
// hypotheekinformatie (lib/kadaster-hypotheek.ts) the document has a fixed
// shape. The pdf reader of the portal (lib/pdf-tekst.ts) gives one line per
// label with its value behind it:
//
//   Eigendomsinformatie
//   ALGEMEEN
//   Kadastrale aanduiding <gemeente> <sectie> <nummer>
//   Locatie <straat en huisnummer>
//   <postcode en plaats>
//   Kadastrale grootte <n> m²
//   Omschrijving <gebruik>                 (can run on over more lines)
//   Koopsom € <bedrag>
//   Koopjaar <jaar>
//   Ontstaan uit <aanduiding>
//   AANTEKENINGEN
//   Publiekrechtelijke beperking in ...    (a label over four lines)
//   Er zijn geen beperkingen bekend        (or the beperking, with its
//                                           bestuursorgaan, dates and stuk)
//   RECHTEN
//   1 Eigendom (recht van)                 (once per gerechtigde; the title
//                                           can run on over more lines and
//                                           name what the right is burdened with)
//   Soort recht Eigendom (recht van)
//   Aandeel 1/2
//   Afkomstig uit stuk Hyp4 <deel>/<nummer> [<reeks>]
//   Ingeschreven op <dd-mm-jjjj> [om <uu:mm>]
//   Naam gerechtigde <naam>
//   Adres ..., Geboortedatum ..., Statutaire zetel ..., KvK-nummer ...
//   1.1 <a right the first one is burdened with>, with its own gerechtigde
//
// and every page starts with the same block of the order, which can fall in
// the middle of a right. Built on two real overviews Olivier gave: two owners
// with a share each and a right of a grid operator on part of the parcel, and
// one company as owner with a publiekrechtelijke beperking. Nothing of those
// overviews is in this file or in the tests.
//
// Not seen in a real overview: an apartment right, erfpacht, opstal,
// vruchtgebruik, a name that runs over two lines, more than one address.
// What the rule does not know makes the result "not certain": the screen then
// asks to read the document itself.
//
// Kept on purpose out of what is read: the date and place of birth and the
// home address of a gerechtigde. The portal has no use for them here.

import { regelsZonderKop } from "@/lib/kadaster-hypotheek"

export interface RechtRegel {
  // "1", "1.1": a number with a dot is a right the right above it is burdened with.
  nummer: string
  // The right in a few words: "Eigendom", "Erfpacht", or the whole title when the Kadaster gives no kind.
  recht: string
  // "1/2"; "" when the whole right is one party's.
  aandeel: string
  // "Hyp4 12345/67", and the reeks behind it for an old deed ("Arnhem").
  stuk: string
  reeks: string
  // The day it was registered, YYYY-MM-DD.
  datum: string
  naam: string
  // For a company, as the Kadaster prints it.
  kvk: string
}

export interface Eigendomsinformatie {
  aanduiding: string
  // Street and house number, and postcode and place, as the Kadaster has them.
  locatie: string
  plaats: string
  // The day the Kadaster delivered the overview, YYYY-MM-DD.
  geleverdOp: string
  // Size in m2; null when the overview names none (an apartment right).
  grootte: number | null
  // What the Kadaster says the object is used for: "Wonen, Erf - tuin".
  gebruik: string
  // 0 when the overview names none.
  koopsom: number
  koopjaar: number | null
  // What stands behind the koopsom, for example that it covers more objects.
  koopsomNoot: string
  // Publiekrechtelijke beperkingen, each as one sentence. Empty with `geenBeperkingen` true: the overview says there are none.
  beperkingen: string[]
  geenBeperkingen: boolean
  rechten: RechtRegel[]
  // false: something in the overview is not what the rule knows. `waarom` says what.
  zeker: boolean
  waarom: string[]
}

const iso = (s: string) => {
  const m = /(\d{2})-(\d{2})-(\d{4})/.exec(s)
  return m ? `${m[3]}-${m[2]}-${m[1]}` : ""
}

function euro(s: string): number {
  const m = /€\s*([\d.]+)(?:,(\d{1,2}))?/.exec(s)
  if (!m) return 0
  const n = Number(`${m[1].replace(/\./g, "")}.${m[2] || "0"}`)
  return Number.isFinite(n) ? n : 0
}

const KOPPEN = new Set(["ALGEMEEN", "AANTEKENINGEN", "RECHTEN"])
// A line in capitals only, as the headings of the parts are.
const HOOFDLETTERS = /^[A-ZÀ-Ý][A-ZÀ-Ý /-]{3,}$/
// The first line of a right: its number and its title. A postcode has four digits and is no number of a right.
const RECHT = /^(\d{1,2}(?:\.\d{1,2}){0,3}) (\p{Lu}\p{Ll}.*)$/u
const POSTCODE = /^\d{4} ?[A-Z]{2}\b/
// Where the overview ends and the closing words of the Kadaster start.
const SLOT = /^De bewaarder van het Kadaster verklaart/

// The label the Kadaster prints in front of a publiekrechtelijke beperking, over four lines.
const PB_LABEL = "Publiekrechtelijke beperking in de zin van de Wet kenbaarheid publiekrechtelijke beperkingen onroerende zaken"
const PB_VELD = /^(?:Betrokken bestuursorgaan|Datum in werking|Afkomstig uit stuk|Beperking op basis van|Datum kenbaarheid|Ingeschreven op|Datum einde)\b/

// The labels of the lines of a right, and what the rule does with them.
const IN_RECHT = /^(?:Soort recht|Aandeel|Afkomstig uit stuk|Ingeschreven op|Naam gerechtigde|Adres|Geboortedatum|Geboorteplaats|Burgerlijke staat|Statutaire zetel|KvK-nummer|Persoonsgegevens zijn ontleend|Voor de meest actuele naam|Postadres|Overlijdensdatum)\b/

const na = (regel: string, label: string) => regel.slice(label.length).trim()

// "Eigendom (recht van)" -> "Eigendom"; "Eigendom belast met Erfpacht (zie 1.1)" -> "Eigendom".
const kort = (s: string) => s.replace(/\s+belast met\b.*$/i, "").replace(/\s*\(recht van\)\s*$/i, "").replace(/\s*\(zie [\d., en]+\)\s*$/i, "").trim()

/** Whether a text is eigendomsinformatie of the Kadaster. */
export function isEigendomsinformatie(tekst: string): boolean {
  return /^\s*Eigendomsinformatie\s*$/m.test(tekst) && /^\s*ALGEMEEN\s*$/m.test(tekst) && /^\s*Kadastrale aanduiding \S/m.test(tekst)
}

// 1/2 + 1/2 = 1, without rounding: the shares as one fraction.
function som(aandelen: string[]): { teller: number; noemer: number } | null {
  let teller = 0
  let noemer = 1
  for (const a of aandelen) {
    const m = /^(\d+)\s*\/\s*(\d+)$/.exec(a)
    if (!m || Number(m[2]) === 0) return null
    teller = teller * Number(m[2]) + Number(m[1]) * noemer
    noemer *= Number(m[2])
  }
  return { teller, noemer }
}

/** Reads eigendomsinformatie. null when the text is something else. */
export function leesEigendomsinformatie(tekst: string): Eigendomsinformatie | null {
  if (!isEigendomsinformatie(tekst)) return null
  const { regels: alle, geleverdOp } = regelsZonderKop(tekst)
  const slot = alle.findIndex((r) => SLOT.test(r))
  const regels = slot === -1 ? alle : alle.slice(0, slot)
  const uit: Eigendomsinformatie = {
    aanduiding: "", locatie: "", plaats: "", geleverdOp, grootte: null, gebruik: "", koopsom: 0, koopjaar: null, koopsomNoot: "",
    beperkingen: [], geenBeperkingen: false, rechten: [], zeker: true, waarom: [],
  }
  const twijfel = (w: string) => { uit.zeker = false; if (!uit.waarom.includes(w)) uit.waarom.push(w) }

  const delen: Record<string, string[]> = { ALGEMEEN: [], AANTEKENINGEN: [], RECHTEN: [] }
  let deel = ""
  for (const r of regels) {
    if (KOPPEN.has(r)) { deel = r; continue }
    if (!deel) continue
    // A line in capitals that is no part the rule knows: kept where it stands, and said.
    if (HOOFDLETTERS.test(r) && deel !== "RECHTEN") twijfel(`een onderdeel dat het portaal niet kent: ${r.slice(0, 40)}`)
    delen[deel].push(r)
  }

  // ALGEMEEN
  {
    const a = delen.ALGEMEEN
    const gebruik: string[] = []
    let inGebruik = false
    a.forEach((r, i) => {
      const wasGebruik = inGebruik
      inGebruik = false
      if (r.startsWith("Kadastrale aanduiding ")) uit.aanduiding = na(r, "Kadastrale aanduiding")
      else if (r.startsWith("Locatie ") && !uit.locatie) {
        uit.locatie = na(r, "Locatie")
        const volgende = a[i + 1] || ""
        if (POSTCODE.test(volgende)) uit.plaats = volgende
      } else if (r.startsWith("Kadastrale grootte ")) {
        const m = /([\d.]+)\s*m/.exec(r)
        const n = m ? Number(m[1].replace(/\./g, "")) : NaN
        if (Number.isFinite(n)) uit.grootte = n
      } else if (r.startsWith("Omschrijving ")) { gebruik.push(na(r, "Omschrijving")); inGebruik = true }
      else if (r.startsWith("Koopsom ")) {
        uit.koopsom = euro(r)
        uit.koopsomNoot = r.replace(/^Koopsom\s*€\s*[\d.,]+/, "").trim()
      } else if (r.startsWith("Koopjaar ")) {
        const n = Number(na(r, "Koopjaar").slice(0, 4))
        if (Number.isInteger(n) && n > 1800 && n < 2200) uit.koopjaar = n
      } else if (wasGebruik && !/^(?:Kadastrale|Locatie|Locatiegegevens|BAG identificatie|Grens en grootte|Coördinaten|Ontstaan |Koop)/.test(r) && !POSTCODE.test(r)) {
        // The use of the object runs on over the next lines.
        gebruik.push(r); inGebruik = true
      }
    })
    uit.gebruik = gebruik.join(", ")
  }

  // AANTEKENINGEN
  {
    const a = delen.AANTEKENINGEN
    // The label is taken out; what is left are the beperkingen themselves.
    const rest: string[] = []
    let i = 0
    while (i < a.length) {
      // The label over up to five lines, however the reader cut it.
      let gevonden = 0
      for (let n = 1; n <= 5 && i + n <= a.length; n++) {
        if (a.slice(i, i + n).join(" ").replace(/\s+/g, " ") === PB_LABEL) { gevonden = n; break }
      }
      if (gevonden) { i += gevonden; continue }
      rest.push(a[i]); i++
    }
    if (rest.length === 1 && /^Er zijn geen beperkingen bekend\.?$/.test(rest[0])) uit.geenBeperkingen = true
    else if (rest.length > 0) {
      // One beperking: its words, then its fields. Words after fields start the next one.
      let woorden: string[] = []
      let velden: { orgaan: string; datum: string; stuk: string } = { orgaan: "", datum: "", stuk: "" }
      let hadVelden = false
      const klaar = () => {
        if (woorden.length === 0 && !hadVelden) return
        const bij = [velden.orgaan, velden.datum ? `in werking ${velden.datum}` : "", velden.stuk].filter(Boolean).join(", ")
        uit.beperkingen.push(`${woorden.join(" ") || "Beperking zonder omschrijving"}${bij ? ` (${bij})` : ""}`)
        woorden = []; velden = { orgaan: "", datum: "", stuk: "" }; hadVelden = false
      }
      for (const r of rest) {
        if (/^Er zijn geen beperkingen bekend\.?$/.test(r)) continue
        if (PB_VELD.test(r)) {
          hadVelden = true
          if (r.startsWith("Betrokken bestuursorgaan ")) velden.orgaan = na(r, "Betrokken bestuursorgaan")
          else if (r.startsWith("Datum in werking ")) velden.datum = na(r, "Datum in werking")
          else if (r.startsWith("Afkomstig uit stuk ")) velden.stuk = na(r, "Afkomstig uit stuk")
        } else {
          if (hadVelden) klaar()
          woorden.push(r)
        }
      }
      klaar()
    } else if (a.length === 0 && !/^\s*AANTEKENINGEN\s*$/m.test(tekst)) {
      // No part AANTEKENINGEN at all: the overview does not say whether there are beperkingen.
    }
  }

  // RECHTEN
  {
    let recht: (RechtRegel & { titel: string[]; soort: string; open: "titel" | "naam" | "" }) | null = null
    const klaar = () => {
      if (!recht) return
      const titel = recht.titel.join(" ")
      const { titel: _t, soort, open: _o, ...rest } = recht
      void _t; void _o
      uit.rechten.push({ ...rest, recht: kort(soort || titel) || titel })
      recht = null
    }
    for (const r of delen.RECHTEN) {
      const m = RECHT.exec(r)
      if (m && !POSTCODE.test(r)) {
        klaar()
        recht = { nummer: m[1], recht: "", aandeel: "", stuk: "", reeks: "", datum: "", naam: "", kvk: "", titel: [m[2]], soort: "", open: "titel" }
        continue
      }
      if (!recht) { twijfel(`een regel die het portaal niet kent: ${r.slice(0, 40)}`); continue }
      if (!IN_RECHT.test(r)) {
        // The title of a right runs on until its first field. A postcode is the second line of an address.
        if (recht.open === "titel") recht.titel.push(r)
        else if (POSTCODE.test(r)) { /* of the address above */ }
        else if (recht.open === "naam") { recht.naam = `${recht.naam} ${r}`.trim(); twijfel("een naam die over twee regels loopt") }
        else twijfel(`een regel die het portaal niet kent: ${r.slice(0, 40)}`)
        continue
      }
      recht.open = ""
      if (r.startsWith("Soort recht ")) recht.soort = na(r, "Soort recht")
      else if (r.startsWith("Aandeel ")) recht.aandeel = na(r, "Aandeel").replace(/\s+/g, "")
      else if (r.startsWith("Afkomstig uit stuk ") && !recht.stuk) {
        const s = /^(Hyp\d) (\d+)\s*\/\s*(\d+)(?:\s+(.+))?$/.exec(na(r, "Afkomstig uit stuk"))
        if (s) { recht.stuk = `${s[1]} ${s[2]}/${s[3]}`; recht.reeks = (s[4] || "").trim() }
        else { recht.stuk = na(r, "Afkomstig uit stuk"); twijfel("een stuk in een vorm die het portaal niet kent") }
      } else if (r.startsWith("Ingeschreven op ") && !recht.datum) recht.datum = iso(r)
      else if (r.startsWith("Naam gerechtigde ")) {
        if (recht.naam) twijfel("een recht met meer dan een naam")
        recht.naam = recht.naam ? `${recht.naam}; ${na(r, "Naam gerechtigde")}` : na(r, "Naam gerechtigde")
        recht.open = "naam"
      } else if (r.startsWith("KvK-nummer ")) recht.kvk = (/\d{8}/.exec(r) || [""])[0]
      else if (r.startsWith("Overlijdensdatum")) twijfel("een gerechtigde die is overleden")
    }
    klaar()
  }

  if (!uit.aanduiding) twijfel("geen kadastrale aanduiding")
  if (uit.rechten.length === 0) twijfel("geen recht en geen gerechtigde gevonden")
  if (uit.rechten.some((r) => !r.naam)) twijfel("een recht zonder naam van de gerechtigde")
  if (!/^\s*AANTEKENINGEN\s*$/m.test(tekst)) twijfel("het overzicht zegt niets over beperkingen")
  // The shares of the rights on the first level have to add up to the whole.
  const hoofd = uit.rechten.filter((r) => !r.nummer.includes("."))
  const perNummer = new Map<string, string[]>()
  for (const r of hoofd) perNummer.set(r.nummer, [...(perNummer.get(r.nummer) || []), r.aandeel])
  for (const aandelen of perNummer.values()) {
    if (aandelen.every((a) => !a)) { if (aandelen.length > 1) twijfel("meer dan een gerechtigde zonder aandeel"); continue }
    const s = som(aandelen)
    if (!s || s.teller !== s.noemer) twijfel("de aandelen tellen niet op tot het geheel")
  }
  return uit
}

/** One gerechtigde as a line: "Naam (Eigendom, 1/2)". */
export function gerechtigdeTekst(r: RechtRegel): string {
  const bij = [r.recht, r.aandeel].filter(Boolean).join(", ")
  return `${r.naam || "Naam onbekend"}${bij ? ` (${bij})` : ""}`
}

/** The deeds the rights on the first level came from, each once: what to order as akte van levering. */
export function verkrijgingsakten(info: Eigendomsinformatie): { register: string; deel: string; nummer: string; reeks: string; datum: string }[] {
  const uit: { register: string; deel: string; nummer: string; reeks: string; datum: string }[] = []
  for (const r of info.rechten) {
    if (r.nummer.includes(".")) continue
    const m = /^Hyp(\d) (\d+)\/(\d+)$/.exec(r.stuk)
    if (!m) continue
    if (!uit.some((a) => a.register === m[1] && a.deel === m[2] && a.nummer === m[3] && a.reeks === r.reeks)) uit.push({ register: m[1], deel: m[2], nummer: m[3], reeks: r.reeks, datum: r.datum })
  }
  return uit
}
