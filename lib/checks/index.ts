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
// THE ONE STARTING POINT (2026-12-09)
//   The list is where checking an aanvraag starts and ends. The card of an
//   aanvraag has one button for it. On top of the window stand the sources,
//   each with one button and the date it was last fetched:
//
//     Registers  sanctions list, curatele, insolvency. Asked from here, about
//                the persons and the company a colleague sees and can correct
//                before the click. One run asks each register once per name;
//                the list and the report both rest on that run.
//     Stukken    the documents in the dossier folder. Reading is started from
//                here (app/api/admin/trigger-analysis) and followed until it
//                is done; the window with what was read opens from here.
//                How one document is measured, recognised and read is at the
//                top of lib/dossier-uitlezen.ts. A jaarrekening with text is
//                read by rule (lib/jaarrekening-lezen.ts): its figures fill
//                checks 61 to 63. Figures the rule was not sure of are shown
//                and not judged.
//     Kadaster   opens the window of the Kadaster. Nothing is ordered from
//                the list: every order keeps its own click in that window.
//     Later      the KvK and the search on the internet.
//
//   What a source brings fills every point that rests on it: after the
//   registers answered and after the documents were read, the rules run again.
//   The report is the list itself as a pdf (lib/generators/checklijst-pdf.tsx).
//   Before this, the card had a window "Checks uitvoeren", a separate
//   achtergrondcheck and buttons to look at each result; the registers could
//   be asked, and paid, in two places. Beheer > Checks stays for checking
//   somebody without an aanvraag.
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
//   server.ts     Reads the data, keeps the log, asks the registers, says
//                 what was fetched when (the sources) and keeps the state for
//                 the card.
//
//   Outside this folder:
//   lib/register-oordeel.ts  What a register answer means (a hit, possible,
//                 a namesake; which hits stop). Shared with the achtergrondcheck.
//   lib/cir.ts, lib/ccbr.ts, lib/sanctions-screen.ts  The three registers.
//   app/api/admin/aanvragen/[id]/checklijst/route.ts  The entrance for the screen.
//   components/admin/checklijst-dialog.tsx  The window in Beheer, with the sources.
//   lib/generators/checklijst-pdf.tsx  The report: the list as a pdf.
//   app/api/admin/trigger-analysis/route.ts  Reading the documents; brings the
//                 list up to date when a run is done.
//   components/admin/admin-aanvragen.tsx  The card: the button, with the
//                 warnings nobody signed off yet.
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
//                                                         |
//                              +--------------------------+------------------+
//                              v                          v                  v
//                    the window in Beheer        the report (pdf)   checklijstStand
//                                                                   on the aanvraag,
//                                                                   for the card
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
//   One field on the aanvraag itself: checklijstStand { stop, letOp, onbekend,
//   op }, the warnings nobody signed off and when that last changed. It is
//   written only when it changes, and only for the card: the list never reads
//   it back as a fact. Partner offices never get it: what they see of an
//   aanvraag is a fixed list of fields (app/api/aanvragen/route.ts).
//   The sources are not kept by the list: they are read where they live (the
//   fields the reading of documents keeps on the aanvraag, the products under
//   aanvragen/{id}/kadaster_producten, the earlier achtergrondcheck).
//
// WHAT COSTS MONEY AND WHAT STARTS BY ITSELF
//   Opening the window runs the rules on data the portal holds. That asks
//   nothing outside the portal and costs nothing.
//   The registers are asked only when a colleague clicks "Registers
//   raadplegen" and then confirms the list of names: the sanctions screening
//   (OpenSanctions) costs about 10 cents per name; the insolvency register
//   and the curatele register are free. At most ten names in one go.
//   Reading the documents starts on a click; when the run is done the rules
//   run again by themselves (free).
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
export type { Bronnen, CheckDef, CheckStand, KaartStand, LogRegel, Onderdeel, Oordeel, RegisterSubject, TeRaadplegen, Totalen, Uitkomst, Wijze } from "@/lib/checks/types"
