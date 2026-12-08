// What stands open at the Kadaster for an onderpand: which of the documents
// the office works with were ordered for its parcels, and which were not.
// Used by the Kadaster window (components/admin/kadaster-dialog.tsx), which
// shows every onderpand of an aanvraag (Olivier, 2026-12-08: "Vaak hebben we 2
// of meer onderpanden dus hier moeten we ook de gegevens makkelijk en
// overzichtelijk kunnen opvragen").
//
// Safe for the browser: it only counts what the screen already has. Nothing
// here orders anything.

import type { KadasterPerceel } from "@/lib/kadaster"
import { isKikObject, kikAanduiding, type KikGekocht, type KikProduct } from "@/lib/kik-producten"

// The documents every onderpand needs. The kadastrale kaart can be ordered
// too, but the office hardly uses it (Olivier, 2026-12-08), so a missing kaart
// is not something that stands open.
export const NODIG: KikProduct[] = ["eigendomsinformatie", "hypotheekinformatie"]

export interface ProductStand {
  // The parcels of the onderpand the portal can order for.
  van: number
  // How many of those have the product.
  opgevraagd: number
  // When the last one was ordered, in milliseconds. 0 when none.
  laatst: number
}

/** The names of the parcels of an onderpand the portal can order for, each once. */
export function bestelbaar(percelen: KadasterPerceel[]): string[] {
  const namen: string[] = []
  for (const p of percelen) {
    const kandidaat = { gemeente: p.gemeente, sectie: p.sectie, perceelnummer: p.perceelnummer, appartementsindex: p.appartementsindex }
    if (!isKikObject(kandidaat)) continue
    const naam = kikAanduiding(kandidaat)
    if (!namen.includes(naam)) namen.push(naam)
  }
  return namen
}

/** How far one product is for the parcels of one onderpand. Only real orders count. */
export function standVan(percelen: KadasterPerceel[], producten: KikGekocht[], product: KikProduct): ProductStand {
  const namen = bestelbaar(percelen)
  let opgevraagd = 0
  let laatst = 0
  for (const naam of namen) {
    const er = producten.find((g) => g.product === product && g.omgeving === "productie" && g.aanduiding === naam)
    if (!er) continue
    opgevraagd += 1
    if (er.gekochtOp > laatst) laatst = er.gekochtOp
  }
  return { van: namen.length, opgevraagd, laatst }
}

/** The needed documents that are missing for at least one parcel of the onderpand. */
export function nogOpTeVragen(percelen: KadasterPerceel[], producten: KikGekocht[]): KikProduct[] {
  return NODIG.filter((product) => {
    const s = standVan(percelen, producten, product)
    return s.van > 0 && s.opgevraagd < s.van
  })
}

const dag = (ms: number) => new Date(ms).toLocaleDateString("nl-NL", { day: "numeric", month: "long", year: "numeric" })

/** One product of one onderpand, as the overview says it. `open`: something is still to order. */
export function standTekst(s: ProductStand): { tekst: string; open: boolean } {
  if (s.van === 0) return { tekst: "Niet op te vragen in het portaal", open: false }
  if (s.opgevraagd === 0) return { tekst: "Nog op te vragen", open: true }
  if (s.opgevraagd < s.van) return { tekst: `${s.opgevraagd} van ${s.van} percelen opgevraagd`, open: true }
  return { tekst: s.laatst ? `Opgevraagd op ${dag(s.laatst)}` : "Opgevraagd", open: false }
}

/** "a", "a en b", "a, b en c". */
export function opsomming(delen: string[]): string {
  if (delen.length <= 1) return delen.join("")
  return `${delen.slice(0, -1).join(", ")} en ${delen[delen.length - 1]}`
}
