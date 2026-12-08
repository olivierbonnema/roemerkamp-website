// The hypotheekinformatie of the Kadaster, read by rule and without a model.
//
// Olivier, 2026-12-08: "Uit de hypotheekinformatie moet de inschrijving
// voortkomen zodat deze gelijk in de termsheet kan worden overgenomen" and
// these documents "hebben een vast patroon". They do. The pdf reader of the
// portal (lib/pdf-tekst.ts) gives one line per label with its value behind it:
//
//   Hypotheekinformatie
//   ALGEMEEN
//   Kadastrale aanduiding <gemeente> <sectie> <nummer>
//   Locatie <straat en huisnummer>
//   <postcode en plaats>
//   HYPOTHEEK                              (once per mortgage)
//   Betrokken recht Eigendom
//   Afkomstig uit stuk Hyp3 <deel>/<nummer>
//   Ingeschreven op <dd-mm-jjjj> om <uu:mm>
//   Ingeschreven bedrag € <bedrag>
//   Overig betrokken object <aanduiding>   (the mortgage also rests on it)
//   Hypotheekhouder <naam>                 (twice after a merger: old and new name)
//
// and every page starts with the same block of the order ("BETREFT" up to
// "BLAD n van m"), which can fall in the middle of a mortgage. Built on four
// real overviews Olivier gave: one and two mortgages, one and two pages, a
// lender under two names, other objects under the same mortgage. Nothing of
// those overviews is in this file or in the tests.
//
// Not seen in a real overview: a beslag, and an object without any mortgage.
// A section the rule does not know, and a beslag, make the result "not
// certain": the screen then asks to read the document itself.

export interface HypotheekRegel {
  hypotheekhouder: string
  // Registered amount in euros; 0 when the line is missing.
  bedrag: number
  // The day it was registered, YYYY-MM-DD; "" when the line is missing.
  datum: string
  // "Hyp3 12345/67"
  stuk: string
  // The right the mortgage rests on: Eigendom, Erfpacht.
  recht: string
  // Other kadastrale objecten under the same mortgage.
  ookOp: string[]
}

export interface BeslagRegel {
  beslaglegger: string
  bedrag: number
  datum: string
  stuk: string
}

export interface Hypotheekinformatie {
  aanduiding: string
  // Street and house number, and postcode and place, as the Kadaster has them.
  locatie: string
  plaats: string
  // The day the Kadaster delivered the overview, YYYY-MM-DD.
  geleverdOp: string
  hypotheken: HypotheekRegel[]
  beslagen: BeslagRegel[]
  // false: something in the overview is not what the rule knows. `waarom` says what.
  zeker: boolean
  waarom: string[]
}

const iso = (s: string) => {
  const m = /(\d{2})-(\d{2})-(\d{4})/.exec(s)
  return m ? `${m[3]}-${m[2]}-${m[1]}` : ""
}

// "€ 750.000" or "€ 1.250.000,50"
function euro(s: string): number {
  const m = /€\s*([\d.]+)(?:,(\d{1,2}))?/.exec(s)
  if (!m) return 0
  const n = Number(`${m[1].replace(/\./g, "")}.${m[2] || "0"}`)
  return Number.isFinite(n) ? n : 0
}

// A heading of a part of the overview: capitals only.
const KOP = /^[A-ZÀ-Ý][A-ZÀ-Ý /-]{3,}$/
// A kadastrale aanduiding on a line of its own: "Voorbeeldstad L 443", "Voorbeeldstad AG 1927 A11".
const AANDUIDING = /^[A-Z'][\p{L}' .-]+ [A-Z]{1,3} \d{1,5}(?: ?A ?\d{1,4})?$/u

/** The lines of the overview without the block every page starts with. */
export function regelsZonderKop(tekst: string): { regels: string[]; geleverdOp: string } {
  const alle = tekst.replace(/\r/g, "").split("\n").map((r) => r.trim()).filter(Boolean)
  const regels: string[] = []
  let geleverdOp = ""
  for (let i = 0; i < alle.length; i++) {
    if (alle[i] !== "BETREFT") { regels.push(alle[i]); continue }
    // Up to and including "BLAD" and the "n van m" under it. Without that end
    // it was no page block after all: keep the line.
    let eind = -1
    for (let j = i + 1; j < Math.min(alle.length, i + 30); j++) {
      if (alle[j] === "GELEVERD OP" && !geleverdOp) geleverdOp = iso(alle[j + 1] || "")
      if (alle[j] === "BLAD" && /^\d+ van \d+$/.test(alle[j + 1] || "")) { eind = j + 1; break }
    }
    if (eind === -1) regels.push(alle[i])
    else i = eind
  }
  return { regels, geleverdOp }
}

/** Whether a text is hypotheekinformatie of the Kadaster. */
export function isHypotheekinformatie(tekst: string): boolean {
  return /^\s*Hypotheekinformatie\s*$/m.test(tekst) && /^\s*ALGEMEEN\s*$/m.test(tekst) && /^\s*Kadastrale aanduiding \S/m.test(tekst)
}

const na = (regel: string, label: string) => regel.slice(label.length).trim()

// One name per lender: after a merger the old and the new name are both
// listed, sometimes only differing in capitals. The last one is the current one.
function naam(namen: string[]): string {
  const uniek = new Map<string, string>()
  for (const n of namen) uniek.set(n.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, ""), n)
  return [...uniek.values()].join(" en ")
}

/** Reads hypotheekinformatie. null when the text is something else. */
export function leesHypotheekinformatie(tekst: string): Hypotheekinformatie | null {
  if (!isHypotheekinformatie(tekst)) return null
  const { regels, geleverdOp } = regelsZonderKop(tekst)
  const uit: Hypotheekinformatie = { aanduiding: "", locatie: "", plaats: "", geleverdOp, hypotheken: [], beslagen: [], zeker: true, waarom: [] }
  const twijfel = (w: string) => { uit.zeker = false; if (!uit.waarom.includes(w)) uit.waarom.push(w) }

  type Deel = { kop: string; regels: string[] }
  const delen: Deel[] = []
  for (const r of regels) {
    if (KOP.test(r) && !/\d/.test(r)) delen.push({ kop: r, regels: [] })
    else if (delen.length) delen[delen.length - 1].regels.push(r)
  }

  for (const deel of delen) {
    if (deel.kop === "ALGEMEEN") {
      deel.regels.forEach((r, i) => {
        if (r.startsWith("Kadastrale aanduiding ")) uit.aanduiding = na(r, "Kadastrale aanduiding")
        if (r.startsWith("Locatie ")) {
          uit.locatie = na(r, "Locatie")
          const volgende = deel.regels[i + 1] || ""
          if (/^\d{4} ?[A-Z]{2} /.test(volgende)) uit.plaats = volgende
        }
      })
    } else if (deel.kop === "HYPOTHEEK") {
      const h: HypotheekRegel = { hypotheekhouder: "", bedrag: 0, datum: "", stuk: "", recht: "", ookOp: [] }
      const namen: string[] = []
      let lijst = false
      deel.regels.forEach((r, i) => {
        const wasLijst = lijst
        lijst = false
        if (r.startsWith("Betrokken recht ")) h.recht = na(r, "Betrokken recht")
        else if (r.startsWith("Afkomstig uit stuk ") && !h.stuk) {
          h.stuk = na(r, "Afkomstig uit stuk")
          // The day of registration is the first one under this line, before the next stuk.
          for (let j = i + 1; j < Math.min(deel.regels.length, i + 4); j++) {
            if (/^(?:Overig stuk|Vermeld in stuk|Afkomstig uit stuk)/.test(deel.regels[j])) break
            if (deel.regels[j].startsWith("Ingeschreven op ")) { h.datum = iso(deel.regels[j]); break }
          }
        } else if (r.startsWith("Ingeschreven bedrag ")) h.bedrag = euro(r)
        else if (r.startsWith("Hypotheekhouder ")) namen.push(na(r, "Hypotheekhouder"))
        else if (/^Overige? betrokken object(?:en)? /.test(r)) { h.ookOp.push(r.replace(/^Overige? betrokken object(?:en)? /, "").trim()); lijst = true }
        // More objects under the same mortgage, each on a line of its own.
        else if (wasLijst && AANDUIDING.test(r)) { h.ookOp.push(r); lijst = true }
      })
      h.hypotheekhouder = naam(namen)
      if (!h.hypotheekhouder) twijfel("een hypotheek zonder hypotheekhouder")
      if (!h.bedrag) twijfel("een hypotheek zonder ingeschreven bedrag")
      if (!h.stuk || !h.datum) twijfel("een hypotheek zonder stuk of datum van inschrijving")
      uit.hypotheken.push(h)
    } else if (/^BESLAG/.test(deel.kop)) {
      // Never seen in a real overview. What can be recognised is taken, and the
      // result is never called certain: a beslag has to be read by a person.
      const b: BeslagRegel = { beslaglegger: "", bedrag: 0, datum: "", stuk: "" }
      for (const r of deel.regels) {
        if (r.startsWith("Afkomstig uit stuk ") && !b.stuk) b.stuk = na(r, "Afkomstig uit stuk")
        else if (r.startsWith("Ingeschreven op ") && !b.datum) b.datum = iso(r)
        else if (/€/.test(r) && !b.bedrag) b.bedrag = euro(r)
        else if (/^(?:Beslaglegger|Beslaglegger\(s\)|Schuldeiser|Ten behoeve van) /.test(r) && !b.beslaglegger) b.beslaglegger = r.replace(/^(?:Beslaglegger(?:\(s\))?|Schuldeiser|Ten behoeve van) /, "").trim()
      }
      uit.beslagen.push(b)
      twijfel("er staat een beslag in")
    } else {
      twijfel(`een onderdeel dat het portaal niet kent: ${deel.kop.slice(0, 40)}`)
    }
  }

  if (!uit.aanduiding) twijfel("geen kadastrale aanduiding")
  // No mortgage and no beslag: only certain when the overview says so in words.
  if (uit.hypotheken.length === 0 && uit.beslagen.length === 0 && !/\bgeen\b[^.\n]{0,60}\b(?:hypothe|beslag|inschrijving)/i.test(tekst)) twijfel("geen hypotheek gevonden en het overzicht zegt niet dat er geen is")
  return uit
}
