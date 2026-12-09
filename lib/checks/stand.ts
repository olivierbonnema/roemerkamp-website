// Where every check of an aanvraag stands, worked out from its log. Plain
// logic, no network and no database.
//
// The log (aanvragen/{id}/checklijst) only grows. What stands now is read
// from it by these rules:
//
//   1. A warning of the system (let op or stop) stands until the system itself
//      says something else. A colleague cannot take it away, only sign it off
//      with a note. The colour stays, so the dossier keeps showing what was
//      found.
//   2. Where the system has no warning, the outcome a colleague gave by hand
//      stands: always when it is a warning itself, and otherwise when it is
//      newer than what the system said or the system does not know.
//   3. A sign-off counts for the outcome it was given for. When the outcome
//      changes afterwards, the sign-off no longer counts and the check is
//      open again.

import { CHECKS, ONDERDELEN } from "@/lib/checks/catalogus"
import type { CheckDef, CheckStand, LogRegel, Oordeel, Totalen, Wijze } from "@/lib/checks/types"

// Part K, monitoring after the loan is made, waits (Olivier, 2026-12-09:
// "wacht met K. Dat wordt later relevant"). It stays in the catalogue so the
// numbers keep matching the document; it is not shown and not judged.
export const LATER = new Set(["K"])
export const ACTIEVE_CHECKS: CheckDef[] = CHECKS.filter((c) => !LATER.has(c.onderdeel))
export const ACTIEVE_ONDERDELEN = ONDERDELEN.filter((o) => !LATER.has(o.letter))

// What a check says before anybody or anything gave an outcome.
const NOG_NIET: Record<Wijze, string> = {
  automatisch: "Nog niet bekend. Deze controle wordt nog aangesloten; tot dan vul je de uitkomst zelf in.",
  stuk: "Nog niet bekend. Beoordeel het stuk en vul de uitkomst in.",
  regel: "Nog niet bekend. De gegevens voor deze vergelijking zijn er nog niet.",
  ai: "Nog niet bekend. Dit komt uit de achtergrondcheck met zoekopdrachten op internet.",
  handmatig: "Nog niet bekend. Controleer dit zelf en vul de uitkomst in.",
}

type UitkomstRegel = Extract<LogRegel, { soort: "uitkomst" }>
type Aftekening = Extract<LogRegel, { soort: "aftekening" }>
type RegisterRegel = Extract<LogRegel, { soort: "registers" }>

const isWaarschuwing = (r: UitkomstRegel | undefined) => !!r && (r.uitkomst === "let_op" || r.uitkomst === "stop")

/** The log in the order it was written. */
export function opVolgorde(log: LogRegel[]): LogRegel[] {
  return log.map((r, i) => ({ r, i })).sort((a, b) => a.r.op - b.r.op || a.i - b.i).map((x) => x.r)
}

/** The outcome that stands for one check, by the three rules above. */
function geldend(systeem: UitkomstRegel | undefined, hand: UitkomstRegel | undefined): UitkomstRegel | undefined {
  if (isWaarschuwing(systeem)) return systeem
  if (hand) {
    if (isWaarschuwing(hand)) return hand
    if (!systeem || systeem.uitkomst === "onbekend" || hand.op >= systeem.op) return hand
  }
  return systeem
}

/** Every check of parts A to J as it stands now. */
export function standVan(log: LogRegel[]): CheckStand[] {
  const geordend = opVolgorde(log)
  return ACTIEVE_CHECKS.map((def) => {
    let systeem: UitkomstRegel | undefined
    let hand: UitkomstRegel | undefined
    let aftekening: Aftekening | undefined
    let regels = 0
    for (const r of geordend) {
      if (r.soort === "registers" || r.check !== def.nr) continue
      regels += 1
      if (r.soort === "aftekening") aftekening = r
      else if (r.bron === "systeem") systeem = r
      else hand = r
    }
    const nu = geldend(systeem, hand)
    const afgetekend = nu && isWaarschuwing(nu) && aftekening && aftekening.op >= nu.op
      ? { door: aftekening.door, op: aftekening.op, tekst: aftekening.tekst }
      : null
    return {
      ...def,
      uitkomst: nu?.uitkomst ?? "onbekend",
      tekst: nu?.tekst || NOG_NIET[def.wijze],
      van: nu ? nu.bron : null,
      door: nu?.door ?? "",
      op: nu?.op ?? null,
      afgetekend,
      open: isWaarschuwing(nu) && !afgetekend,
      regels,
    }
  })
}

/**
 * The lines to add after the rules ran: one for every check whose outcome or
 * text is another than the last the system wrote. Nothing changed, nothing
 * written, so opening the list again and again does not fill the log.
 */
export function nieuweRegels(oordelen: Map<number, Oordeel>, log: LogRegel[], nu: number): LogRegel[] {
  const laatste = new Map<number, UitkomstRegel>()
  for (const r of opVolgorde(log)) if (r.soort === "uitkomst" && r.bron === "systeem") laatste.set(r.check, r)
  const erbij: LogRegel[] = []
  for (const def of ACTIEVE_CHECKS) {
    const o = oordelen.get(def.nr)
    const vorig = laatste.get(def.nr)
    if (o) {
      if (!vorig || vorig.uitkomst !== o.uitkomst || vorig.tekst !== o.tekst) {
        erbij.push({ soort: "uitkomst", check: def.nr, uitkomst: o.uitkomst, tekst: o.tekst, bron: "systeem", door: "systeem", op: nu })
      }
    } else if (vorig && vorig.uitkomst !== "onbekend") {
      // The system said something before and has nothing to go on now.
      erbij.push({ soort: "uitkomst", check: def.nr, uitkomst: "onbekend", tekst: "Met de gegevens die er nu zijn is dit niet meer te beoordelen.", bron: "systeem", door: "systeem", op: nu })
    }
  }
  return erbij
}

export function totalen(stand: CheckStand[]): Totalen {
  const t: Totalen = { goed: 0, let_op: 0, stop: 0, onbekend: 0, nvt: 0, open: 0 }
  for (const c of stand) {
    t[c.uitkomst] += 1
    if (c.open) t.open += 1
  }
  return t
}

/** The last answers of the registers in the log, or null. */
export function laatsteRegisters(log: LogRegel[]): RegisterRegel | null {
  let laatste: RegisterRegel | null = null
  for (const r of opVolgorde(log)) if (r.soort === "registers") laatste = r
  return laatste
}

/** The lines of one check, oldest first, for the history on the screen. */
export function historieVan(log: LogRegel[], check: number): Exclude<LogRegel, RegisterRegel>[] {
  return opVolgorde(log).filter((r): r is Exclude<LogRegel, RegisterRegel> => r.soort !== "registers" && r.check === check)
}
