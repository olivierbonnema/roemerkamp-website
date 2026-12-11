// The measurement over the documents of all dossiers: how many have text a
// rule can read, how many are scans or photos, and of how many the kind is
// known. Counts only, nothing of a document's content.
//
// Why (Olivier, 2026-12-09, the first step of Tech/Beoordeling Aanvraag): rules
// work only on documents with text. Which share that is, nobody knew. This is
// the count that decides whether text recognition for scans is worth building.
//
// Plain logic over the records the reading keeps (lib/dossier-uitlezen.ts).

import { MIN_TEKENS_TEKST } from "@/lib/dossier-lezen"
import type { StukRecord } from "@/lib/dossier-uitlezen"
import { STUKSOORT } from "@/lib/stuksoorten"

/** "tekst": a pdf with text, a Word file or a text file. "scan": a pdf without text. "foto": a picture. "onbekend": never opened. */
export type Vorm = "tekst" | "scan" | "foto" | "onbekend"
/** How the kind is known: read (by a rule or the model), by a rule on the text, by the file name, by a colleague, or not. */
export type Bekend = "gelezen" | "regel" | "naam" | "hand" | "onbekend"

// Files the portal puts in the folder itself say nothing about what advisers send.
const EIGEN = new Set(["application_summary", "privacy_policy"])

export function vormVan(r: StukRecord): Vorm {
  if (r.meting) {
    if (r.meting.vorm === "afbeelding") return "foto"
    if (r.meting.vorm === "pdf") return r.meting.tekens >= MIN_TEKENS_TEKST ? "tekst" : "scan"
    return "tekst"
  }
  // Read before the measurement existed: how it was read says as much.
  if (r.wijze === "tekst" || r.wijze === "regel") return "tekst"
  if (r.wijze === "scan") return "scan"
  if (r.wijze === "afbeelding") return "foto"
  if (r.reden === "scan") return "scan"
  return "onbekend"
}

/** The kind of a document as far as it is known, and how. An empty kind set by hand counts as known: a colleague looked. */
export function soortVan(r: StukRecord): { soort: string; bekend: Bekend } {
  if (r.herkend?.wijze === "hand") return { soort: r.herkend.soort, bekend: "hand" }
  if (r.status === "gelezen" && r.soort) return { soort: r.soort, bekend: "gelezen" }
  if (r.herkend?.soort) return { soort: r.herkend.soort, bekend: r.herkend.wijze }
  return { soort: "", bekend: "onbekend" }
}

export interface Meting {
  stukken: number
  vorm: Record<Vorm, number>
  bekend: Record<Bekend, number>
  /**
   * Per kind: how many, and how many of those are a scan or a photo. Most
   * first. `gelezen`: read by a rule reader, without the model (the second
   * layer); `nietZeker`: of those, where the rule said what it was not sure of.
   */
  perSoort: { soort: string; naam: string; aantal: number; zonderTekst: number; gelezen: number; nietZeker: number }[]
  /** The documents whose kind is not known: with text (a rule could be written) or without. */
  onbekend: { metTekst: number; zonderTekst: number }
}

export function telStukken(records: StukRecord[]): Meting {
  const vorm: Record<Vorm, number> = { tekst: 0, scan: 0, foto: 0, onbekend: 0 }
  const bekend: Record<Bekend, number> = { gelezen: 0, regel: 0, naam: 0, hand: 0, onbekend: 0 }
  const per = new Map<string, { aantal: number; zonderTekst: number; gelezen: number; nietZeker: number }>()
  const onbekend = { metTekst: 0, zonderTekst: 0 }
  let stukken = 0
  for (const r of records) {
    const s = soortVan(r)
    if (EIGEN.has(s.soort)) continue
    stukken++
    const v = vormVan(r)
    vorm[v]++
    bekend[s.bekend]++
    const zonder = v === "scan" || v === "foto"
    if (s.bekend === "onbekend" || !s.soort) {
      if (v === "tekst") onbekend.metTekst++
      else onbekend.zonderTekst++
      continue
    }
    const p = per.get(s.soort) || { aantal: 0, zonderTekst: 0, gelezen: 0, nietZeker: 0 }
    p.aantal++
    if (zonder) p.zonderTekst++
    if (r.status === "gelezen" && r.wijze === "regel" && r.soort === s.soort) {
      p.gelezen++
      if (Array.isArray(r.letOp) && r.letOp.length > 0) p.nietZeker++
    }
    per.set(s.soort, p)
  }
  const perSoort = [...per.entries()]
    .map(([soort, p]) => ({ soort, naam: STUKSOORT[soort]?.naam || soort, ...p }))
    .sort((a, b) => b.aantal - a.aantal || a.naam.localeCompare(b.naam, "nl"))
  return { stukken, vorm, bekend, perSoort, onbekend }
}
