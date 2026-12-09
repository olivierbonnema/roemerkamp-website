// How the outcome of the sanctions screening is said on the screen and in the
// pdf. One place, so the Checks screen, the report of an achtergrondcheck and
// its pdf use the same words. Plain text logic, safe for the browser.

export interface SanctieVlaggen {
  hasSanctionTopic?: boolean
  hasWantedTopic?: boolean
  hasPepTopic?: boolean
  hasRcaTopic?: boolean
  hasRegulatoryTopic?: boolean
  /** How many candidates the list gave. */
  candidates?: number
}

const opsomming = (delen: string[]) => (delen.length <= 1 ? delen.join("") : `${delen.slice(0, -1).join(", ")} en ${delen[delen.length - 1]}`)

/**
 * The outcome in one line, without a capital and without a full stop, and
 * whether it is something to look at. A candidate on a list is not yet the
 * same person: the report and the checklist say how sure the match is.
 */
export function sanctieUitkomst(s: SanctieVlaggen): { tekst: string; geraakt: boolean } {
  const zwaar: string[] = []
  if (s.hasSanctionTopic) zwaar.push("treffer op een sanctielijst")
  if (s.hasWantedTopic) zwaar.push("treffer op een opsporingslijst")
  const verder: string[] = []
  if (s.hasPepTopic) verder.push("een politiek prominent persoon")
  if (s.hasRcaTopic) verder.push("familie of een naaste relatie van een politiek prominent persoon")
  if (s.hasRegulatoryTopic) verder.push("een maatregel of waarschuwing van een toezichthouder")

  if (zwaar.length) return { tekst: opsomming(zwaar) + (verder.length ? `; ook ${opsomming(verder)}` : ""), geraakt: true }
  if (verder.length) return { tekst: `geen sanctietreffer, wel ${opsomming(verder)}`, geraakt: true }
  const n = s.candidates || 0
  return { tekst: n ? `${n} mogelijke naamgeno${n === 1 ? "ot" : "ten"}, geen sanctietreffer` : "geen treffer", geraakt: false }
}
