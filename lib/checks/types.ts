// The words of the checklist. See lib/checks/index.ts for how the parts fit.

import type { SanctionsScreenResult } from "@/lib/sanctions-screen"
import type { CcbrResult } from "@/lib/ccbr"
import type { CirResult } from "@/lib/cir"

/** How a check gets its answer. */
export type Wijze = "automatisch" | "stuk" | "regel" | "ai" | "handmatig"

export interface Onderdeel {
  letter: string
  naam: string
}

/** One check of the catalogue (lib/checks/catalogus.ts). */
export interface CheckDef {
  nr: number
  onderdeel: string
  naam: string
  bron: string
  wijze: Wijze
  kosten: string
}

// "goed": nothing to do. "let_op": a colleague has to look. "stop": do not go
// on before a colleague has looked. "onbekend": not known yet. "nvt": does
// not apply to this aanvraag (a company check for a private applicant).
export type Uitkomst = "goed" | "let_op" | "stop" | "onbekend" | "nvt"

export const UITKOMSTEN: Uitkomst[] = ["goed", "let_op", "stop", "onbekend", "nvt"]

/** What a rule says about one check. */
export interface Oordeel {
  uitkomst: Uitkomst
  tekst: string
}

/**
 * One line of the log of an aanvraag (aanvragen/{id}/checklijst). Lines are
 * added and never changed, so the dossier shows what was known when.
 *
 *   uitkomst    the outcome of a check: by the system (a rule or a register)
 *               or by a colleague ("hand")
 *   aftekening  a colleague has looked at the outcome of a check and signs it
 *               off with a note
 *   registers   the answers of the three registers for the subjects of the
 *               aanvraag, as they were at that moment
 */
export type LogRegel =
  | { soort: "uitkomst"; check: number; uitkomst: Uitkomst; tekst: string; bron: "systeem" | "hand"; door: string; op: number }
  | { soort: "aftekening"; check: number; tekst: string; door: string; op: number }
  | { soort: "registers"; subjecten: RegisterSubject[]; door: string; op: number }

/** What the registers answered about one person or company. */
export interface RegisterSubject {
  naam: string
  type: "natural_person" | "legal_entity"
  dob?: string
  // What the search went on, when a colleague had it apart: the surname of a
  // person, the KvK number of a company. Kept so the next time starts from
  // the same list (server.ts, teRaadplegen).
  achternaam?: string
  kvkNummer?: string
  sancties: { result: SanctionsScreenResult | null; error: string | null }
  /** Null for a company: only a person can be under curatele or bewind. */
  curatele: { result: CcbrResult | null; error: string | null } | null
  insolventie: { result: CirResult | null; error: string | null }
}

/** Where one check stands now, for the screen. */
export interface CheckStand extends CheckDef {
  uitkomst: Uitkomst
  tekst: string
  /** Who gave the outcome: a rule or a register, a colleague, or nobody yet. */
  van: "systeem" | "hand" | null
  door: string
  op: number | null
  /** The sign-off of this outcome, when a colleague gave one after it. */
  afgetekend: { door: string; op: number; tekst: string } | null
  /** Asks for a colleague: let op or stop, and not signed off. */
  open: boolean
  /** How many lines the log holds for this check. */
  regels: number
}

/**
 * A person or company the registers are asked about, as the screen shows it
 * before the click and gives it back. A colleague can correct the list: a
 * first name in full, a missing date of birth, a company that is not in the
 * aanvraag.
 */
export interface TeRaadplegen {
  type: "natural_person" | "legal_entity"
  /** The full name of the person, or the name of the company. */
  naam: string
  /** A person only. */
  voornaam: string
  achternaam: string
  geboortedatum: string
  /** A company only. */
  kvkNummer: string
}

/**
 * Where the list stands, for the card of the aanvraag (the field
 * checklijstStand on the aanvraag): the warnings nobody signed off yet, and
 * how many points are not known. The one thing the checklist writes outside
 * its own log.
 */
export interface KaartStand {
  stop: number
  letOp: number
  onbekend: number
  op: number
}

/** The sources of the list: what was fetched when. Shown on top of the window. */
export interface Bronnen {
  /** The documents in the dossier folder ("Gegevens extraheren", lib/dossier-uitlezen.ts). */
  stukken: { map: boolean; status: string | null; gelezenOp: number | null; aantal: number; over: number; fout: string | null }
  /** The paid products that were ordered at the Kadaster for this aanvraag. */
  kadaster: { producten: number; laatst: number | null }
  /** The last achtergrondcheck kept on the aanvraag, when there is one. */
  achtergrondcheck: { op: number | null; zonderAi: boolean } | null
}

export interface Totalen {
  goed: number
  let_op: number
  stop: number
  onbekend: number
  nvt: number
  /** Let op and stop that nobody signed off. */
  open: number
}
