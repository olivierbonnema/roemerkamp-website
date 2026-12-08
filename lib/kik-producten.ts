// The products of the Kadaster the portal can order: what they are called,
// what they cost, and how an object is named. Safe for the browser: no
// settings and no secrets in here. The server side is lib/kadaster-kik.ts.
//
// Olivier, 2026-11-27, after the button Kadaster went live: "waar krijgen wij
// de eigendomsinformatie en hypotheekinformatie?" and "Het moet automatisch
// daarvoor is de koppeling toch? Bouw het".

//
// Olivier, 2026-12-07, when the Kadaster had authorised the office: "Kun je
// deze verder uitbouwen?" and, for the window "Checks uitvoeren": "daarin
// verwerkt de verschillende dingen die we in het kadaster kunnen opvragen".
// The kadastrale kaart was added then: the Kadaster delivers it for a parcel
// in the same way as the other two.

// The name of a product is also its place in the address of the request
// (lib/kadaster-kik.ts), so these are the words of the Kadaster.
export type KikProduct = "eigendomsinformatie" | "hypotheekinformatie" | "kadastralekaart"

// `prijs` is the price per object on the product pages of kadaster.nl, without
// VAT (eigendomsinformatie and hypotheekinformatie read 2026-11-27, the kaart
// 2026-12-07). The Kadaster sets its rates per year, so this is what the
// screen names, not what is charged: the invoice of the Kadaster decides.
export const KIK_PRODUCTEN: Record<KikProduct, { naam: string; uitleg: string; prijs: string }> = {
  eigendomsinformatie: {
    naam: "Eigendomsinformatie",
    uitleg: "De eigenaar, de rechten op het object en de beperkingen.",
    prijs: "3,70",
  },
  hypotheekinformatie: {
    naam: "Hypotheekinformatie",
    uitleg: "De ingeschreven hypotheken en beslagen.",
    prijs: "3,70",
  },
  kadastralekaart: {
    naam: "Kadastrale kaart",
    uitleg: "Het perceel op de kaart, met de grenzen en de percelen eromheen.",
    prijs: "2,25",
  },
}

// The order in which the screens list them.
export const KIK_PRODUCT_VOLGORDE: KikProduct[] = ["eigendomsinformatie", "hypotheekinformatie", "kadastralekaart"]

export const isKikProduct = (v: unknown): v is KikProduct => typeof v === "string" && (KIK_PRODUCT_VOLGORDE as string[]).includes(v)

// "eto" is the free test environment of the Kadaster, with made-up data.
export type KikOmgeving = "eto" | "productie"

/** An object as the Kadaster wants it named: municipality, section, number. */
export interface KikObject {
  gemeente: string
  sectie: string
  perceelnummer: number
  // Only for an apartment right: the number after the "A".
  appartementsindex: number | null
}

// The pattern of the specification for a kadastrale gemeente.
const GEMEENTE = /^[a-zA-Z0-9'][a-zA-Z0-9' ,-]*[a-zA-Z0-9]$/

/** Whether the Kadaster accepts this object by its kadastrale aanduiding. */
export function isKikObject(o: { gemeente?: unknown; sectie?: unknown; perceelnummer?: unknown; appartementsindex?: unknown } | null | undefined): o is KikObject {
  if (!o) return false
  const { gemeente, sectie, perceelnummer: nr, appartementsindex: index } = o
  return typeof gemeente === "string" && gemeente.length <= 60 && GEMEENTE.test(gemeente) &&
    typeof sectie === "string" && /^[A-Z]{1,2}$/.test(sectie) &&
    typeof nr === "number" && Number.isInteger(nr) && nr >= 1 && nr <= 99999 &&
    (index === null || index === undefined || (typeof index === "number" && Number.isInteger(index) && index >= 1 && index <= 9999))
}

/** "Amsterdam F 6417" or "Groningen P 1708 A 58". */
export function kikAanduiding(o: KikObject): string {
  return `${o.gemeente} ${o.sectie} ${o.perceelnummer}${o.appartementsindex ? ` A ${o.appartementsindex}` : ""}`
}

/**
 * Reads a kadastrale aanduiding as people type it: "Midwolda M 1752",
 * "Groningen P 1708 A58", "'s Gravenhage C 1277 A 3". null when it is none.
 * Used for the test environment, where the objects are those of the test
 * cases of the Kadaster and not the onderpand of the aanvraag.
 */
export function leesAanduiding(tekst: unknown): KikObject | null {
  if (typeof tekst !== "string") return null
  const m = tekst.trim().replace(/\s+/g, " ").match(/^(.+?) ([A-Z]{1,2}) ([0-9]{1,5})(?: ?A ?([0-9]{1,4}))?$/)
  if (!m) return null
  const o = { gemeente: m[1], sectie: m[2], perceelnummer: Number(m[3]), appartementsindex: m[4] ? Number(m[4]) : null }
  return isKikObject(o) ? o : null
}

/** A key for an object that is safe as part of a document id. */
export function kikSleutel(o: KikObject): string {
  const gemeente = o.gemeente.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
  return `${gemeente}-${o.sectie}-${o.perceelnummer}${o.appartementsindex ? `-A-${o.appartementsindex}` : ""}`
}

/** What the screen and the list of bought products know of one product. */
export interface KikGekocht {
  id: string
  product: KikProduct
  aanduiding: string
  omgeving: KikOmgeving
  // Milliseconds.
  gekochtOp: number
  doorNaam: string
  ordernummer: string
  // false when the pdf could not be put in the dossier of the aanvraag.
  bewaard: boolean
  // The name of the pdf in the dossier folder of the aanvraag in SharePoint.
  bestandsnaam: string
  // How often this product was ordered for this object.
  aantal: number
  meldingen: string[]
}

/* ---------- an akte from the public registers ---------- */

// Olivier, 2026-12-07: "is het ook mogelijk om vanuit het portaal de akte van
// levering op te vragen?", and the next day: "Bouw 3 ook in".
//
// An akte is named by the register it is in and its deel and nummer, written
// by the Kadaster as "Hyp4 55027/189" (older ones with a reeks behind it, the
// name of the office of that time). The eigendomsinformatie names the akte a
// right comes from in that way. KIK Inzage calls an akte a "brondocument".
//
//   register 4: Hypotheken 4, the deeds of transfer (the akte van levering)
//               and all other deeds
//   register 3: Hypotheken 3, mortgages and seizures
//
// Only the registers for onroerende zaken; ships and aircraft are not offered.

export type AkteRegister = 3 | 4

export const AKTE_REGISTERS: Record<AkteRegister, { naam: string; uitleg: string }> = {
  4: { naam: "Hypotheken 4", uitleg: "akte van levering en andere akten" },
  3: { naam: "Hypotheken 3", uitleg: "hypotheken en beslagen" },
}

export interface KikAkte {
  register: AkteRegister
  deel: number
  nummer: number
  // "" for an akte of the present registers.
  reeks: string
}

const REEKS = /^[A-Za-z][A-Za-z '-]{0,29}$/

export function isKikAkte(v: unknown): v is KikAkte {
  if (!v || typeof v !== "object") return false
  const a = v as Record<string, unknown>
  return (
    (a.register === 3 || a.register === 4) &&
    typeof a.deel === "number" && Number.isInteger(a.deel) && a.deel >= 1 && a.deel <= 99999 &&
    typeof a.nummer === "number" && Number.isInteger(a.nummer) && a.nummer >= 1 && a.nummer <= 999 &&
    typeof a.reeks === "string" && (a.reeks === "" || REEKS.test(a.reeks))
  )
}

/** What the form holds, as an akte. null when it is not one. */
export function leesAkte(v: { register?: unknown; deel?: unknown; nummer?: unknown; reeks?: unknown }): KikAkte | null {
  const getal = (x: unknown) => (typeof x === "number" ? x : typeof x === "string" && /^[0-9]{1,5}$/.test(x.trim()) ? Number(x.trim()) : NaN)
  const register = getal(v.register)
  const akte = { register, deel: getal(v.deel), nummer: getal(v.nummer), reeks: typeof v.reeks === "string" ? v.reeks.trim().replace(/\s+/g, " ") : "" }
  return isKikAkte(akte) ? akte : null
}

/** "Hyp4 55027/189", as the Kadaster writes it. */
export const akteNaam = (a: KikAkte) => `Hyp${a.register} ${a.deel}/${a.nummer}${a.reeks ? ` ${a.reeks}` : ""}`

/** A key for an akte that is safe as a document id. */
export const akteSleutel = (a: KikAkte) => `akte-${a.register}-${a.deel}-${a.nummer}${a.reeks ? `-${a.reeks.toLowerCase().replace(/[^a-z]+/g, "")}` : ""}`

// An akte that was ordered for an aanvraag, as the screen gets it.
export interface KikAkteGekocht {
  id: string
  // "Hyp4 55027/189"
  akte: string
  omgeving: "eto" | "productie"
  gekochtOp: number
  doorNaam: string
  ordernummer: string
  bewaard: boolean
  bestandsnaam: string
  // false when the Kadaster delivered something that is not a pdf (an old scan): it cannot be shown in the window.
  pdf: boolean
  aantal: number
  meldingen: string[]
}
