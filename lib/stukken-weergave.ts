// How what was read from a document is shown: the same blocks for the window
// in Beheer (components/admin/gegevens-dialog.tsx) and for the pdf
// (lib/generators/gegevens-pdf.tsx). Safe to load in the browser: only the
// type of a record comes from the server side.

import type { StukRecord } from "@/lib/dossier-uitlezen"
import { NIET_GELEZEN_TEKST } from "@/lib/dossier-lezen"
import { STUKSOORT, toonLijst, toonWaarde } from "@/lib/stuksoorten"
import { hoortBij } from "@/lib/akte-omschrijving"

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
  // Good to know, and no doubt about the reading.
  for (const w of r.opmerkingen ?? []) opmerkingen.push(`${w.charAt(0).toUpperCase()}${w.slice(1)}.`)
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
  // Not read because reading with the model is switched off (lib/ai-lezen.ts).
  // No failure, so apart from `nietGelezen`.
  aiUit: string[]
}

/** The records of an aanvraag, in the order the route gives them, as blocks. */
export function overzicht(stukken: StukRecord[]): Overzicht {
  const blokken: StukBlok[] = []
  const herkend: Overzicht["herkend"] = []
  const nietGelezen: Overzicht["nietGelezen"] = []
  const aiUit: string[] = []
  for (const r of stukken) {
    if (r.status !== "gelezen" && r.reden === "ai_uit") { aiUit.push(r.naam); continue }
    if (r.status !== "gelezen") {
      nietGelezen.push({ naam: r.naam, reden: r.uitleg || (r.reden ? NIET_GELEZEN_TEKST[r.reden] : "") || "niet gelezen" })
      continue
    }
    const b = stukBlok(r)
    if (!b) continue
    if (b.zonderVelden) herkend.push({ naam: b.bestand, soort: b.titel })
    else blokken.push(b)
  }
  return { blokken, herkend, nietGelezen, aiUit }
}

/* ---------- per onderpand ---------- */

// Olivier, 2026-12-08: "Vaak hebben we 2 of meer onderpanden dus hier moeten
// we ook de gegevens makkelijk en overzichtelijk kunnen opvragen". With more
// than one onderpand the documents that are about an onderpand stand under
// that onderpand, and everything else (identity, figures, debts) after them.
//
// A document is about an onderpand when the address it names is the address
// of that onderpand in the aanvraag (the street with the same house number,
// lib/akte-omschrijving.ts hoortBij). A document that names no address but
// does name a kadastrale aanduiding goes with the onderpand another document
// ties that aanduiding to: an akte van levering names both.

export interface StukGroep {
  // The place of the onderpand in the aanvraag, null for the documents that are about no onderpand.
  onderpand: number | null
  titel: string
  // The address of the onderpand as the aanvraag has it.
  adres: string
  blokken: StukBlok[]
}

const tekst = (v: unknown) => (typeof v === "string" ? v : "")

/** "gemeente Teststad, sectie B, nummer 1234" and "Teststad B 1234" as the same words. */
export function aanduidingSleutel(v: unknown): string {
  return tekst(v).toLowerCase().replace(/\b(?:kadastraal\s+bekend|gemeente|sectie|nummers?|nr)\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim()
}

// What a record says about where it belongs: pairs of an address text and a kadastrale aanduiding.
function plekken(r: StukRecord): { adres: string; aanduiding: string }[] {
  const v = r.velden || {}
  const uit: { adres: string; aanduiding: string }[] = []
  if (tekst(v.property_address) || tekst(v.cadastral_designation)) uit.push({ adres: tekst(v.property_address), aanduiding: aanduidingSleutel(v.cadastral_designation) })
  if (Array.isArray(v.property_descriptions)) {
    for (const item of v.property_descriptions) {
      if (!item || typeof item !== "object") continue
      const i = item as Record<string, unknown>
      uit.push({ adres: tekst(i.description), aanduiding: aanduidingSleutel(i.cadastral_designation) })
    }
  }
  return uit
}

/** The onderpanden a document is about, by their place in the aanvraag, lowest first. */
export function onderpandenVanStuk(r: StukRecord, onderpanden: string[], perAanduiding: Map<string, number[]> = new Map()): number[] {
  const gevonden = new Set<number>()
  for (const p of plekken(r)) {
    const opAdres = p.adres ? onderpanden.map((o, n) => (hoortBij(p.adres, o) ? n : -1)).filter((n) => n >= 0) : []
    for (const n of opAdres.length > 0 ? opAdres : (p.aanduiding && perAanduiding.get(p.aanduiding)) || []) gevonden.add(n)
  }
  return [...gevonden].sort((a, b) => a - b)
}

/** Which onderpanden the documents themselves tie a kadastrale aanduiding to. */
export function aanduidingen(stukken: StukRecord[], onderpanden: string[]): Map<string, number[]> {
  const kaart = new Map<string, number[]>()
  for (const r of stukken) {
    if (r.status !== "gelezen") continue
    for (const p of plekken(r)) {
      if (!p.adres || !p.aanduiding) continue
      onderpanden.forEach((o, n) => {
        if (!hoortBij(p.adres, o)) return
        const al = kaart.get(p.aanduiding) || []
        if (!al.includes(n)) kaart.set(p.aanduiding, [...al, n])
      })
    }
  }
  return kaart
}

/**
 * The blocks of an overview per onderpand, in the order of the aanvraag, and
 * after them the documents that are about no onderpand. null with fewer than
 * two onderpanden: then there is nothing to tell apart. A document about more
 * than one onderpand stands under the first and says which others it is about.
 */
export function perOnderpand(stukken: StukRecord[], o: Overzicht, onderpanden: string[]): StukGroep[] | null {
  if (onderpanden.length < 2) return null
  const kaart = aanduidingen(stukken, onderpanden)
  const record = new Map(stukken.map((r) => [r.itemId, r]))
  const groepen: StukGroep[] = onderpanden.map((adres, n) => ({ onderpand: n, titel: `Onderpand ${n + 1}`, adres, blokken: [] }))
  const overig: StukBlok[] = []
  for (const b of o.blokken) {
    const r = record.get(b.id)
    const bij = r ? onderpandenVanStuk(r, onderpanden, kaart) : []
    if (bij.length === 0) { overig.push(b); continue }
    const ook = bij.slice(1).map((n) => String(n + 1))
    groepen[bij[0]].blokken.push(ook.length === 0 ? b : {
      ...b,
      opmerkingen: [...b.opmerkingen, `Dit stuk gaat ook over onderpand ${ook.length === 1 ? ook[0] : `${ook.slice(0, -1).join(", ")} en ${ook[ook.length - 1]}`}.`],
    })
  }
  if (overig.length > 0) groepen.push({ onderpand: null, titel: "Overige stukken", adres: "", blokken: overig })
  return groepen
}

export const DISCLAIMER = "Deze gegevens zijn automatisch uit de stukken gelezen, voor een deel door de AI. Controleer ze met de stukken zelf voordat u erop vertrouwt."
