// How what was read from a document is shown: the same blocks for the window
// in Beheer (components/admin/gegevens-dialog.tsx) and for the pdf
// (lib/generators/gegevens-pdf.tsx). Safe to load in the browser: only the
// type of a record comes from the server side.

import type { StukRecord } from "@/lib/dossier-uitlezen"
import { NIET_GELEZEN_TEKST } from "@/lib/dossier-lezen"
import { STUKSOORT, toonLijst, toonWaarde } from "@/lib/stuksoorten"

export interface StukRij {
  naam: string
  // One value, or the entries of a list each on its own line.
  waarde: string
  regels?: string[]
}

export interface StukBlok {
  id: string
  titel: string
  bestand: string
  // Without the model: cut out of the document by a fixed rule.
  zonderAi: boolean
  // Things to know before trusting the block: it was read from a scan, only
  // the first part of the document was read, the model was not sure.
  opmerkingen: string[]
  rijen: StukRij[]
  // Recognised, and nothing to read from this kind of document.
  zonderVelden: boolean
}

export function stukBlok(r: StukRecord): StukBlok | null {
  if (r.status !== "gelezen") return null
  const soort = STUKSOORT[r.soort || ""] ?? STUKSOORT.other
  const rijen: StukRij[] = []
  for (const v of soort.velden) {
    const w = r.velden?.[v.sleutel]
    if (v.soort === "lijst") {
      if (!Array.isArray(w)) continue
      const regels = toonLijst(v, w)
      rijen.push(regels.length ? { naam: v.naam, waarde: "", regels } : { naam: v.naam, waarde: "Geen" })
    } else {
      const t = toonWaarde(v, w)
      if (t) rijen.push({ naam: v.naam, waarde: t })
    }
  }
  const opmerkingen: string[] = []
  if (r.wijze === "scan" || r.wijze === "afbeelding") opmerkingen.push(`Dit is een ${r.wijze === "scan" ? "scan" : "foto"}. De AI heeft het stuk zelf bekeken; leg de gegevens naast het stuk.`)
  for (const w of r.letOp ?? []) opmerkingen.push(`Let op: ${w}. Lees het stuk zelf.`)
  if (r.ingekort) opmerkingen.push("Het stuk is lang. Alleen het eerste deel is gelezen.")
  if (typeof r.zekerheid === "number" && r.zekerheid < 0.6 && r.wijze !== "naam") opmerkingen.push("De AI is niet zeker van het soort stuk.")
  if (soort.velden.length > 0 && rijen.length === 0) opmerkingen.push("Er zijn geen gegevens in dit stuk gevonden.")
  return { id: r.itemId, titel: soort.naam, bestand: r.naam, zonderAi: r.wijze === "regel", opmerkingen, rijen, zonderVelden: soort.velden.length === 0 }
}

export interface Overzicht {
  blokken: StukBlok[]
  // Recognised, nothing to read: named in one line.
  herkend: { naam: string; soort: string }[]
  nietGelezen: { naam: string; reden: string }[]
}

/** The records of an aanvraag, in the order the route gives them, as blocks. */
export function overzicht(stukken: StukRecord[]): Overzicht {
  const blokken: StukBlok[] = []
  const herkend: Overzicht["herkend"] = []
  const nietGelezen: Overzicht["nietGelezen"] = []
  for (const r of stukken) {
    if (r.status !== "gelezen") {
      nietGelezen.push({ naam: r.naam, reden: r.uitleg || (r.reden ? NIET_GELEZEN_TEKST[r.reden] : "") || "niet gelezen" })
      continue
    }
    const b = stukBlok(r)
    if (!b) continue
    if (b.zonderVelden) herkend.push({ naam: b.bestand, soort: b.titel })
    else blokken.push(b)
  }
  return { blokken, herkend, nietGelezen }
}

export const DISCLAIMER = "Deze gegevens zijn automatisch uit de stukken gelezen, voor een deel door de AI. Controleer ze met de stukken zelf voordat u erop vertrouwt."
