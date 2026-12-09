// THE CHECKLIST ON A BORROWER: the central page of this part of the portal.
// Read this file first; it says what every other file here does and how the
// data moves. The plan, the sources and the open points are on the wiki page
// Tech/Leningnemer Check. The list itself, in Dutch, for Olivier, is the Claude
// doc "Uitgebreide check op de leningnemer: onderzoek en voorstel".
//
// WHAT IT IS
//   One list per aanvraag with every check on the borrower and the onderpand:
//   124 points in eleven parts (A to K). Every point has one outcome:
//
//     goed            nothing to do
//     let op          a colleague has to look
//     stop            do not go on before a colleague has looked
//     nog niet bekend not known yet
//     n.v.t.          does not apply to this aanvraag
//
//   The portal fills in what it can from data it already holds. The rest is
//   filled in by a colleague. A person decides: the list never approves or
//   rejects an aanvraag and changes nothing in it.
//
//   Think of it as the paper checklist in the front of a dossier, where the
//   portal has already ticked what it could look up itself and wrote the date
//   and the source next to every tick.
//
// THE FILES
//   catalogus.ts  Which checks there are: number, part, name, source, how it
//                 gets its answer, what it costs. GENERATED from the one
//                 source list (checks.py in the wiki work folder). No logic.
//   types.ts      The words: Uitkomst, LogRegel, CheckStand.
//   grenzen.ts    The limits the rules judge by (LTV, age of a valuation).
//   regels.ts     The rules: what the portal can say about a check from the
//                 data it holds. Plain logic, no network.
//   stand.ts      Reads where every check stands from the log, and which
//                 lines to add after the rules ran. Plain logic.
//   server.ts     Reads the data, keeps the log, asks the registers.
//
//   Outside this folder:
//   lib/register-oordeel.ts  What a register answer means (a hit, possible,
//                 a namesake; which hits stop). Shared with the achtergrondcheck.
//   lib/cir.ts, lib/ccbr.ts, lib/sanctions-screen.ts  The three registers.
//   app/api/admin/aanvragen/[id]/checklijst/route.ts  The entrance for the screen.
//   components/admin/checklijst-dialog.tsx  The window in Beheer.
//
// HOW THE DATA MOVES
//
//   the aanvraag ----------------+
//   documents that were read ----+
//   last answer of the registers +--> regels.ts --> an outcome per check
//   last achtergrondcheck -------+                        |
//   other aanvragen (seen before)+                        v
//                                            stand.ts: is it another outcome
//                                            than the last one in the log?
//                                                         |
//                                              yes: one line is added
//                                                         v
//   a colleague: outcome by hand, sign-off --> the log, aanvragen/{id}/checklijst
//                                                         |
//                                                         v
//                                 stand.ts: where every check stands now
//                                                         v
//                                                the window in Beheer
//
// THE DATA THAT IS KEPT
//   One collection under the aanvraag: aanvragen/{id}/checklijst. One document
//   per line. Three kinds of line (types.ts, LogRegel):
//     uitkomst    check, outcome, text, by the system or by a colleague, when
//     aftekening  check, note, who, when
//     registers   what the three registers answered about the persons and the
//                 company of the aanvraag, who asked, when
//   Lines are added and never changed or removed, so the dossier shows what
//   was known when. Deleting the aanvraag deletes its lines
//   (app/api/admin/aanvragen/[id]/route.ts). No other collection is touched.
//
// WHAT COSTS MONEY AND WHAT STARTS BY ITSELF
//   Opening the window runs the rules on data the portal holds. That asks
//   nothing outside the portal and costs nothing.
//   The registers are asked only when a colleague clicks "Registers
//   raadplegen": the sanctions screening (OpenSanctions) costs about 10 cents
//   per name; the insolvency register and the curatele register are free.
//   Nothing here calls the AI and nothing orders at the Kadaster.
//
// WHAT IS NOT BUILT YET (2026-12-09)
//   Part K, monitoring after the loan is made, waits on Olivier's word.
//   The KvK link (step 3), the comparison with the BAG and the energy label
//   (step 4), reading more documents (step 5) and the paid sources (step 6)
//   are the next steps. Their checks are in the list and say "nog niet bekend"
//   until then; a colleague can fill them in by hand.

export { CHECKS, ONDERDELEN } from "@/lib/checks/catalogus"
export { beoordeel, gelijkAan, isBedrijf, type Context, type Eerder } from "@/lib/checks/regels"
export { ACTIEVE_CHECKS, ACTIEVE_ONDERDELEN, LATER, historieVan, laatsteRegisters, nieuweRegels, standVan, totalen } from "@/lib/checks/stand"
export { LTV_GOED_TOT, LTV_MAXIMUM, TAXATIE_MAX_MAANDEN } from "@/lib/checks/grenzen"
export type { CheckDef, CheckStand, LogRegel, Onderdeel, Oordeel, RegisterSubject, Totalen, Uitkomst, Wijze } from "@/lib/checks/types"
