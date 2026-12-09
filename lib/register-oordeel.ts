// What the three registers say about a subject, decided in code.
//
// The registers (OpenSanctions, the curatele register and the insolvency
// register) answer with facts. Until 2026-12-09 the verdict on those facts was
// left to the AI: it read them in its prompt and set the stop signal itself.
// A stop signal that rests on a register hit must not depend on a model, so
// the rules are written out here. They are the rules the prompt already gave
// the model (lib/reputation-scan.ts, lib/cir.ts, lib/sanctions-screen.ts).
//
// Used by the achtergrondcheck (the stop signal) and by the checklist
// (lib/checks/regels.ts). Plain logic, no network, no database: safe to test
// and safe for the browser.

import type { SanctionsCandidate, SanctionsScreenResult, TopicSoort } from "@/lib/sanctions-screen"
import { topicSoorten } from "@/lib/sanctions-screen"
import type { CcbrResult } from "@/lib/ccbr"
import type { CirPublicatie, CirResult } from "@/lib/cir"

/* ---------- dates of birth ---------- */

// "12-04-1975", "1975-04-12", "12/04/1975": as 1975-04-12. "" when it is none.
export function isoDatum(raw: string | undefined): string {
  const t = (raw || "").trim()
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(t)
  if (iso) return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`
  const nl = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/.exec(t)
  return nl ? `${nl[3]}-${nl[2].padStart(2, "0")}-${nl[1].padStart(2, "0")}` : ""
}

/**
 * Whether the date of birth we hold fits the dates a list gives for a
 * candidate. "ja": the full date is the same. "jaar": the list only has a year
 * or a month and that fits. "nee": the list has dates and none fits.
 * "onbekend": we have no date or the list has none.
 */
export function geboortedatumPast(ons: string | undefined, kandidaat: string[]): "ja" | "jaar" | "nee" | "onbekend" {
  const eigen = isoDatum(ons)
  const lijst = kandidaat.map((d) => d.trim()).filter(Boolean)
  if (!eigen || lijst.length === 0) return "onbekend"
  if (lijst.some((d) => d.slice(0, 10) === eigen)) return "ja"
  if (lijst.some((d) => d.length < 10 && eigen.startsWith(d))) return "jaar"
  return "nee"
}

/* ---------- sanctions, PEP and the other lists ---------- */

// "treffer": the list's own match and the same date of birth.
// "mogelijk": a strong likeness of the name that nothing contradicts.
// "zwak": a weak likeness of the name, nothing to check it against.
export type Niveau = "treffer" | "mogelijk" | "zwak"

export interface LijstOordeel {
  soort: TopicSoort
  niveau: Niveau
  /** The candidates of this level, as "Name (score 0,92)". */
  namen: string[]
}

const NIVEAUS: Niveau[] = ["treffer", "mogelijk", "zwak"]

function niveauVan(c: SanctionsCandidate, subject: { type: string; dob?: string }): Niveau | null {
  const sterk = c.match || c.score >= 0.7
  if (subject.type === "legal_entity") return sterk ? "mogelijk" : "zwak"
  const datum = geboortedatumPast(subject.dob, c.birthDates)
  // Another date of birth: somebody else with a name like it.
  if (datum === "nee") return null
  if (datum === "ja" && c.match) return "treffer"
  if (sterk || datum === "ja" || datum === "jaar") return "mogelijk"
  return "zwak"
}

const naamMetScore = (c: SanctionsCandidate) => `${c.name || "naam onbekend"} (score ${c.score.toFixed(2).replace(".", ",")})`

/**
 * Per kind of list the strongest level found, and how many candidates fell
 * away because their date of birth is another one.
 */
export function sanctieOordeel(subject: { type: string; dob?: string }, result: SanctionsScreenResult): { oordelen: LijstOordeel[]; naamgenoten: number } {
  const perSoort = new Map<TopicSoort, Map<Niveau, string[]>>()
  let naamgenoten = 0
  for (const c of result.candidates) {
    const soorten = topicSoorten(c.topics)
    if (soorten.length === 0) continue
    const niveau = niveauVan(c, subject)
    if (!niveau) { naamgenoten += 1; continue }
    for (const soort of soorten) {
      const m = perSoort.get(soort) ?? new Map<Niveau, string[]>()
      m.set(niveau, [...(m.get(niveau) ?? []), naamMetScore(c)])
      perSoort.set(soort, m)
    }
  }
  const oordelen: LijstOordeel[] = []
  for (const [soort, m] of perSoort) {
    const niveau = NIVEAUS.find((n) => m.has(n))!
    oordelen.push({ soort, niveau, namen: m.get(niveau)!.slice(0, 5) })
  }
  return { oordelen, naamgenoten }
}

/* ---------- insolvency ---------- */

/** The cases that are not known to have ended. */
export function lopendeZaken(result: CirResult): CirPublicatie[] {
  return result.publicaties.filter((p) => p.actief !== false)
}

// A search on a KvK number or on surname with date of birth is exact. A search
// on a company name or on an address can return somebody else.
export function zoekwijzeExact(result: CirResult): boolean {
  return result.query.op === "kvk" || (!!result.query.geboortedatum && !!result.query.achternaam)
}

/* ---------- the stop signal ---------- */

export interface RegisterStop {
  bron: "sancties" | "curatele" | "insolventie"
  /** One Dutch sentence for the report. */
  reden: string
}

export interface Registers {
  sancties: SanctionsScreenResult | null
  curatele: CcbrResult | null
  insolventie: CirResult | null
}

/**
 * What in the registers stops this subject. The same three cases the prompt
 * of the scan names: a sanctions hit that is confirmed on the date of birth, a
 * running curatele, and a running bankruptcy found with an exact search.
 * Everything else (a possible namesake, a bewind, a schuldsanering, an ended
 * bankruptcy) is reported with its weight and does not stop by itself.
 */
export function registerStops(subject: { type: string; dob?: string }, r: Registers): RegisterStop[] {
  const stops: RegisterStop[] = []

  if (r.sancties) {
    const treffer = sanctieOordeel(subject, r.sancties).oordelen.find((o) => o.soort === "sanctie" && o.niveau === "treffer")
    if (treffer) stops.push({ bron: "sancties", reden: `Treffer op een sanctielijst, naam en geboortedatum komen overeen: ${treffer.namen.join(", ")}.` })
  }

  if (r.curatele) {
    const curatele = r.curatele.treffers.find((t) => t.volledigeMatch && t.actief === true && /curatele/i.test(t.soortRegister))
    if (curatele) stops.push({ bron: "curatele", reden: "Staat onder curatele volgens het Centraal Curatele- en Bewindregister en kan niet zelf geldig tekenen." })
  }

  if (r.insolventie && zoekwijzeExact(r.insolventie)) {
    const failliet = r.insolventie.publicaties.find((p) => p.actief === true && p.soort === "Faillissement")
    if (failliet) {
      const waar = [failliet.publicatienummer, failliet.rechtbank].filter(Boolean).join(", ")
      stops.push({ bron: "insolventie", reden: `Lopend faillissement volgens het Centraal Insolventieregister${waar ? ` (${waar})` : ""}.` })
    }
  }

  return stops
}

/**
 * Lays the stops of the registers over the result of the scan: the stop signal
 * is set, the reasons go first in the list of findings, and they are kept with
 * the result as `registerStops` so the dossier shows the signal came from a
 * register and not from the model. A result without stops is returned as it is.
 */
export function pasStopsToe(result: Record<string, unknown>, stops: RegisterStop[]): Record<string, unknown> {
  if (stops.length === 0) return result
  const bestaand = Array.isArray(result.topFindings) ? (result.topFindings as unknown[]) : []
  const eigen = stops.map((s) => ({ severity: "CRITICAL", summary: s.reden, source: BRON_NAAM[s.bron] }))
  const hits = typeof result.adverseHits === "number" && Number.isFinite(result.adverseHits) ? result.adverseHits : 0
  return {
    ...result,
    killSignal: true,
    scanStatus: "ADVERSE_FOUND",
    adverseHits: Math.max(hits, stops.length),
    topFindings: [...eigen, ...bestaand],
    registerStops: stops,
  }
}

const BRON_NAAM: Record<RegisterStop["bron"], string> = {
  sancties: "OpenSanctions",
  curatele: "Centraal Curatele- en Bewindregister",
  insolventie: "Centraal Insolventieregister",
}
