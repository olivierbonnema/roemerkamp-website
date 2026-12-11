// The checklist on a borrower: the rules, how the current state is read from
// the log, and the route, against the in-memory database. No request leaves
// this test. Every name, date, address and number is made up.
//
// Run from the repo root:
//   npx tsx --tsconfig test/dossier/tsconfig.json test/checks/checklijst.test.ts
//
// What is guarded here:
//   1. A rule only says what the data shows, and says "nog niet bekend" with
//      the reason when the data is not there.
//   2. A register hit is a stop or a "let op" by fixed rules; a namesake with
//      another date of birth is not a finding.
//   3. A warning of the system cannot be replaced by hand, only signed off,
//      and a sign-off no longer counts when the outcome changes.
//   4. Opening the list again writes nothing when nothing changed.
//   5. The registers are asked only by their own action, once per name, and
//      about the list a colleague corrected when there is one. A list that
//      cannot be read asks nothing.
//   6. On the aanvraag itself the checklist keeps one field, the state for
//      the card, and only when it changed. Reading never writes.
//   7. The sources say what was fetched when: the documents, the Kadaster,
//      an earlier achtergrondcheck.
//   8. Part K is not in the list.
import "../concepten/harness/setup"
import { fakeDb } from "../concepten/harness/fake-firestore"
import { activity } from "../concepten/harness/stubs/activity-log"
import { beoordeel, gelijkAan, type Context } from "../../lib/checks/regels"
import { nieuweRegels, standVan, totalen } from "../../lib/checks/stand"
import type { LogRegel, RegisterSubject, Uitkomst } from "../../lib/checks/types"
import type { StukRecord } from "../../lib/dossier-uitlezen"
import { GET, POST } from "../../app/api/admin/aanvragen/[id]/checklijst/route"
import { DELETE as verwijderAanvraag } from "../../app/api/admin/aanvragen/[id]/route"

let fails = 0
const ok = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${extra ? ": " + extra : ""}`); if (!cond) fails++
}

const NU = Date.parse("2026-12-09T11:00:00Z")
const alleTeksten: string[] = []

const particulier = { aanvragerType: "Particulier", naam: "Bas van der Meer", voornaam: "Bas", achternaam: "van der Meer", geboortedatum: "1975-04-12", adres: "Dorpsstraat 1, 1234 AB Voorbeeldstad", leningBedrag: "400000", objects: [{ adres: "Kerklaan 5", postcode: "1234 CD", plaats: "Voorbeeldstad", waarde: "1000000" }] }
const zakelijk = { ...particulier, aanvragerType: "BV", bedrijfsnaam: "Voorbeeld Vastgoed B.V.", kvkNummer: "12345678" }

function oordeel(deel: Partial<Context>) {
  const uit = beoordeel({ nu: NU, aanvraag: particulier, stukken: [], registers: null, eerder: [], ...deel })
  for (const o of uit.values()) alleTeksten.push(o.tekst)
  return uit
}
const is = (m: Map<number, { uitkomst: Uitkomst; tekst: string }>, nr: number, u: Uitkomst, bevat = "") =>
  m.get(nr)?.uitkomst === u && (!bevat || (m.get(nr)?.tekst || "").includes(bevat))
const toon = (m: Map<number, { uitkomst: Uitkomst; tekst: string }>, nr: number) => JSON.stringify(m.get(nr) ?? null)

const stuk = (soort: string, velden: Record<string, unknown>, extra: Partial<StukRecord> = {}): StukRecord =>
  ({ itemId: `id-${soort}-${Math.random()}`, naam: `${soort}.pdf`, grootte: 1, versie: 2, status: "gelezen", soort, velden, gelezenOp: NU, ...extra } as StukRecord)

const schoon = { checked: true as const, query: { name: "x", schema: "Person" }, hasMatch: false, hasSanctionTopic: false, hasPepTopic: false, hasRcaTopic: false, hasWantedTopic: false, hasRegulatoryTopic: false, candidates: [], checkedAt: "2026-12-09T10:00:00.000Z" }
const kandidaat = (o: Partial<{ name: string; score: number; match: boolean; topics: string[]; birthDates: string[] }>) =>
  ({ name: o.name ?? "Bas van der Meer", score: o.score ?? 0.95, match: o.match ?? true, schema: "Person", topics: o.topics ?? ["sanction"], datasets: [], birthDates: o.birthDates ?? ["1975-04-12"], countries: [], url: "" })
const curateleLeeg = { checked: true as const, query: { achternaam: "Meer", voorvoegsel: "van der", geboortedatum: "1975-04-12" }, treffers: [], actieveRegistratie: false, checkedAt: "" }
const cirLeeg = (query: Record<string, string>) => ({ checked: true as const, query, publicaties: [], actieveInsolventie: false, checkedAt: "", onbekendeVelden: [] })
const zaak = (soort: string, actief: boolean | null) => ({ soort, status: "", rechtbank: "Rechtbank Voorbeeld", publicatienummer: "F.01/26/9", naam: "x", geboortedatum: "", actief, curatorOfBewindvoerder: "" })
const OP_PERSOON = { achternaam: "Meer", voorvoegsel: "van der", geboortedatum: "1975-04-12" }

const persoon = (deel: Partial<RegisterSubject> = {}): RegisterSubject => ({
  naam: "Bas van der Meer", type: "natural_person", dob: "1975-04-12",
  sancties: { result: schoon, error: null }, curatele: { result: curateleLeeg, error: null }, insolventie: { result: cirLeeg(OP_PERSOON), error: null }, ...deel,
})
const bedrijf = (deel: Partial<RegisterSubject> = {}): RegisterSubject => ({
  naam: "Voorbeeld Vastgoed B.V.", type: "legal_entity",
  sancties: { result: { ...schoon, query: { name: "x", schema: "Company" } }, error: null }, curatele: null, insolventie: { result: cirLeeg({ op: "kvk", kvkNummer: "12345678" }), error: null }, ...deel,
})
const reg = (...subjecten: RegisterSubject[]) => ({ subjecten, op: NU })

async function main() {
  /* ---------- the aanvraag itself ---------- */
  let m = oordeel({})
  ok("a complete private aanvraag: name, date and address are good", is(m, 1, "goed"), toon(m, 1))
  ok("the company checks do not apply to a private applicant", [11, 17, 27, 30, 39, 44].every((nr) => is(m, nr, "nvt")))
  ok("the figures and the payslip check stay open for a private applicant", !m.has(61) && !m.has(113))
  ok("without the registers the register checks say why they are unknown", is(m, 6, "onbekend", "nog niet geraadpleegd") && is(m, 28, "onbekend") && is(m, 38, "onbekend"))
  ok("not seen before is good", is(m, 114, "goed"))
  m = oordeel({ aanvraag: { ...particulier, geboortedatum: "", adres: "Dorpsstraat" } })
  ok("a missing date of birth and house number are named", is(m, 1, "let_op", "geboortedatum") && is(m, 1, "let_op", "huisnummer"), toon(m, 1))
  m = oordeel({ aanvraag: { ...particulier, geboortedatum: "2015-01-01" } })
  ok("an applicant under 18 is named", is(m, 1, "let_op", "jonger dan 18"))
  m = oordeel({ aanvraag: { ...zakelijk, kvkNummer: "1234" } })
  ok("a KvK number that is not 8 digits is named", is(m, 1, "let_op", "KvK-nummer"))
  ok("for a company the checks on directors say what was and was not done", is(m, 31, "onbekend", "vertegenwoordigers") && is(m, 44, "onbekend"))
  ok("the company checks apply to a company", !is(m, 11, "nvt"))

  /* ---------- the registers ---------- */
  m = oordeel({ aanvraag: zakelijk, registers: reg(bedrijf(), persoon()) })
  ok("clean registers are good, with the day they were asked", [6, 7, 28, 29, 30, 38, 39, 40, 41, 42, 43].every((nr) => is(m, nr, "goed")) && is(m, 28, "goed", "9 december 2026"), [6, 7, 28, 29, 30, 38, 39, 40, 41, 42, 43].filter((nr) => !is(m, nr, "goed")).map((nr) => `${nr}:${toon(m, nr)}`).join(" "))

  m = oordeel({ registers: reg(persoon({ sancties: { result: { ...schoon, candidates: [kandidaat({})] }, error: null } })) })
  ok("a sanctions hit with the same date of birth stops", is(m, 38, "stop", "komen overeen"), toon(m, 38))
  m = oordeel({ registers: reg(persoon({ sancties: { result: { ...schoon, candidates: [kandidaat({ birthDates: [] })] }, error: null } })) })
  ok("a possible sanctions hit stops until a colleague has looked", is(m, 38, "stop", "mogelijke treffer"), toon(m, 38))
  m = oordeel({ registers: reg(persoon({ sancties: { result: { ...schoon, candidates: [kandidaat({ birthDates: [], match: false, score: 0.55 })] }, error: null } })) })
  ok("a weak likeness of a name is a let op", is(m, 38, "let_op"), toon(m, 38))
  m = oordeel({ registers: reg(persoon({ sancties: { result: { ...schoon, candidates: [kandidaat({ birthDates: ["1950-01-01"] })] }, error: null } })) })
  ok("a namesake with another date of birth is no finding and is mentioned", is(m, 38, "goed", "naamgenoot"), toon(m, 38))
  m = oordeel({ registers: reg(persoon({ sancties: { result: { ...schoon, candidates: [kandidaat({ topics: ["role.pep"] }), kandidaat({ topics: ["wanted"], birthDates: [] }), kandidaat({ topics: ["reg.warn"] }), kandidaat({ topics: ["role.rca"] })] }, error: null } })) })
  ok("a PEP is a let op, not a stop", is(m, 40, "let_op") && is(m, 38, "goed"))
  ok("a relative of a PEP, a wanted list and a regulator each have their own check", is(m, 41, "let_op") && is(m, 42, "stop") && is(m, 43, "let_op"))
  m = oordeel({ registers: reg(persoon({ sancties: { result: null, error: "OpenSanctions gaf HTTP 500 terug." } })) })
  ok("a screening that failed is unknown with the reason", is(m, 38, "onbekend", "HTTP 500"))

  const kaart = (soortRegister: string, actief: boolean | undefined, datumEinde = "") => ({ result: { ...curateleLeeg, treffers: [{ soortRegister, volledigeMatch: true, naam: "x", geboortedatum: "1975-04-12", aanduiding: "a", actief, datumEinde }] }, error: null })
  m = oordeel({ registers: reg(persoon({ curatele: kaart("curatele", true) })) })
  ok("a running curatele stops, a bewind is another check", is(m, 6, "stop", "curatele") && is(m, 7, "goed"))
  m = oordeel({ registers: reg(persoon({ curatele: kaart("bewind", true) })) })
  ok("a running bewind is a let op: the bewindvoerder signs too", is(m, 7, "let_op", "bewindvoerder") && is(m, 6, "goed"))
  m = oordeel({ registers: reg(persoon({ curatele: kaart("curatele", false, "2020-03-01") })) })
  ok("an ended curatele is a let op with the date", is(m, 6, "let_op", "1-3-2020"), toon(m, 6))
  m = oordeel({ registers: reg(persoon({ dob: undefined, curatele: { result: null, error: "Geen geboortedatum in de aanvraag." }, insolventie: { result: null, error: "Geen geboortedatum in de aanvraag." } })) })
  ok("a person who could not be searched is unknown, never good", is(m, 6, "onbekend", "geboortedatum") && is(m, 28, "onbekend", "geboortedatum"))

  m = oordeel({ registers: reg(persoon({ insolventie: { result: { ...cirLeeg(OP_PERSOON), publicaties: [zaak("Faillissement", true)], actieveInsolventie: true }, error: null } })) })
  ok("a running bankruptcy of a person stops", is(m, 28, "stop", "F.01/26/9") && is(m, 29, "goed"))
  m = oordeel({ registers: reg(persoon({ insolventie: { result: { ...cirLeeg(OP_PERSOON), publicaties: [zaak("Schuldsanering", true)], actieveInsolventie: true }, error: null } })) })
  ok("a running schuldsanering stops under its own check", is(m, 29, "stop") && is(m, 28, "goed"))
  m = oordeel({ registers: reg(persoon({ insolventie: { result: { ...cirLeeg(OP_PERSOON), publicaties: [zaak("Faillissement", null)], actieveInsolventie: true }, error: null } })) })
  ok("a bankruptcy of unknown status stops and says so", is(m, 28, "stop", "niet vast te stellen"))
  m = oordeel({ registers: reg(persoon({ insolventie: { result: { ...cirLeeg(OP_PERSOON), publicaties: [zaak("Faillissement", false)] }, error: null } })) })
  ok("an ended bankruptcy is a let op", is(m, 28, "let_op", "geëindigd"))
  m = oordeel({ aanvraag: zakelijk, registers: reg(bedrijf({ insolventie: { result: { ...cirLeeg({ op: "kvk", kvkNummer: "12345678" }), publicaties: [zaak("Faillissement", true)], actieveInsolventie: true }, error: null } }), persoon()) })
  ok("a running bankruptcy of the company found on its KvK number stops", is(m, 30, "stop"))
  m = oordeel({ aanvraag: zakelijk, registers: reg(bedrijf({ insolventie: { result: { ...cirLeeg({ op: "naam", naam: "x" }), publicaties: [zaak("Faillissement", true)], actieveInsolventie: true }, error: null } }), persoon()) })
  ok("found on the name of the company is a let op: is it the same company", is(m, 30, "let_op", "op naam gezocht"), toon(m, 30))
  m = oordeel({ aanvraag: zakelijk, registers: reg(bedrijf({ insolventie: { result: cirLeeg({ op: "naam", naam: "x" }), error: null } }), persoon()) })
  ok("nothing found on a name is not good: no certainty without a KvK number", is(m, 30, "onbekend", "geen zekerheid"))

  /* ---------- the documents ---------- */
  m = oordeel({ stukken: [] })
  ok("without documents the ID check says the dossier was not read", is(m, 2, "onbekend", "nog niet gelezen") && is(m, 2, "onbekend", "bij Stukken") && !is(m, 2, "onbekend", "Checks uitvoeren"), toon(m, 2))
  m = oordeel({ stukken: [{ itemId: "x", naam: "scan.pdf", grootte: 1, versie: 2, status: "niet_gelezen", reden: "ai_uit", gelezenOp: NU } as StukRecord] })
  ok("with unread documents it says how many are waiting", is(m, 2, "onbekend", "1 stuk"))
  m = oordeel({ stukken: [stuk("passport", { full_name: "Bas van der Meer", date_of_birth: "1975-04-12", date_of_expiry: "2030-01-01" })] })
  ok("a valid ID of the applicant: present, not expired, the same person", is(m, 2, "goed") && is(m, 3, "goed"))
  m = oordeel({ stukken: [stuk("passport", { full_name: "Bas van der Meer", date_of_birth: "1975-04-13", date_of_expiry: "2025-01-01" })] })
  ok("an expired ID is named with its date", is(m, 2, "let_op", "1-1-2025"))
  ok("another date of birth on the ID is named", is(m, 3, "let_op", "13-4-1975"), toon(m, 3))
  ok("the number of an identity document is never in a text", !alleTeksten.some((t) => /document_number|documentnummer/i.test(t)))

  const hyp = (mortgages: unknown[], attachments: unknown[] = [], extra: Partial<StukRecord> = {}) => stuk("kadaster_hypotheek", { property_address: "Kerklaan 5, Voorbeeldstad", mortgages, attachments }, extra)
  m = oordeel({ stukken: [hyp([])] })
  ok("no mortgage and no beslag at the Kadaster is good", is(m, 77, "goed") && is(m, 78, "goed"))
  ok("the LTV without other debt is good and names the figures", is(m, 92, "goed", "40,0%"), toon(m, 92))
  m = oordeel({ stukken: [hyp([{ lender: "Voorbeeldbank N.V.", amount: 250000 }])] })
  ok("a registered mortgage is a let op with the lender", is(m, 77, "let_op", "Voorbeeldbank N.V."))
  ok("the LTV with a registered mortgage gives both figures and is a let op", is(m, 92, "let_op", "40,0%") && is(m, 92, "let_op", "65,0%"), toon(m, 92))
  m = oordeel({ stukken: [hyp([], [{ claimant: "Ontvanger" }])] })
  ok("a beslag stops", is(m, 78, "stop", "Beslag"))
  m = oordeel({ stukken: [hyp([], [], { letOp: ["Een beslag is niet met zekerheid gelezen."] })] })
  ok("what the reading rule was not sure of is a let op", is(m, 78, "let_op", "niet met zekerheid"))
  m = oordeel({})
  ok("the LTV without Kadaster information is not good: other debt is unknown", is(m, 92, "onbekend", "niet meegeteld"), toon(m, 92))
  m = oordeel({ aanvraag: { ...particulier, leningBedrag: "720000" }, stukken: [hyp([])] })
  ok("an LTV between 70 and 75 percent is a let op", is(m, 92, "let_op", "72,0%"))
  m = oordeel({ aanvraag: { ...particulier, leningBedrag: "800000" }, stukken: [hyp([])] })
  ok("an LTV above 75 percent stops", is(m, 92, "stop", "80,0%"))
  m = oordeel({ aanvraag: { ...particulier, objects: [{ adres: "Kerklaan 5", waarde: "" }] } })
  ok("without a value the LTV is unknown", is(m, 92, "onbekend"))
  m = oordeel({ aanvraag: { ...particulier, termsheet: { savedAt: "2026-12-05T10:00:00Z", velden: { hoofdsom: 500000 } } }, stukken: [hyp([])] })
  ok("the LTV takes the loan of the termsheet that was saved, and says so", is(m, 92, "goed", "50,0%") && is(m, 92, "goed", "volgens de termsheet"), toon(m, 92))

  m = oordeel({ stukken: [stuk("property_appraisal", { property_address: "Kerklaan 5", appraisal_date: "2026-01-15" })] })
  ok("a valuation older than six months is a let op", is(m, 87, "let_op", "15-1-2026"))
  m = oordeel({ stukken: [stuk("property_appraisal", { property_address: "Kerklaan 5", appraisal_date: "2026-10-15" })] })
  ok("a recent valuation is good", is(m, 87, "goed"))
  m = oordeel({ stukken: [stuk("kadaster_eigendom", { owners: [{ name: "Meer, Bas van der" }] })] })
  ok("the applicant as owner at the Kadaster is good", is(m, 73, "goed"), toon(m, 73))
  m = oordeel({ stukken: [stuk("kadaster_eigendom", { owners: [{ name: "Jansen, Piet" }] })] })
  ok("another owner at the Kadaster is a let op", is(m, 73, "let_op", "Jansen"))
  m = oordeel({ aanvraag: zakelijk, stukken: [stuk("annual_accounts", { fiscal_year: "2025", total_equity: -5000, total_liabilities: 100000, net_profit: -1000 }), stuk("annual_accounts", { fiscal_year: "2024", total_equity: 2000, total_liabilities: 90000, net_profit: -3000 })] })
  ok("negative equity and losses year on year are a let op", is(m, 63, "let_op", "negatief eigen vermogen") && is(m, 63, "let_op", "verlies"))
  ok("solvency is given as a figure for a colleague to judge", is(m, 62, "onbekend", "solvabiliteit"))
  // A jaarrekening read by rule (lib/jaarrekening-lezen.ts): what it was not sure of, and its comparison column.
  m = oordeel({ aanvraag: zakelijk, stukken: [stuk("annual_accounts", { fiscal_year: "2025", total_equity: 50000, total_liabilities: 100000, net_profit: 9000 }, { wijze: "regel", letOp: ["het totaal van de activa is niet gelijk aan het totaal van de passiva"] })] })
  ok("figures that were not read with certainty are not judged, and the reason is said", is(m, 63, "onbekend", "niet met zekerheid gelezen: het totaal van de activa") && is(m, 62, "onbekend", "Lees het stuk zelf") && !is(m, 63, "goed") && is(m, 61, "onbekend", "2025"), toon(m, 63))
  m = oordeel({ aanvraag: zakelijk, stukken: [stuk("annual_accounts", { fiscal_year: "2025", total_equity: 50000, total_liabilities: 100000, net_profit: 9000 }, { wijze: "regel", opmerkingen: ["dit stuk heeft alleen een balans"] })] })
  ok("a remark that is no doubt does not stop the judgement", is(m, 63, "goed") && is(m, 62, "onbekend", "solvabiliteit"), toon(m, 63))
  m = oordeel({ aanvraag: zakelijk, stukken: [stuk("annual_accounts", { fiscal_year: "2025", total_equity: 5000, total_liabilities: 100000, net_profit: -1000, previous_fiscal_year: "2024", net_profit_previous: -3000, total_equity_previous: 6000 })] })
  ok("one jaarrekening shows a loss in two years by its comparison column", is(m, 63, "let_op", "verlies in 2025 en 2024"), toon(m, 63))
  m = oordeel({ aanvraag: zakelijk, stukken: [stuk("annual_accounts", { fiscal_year: "2025", total_equity: 5000, total_liabilities: 100000, net_profit: -1000, previous_fiscal_year: "2024", net_profit_previous: 3000 })] })
  ok("a loss after a year of profit is no loss year on year, and the column is named", is(m, 63, "goed", "met de vergelijkende cijfers van 2024"), toon(m, 63))
  m = oordeel({ aanvraag: zakelijk, stukken: [stuk("annual_accounts", { fiscal_year: "2025", total_equity: 5000, total_liabilities: 100000, net_profit: -1000, previous_fiscal_year: "2024", net_profit_previous: 3000 }), stuk("annual_accounts", { fiscal_year: "2024", total_equity: 6000, total_liabilities: 90000, net_profit: -500 })] })
  ok("the jaarrekening of a year itself goes before the comparison column of the next", is(m, 63, "let_op", "verlies in 2025 en 2024"), toon(m, 63))
  m = oordeel({ aanvraag: zakelijk, stukken: [stuk("annual_accounts", { fiscal_year: "2025", total_equity: 5000, total_liabilities: 100000, net_profit: -1000 })] })
  ok("one year, a loss, nothing to compare with: still a let op", is(m, 63, "let_op", "verlies in 2025"), toon(m, 63))
  m = oordeel({ aanvraag: zakelijk, stukken: [stuk("kvk_extract", { kvk_number: "12345678", directors: "B. van der Meer", authorized_signatories: "alleen bevoegd" })] })
  ok("the applicant as director on the KvK extract is good", is(m, 18, "goed") && is(m, 109, "goed"), toon(m, 18))
  m = oordeel({ aanvraag: zakelijk, stukken: [stuk("kvk_extract", { kvk_number: "87654321", directors: "P. Jansen" })] })
  ok("another director and another KvK number are let ops", is(m, 18, "let_op") && is(m, 109, "let_op"))

  /* ---------- the achtergrondcheck ---------- */
  m = oordeel({ aanvraag: { ...particulier, reputationScanCompleted: "2026-12-01T10:00:00Z", reputationScanResults: [{ subjectName: "x", result: { detailedFindings: [{ severity: "CRITICAL", category: "strafrechtelijk", matchConfidence: "HIGH" }, { severity: "MEDIUM", category: "adverse_media", matchConfidence: "LOW" }, { severity: "LOW", category: "civiel", matchConfidence: "LOW" }] } }] } })
  ok("a critical finding with a sure match stops", is(m, 49, "stop"))
  ok("a middle finding is a let op and says the match is not sure", is(m, 54, "let_op", "niet zeker"))
  ok("only light findings are good", is(m, 51, "goed", "lichte"))
  ok("no finding in a part is good, with the day of the check", is(m, 50, "goed", "1 december 2026"))
  m = oordeel({})
  ok("without an achtergrondcheck these checks say so", is(m, 49, "onbekend", "nog geen achtergrondcheck"))
  m = oordeel({ aanvraag: { ...particulier, reputationScanResults: [{ subjectName: "x", result: { zonderAi: true, scanStatus: "REGISTERS_ONLY", detailedFindings: [] } }] } })
  ok("a check from the registers alone is not 'nothing found on the internet'", is(m, 49, "onbekend", "alleen de registers") && is(m, 54, "onbekend"), toon(m, 49))

  /* ---------- seen before ---------- */
  ok("the same KvK number is the same company", gelijkAan(zakelijk, { kvkNummer: "1234 5678" }).includes("hetzelfde bedrijf"))
  ok("the same surname and date of birth is the same person", gelijkAan(particulier, { naam: "B. van der Meer", achternaam: "van der Meer", geboortedatum: "12-04-1975" }).includes("dezelfde persoon"))
  ok("the same street and postcode is the same onderpand", gelijkAan(particulier, { objects: [{ adres: "Kerklaan 5", postcode: "1234CD" }] }).includes("hetzelfde onderpand"))
  ok("another person at another address shares nothing", gelijkAan(particulier, { naam: "Piet Jansen", achternaam: "Jansen", geboortedatum: "1980-01-01", objects: [{ adres: "Laan 9", postcode: "9999 ZZ" }] }).length === 0)
  m = oordeel({ eerder: [{ naam: "Voorbeeld Vastgoed B.V.", datum: "2026-06-01", gelijk: ["hetzelfde onderpand"], afgewezen: true }] })
  ok("seen before is a let op that says what is the same and that it was rejected", is(m, 114, "let_op", "hetzelfde onderpand") && is(m, 114, "let_op", "afgewezen"), toon(m, 114))

  ok("no text of a rule holds a dash character", !alleTeksten.some((t) => t.includes(String.fromCharCode(0x2013)) || t.includes(String.fromCharCode(0x2014))))

  /* ---------- the state from the log ---------- */
  const sys = (check: number, uitkomst: Uitkomst, tekst: string, op: number): LogRegel => ({ soort: "uitkomst", check, uitkomst, tekst, bron: "systeem", door: "systeem", op })
  const hand = (check: number, uitkomst: Uitkomst, tekst: string, op: number): LogRegel => ({ soort: "uitkomst", check, uitkomst, tekst, bron: "hand", door: "a@beheer.test", op })
  const af = (check: number, op: number): LogRegel => ({ soort: "aftekening", check, tekst: "gezien", door: "a@beheer.test", op })
  const van = (log: LogRegel[], nr: number) => standVan(log).find((c) => c.nr === nr)!

  ok("the list has parts A to J: 118 checks, none of part K", standVan([]).length === 118 && !standVan([]).some((c) => c.onderdeel === "K" || c.nr > 118))
  ok("a check nobody touched is unknown, with what to do", van([], 4).uitkomst === "onbekend" && van([], 4).tekst.includes("Controleer dit zelf"))
  ok("a warning of the system is open", van([sys(38, "stop", "x", 1)], 38).open)
  ok("an outcome by hand does not replace a warning of the system", van([sys(38, "stop", "x", 1), hand(38, "goed", "y", 2)], 38).uitkomst === "stop")
  const getekend = van([sys(38, "stop", "x", 1), af(38, 2)], 38)
  ok("a sign-off keeps the warning and closes it", getekend.uitkomst === "stop" && !getekend.open && getekend.afgetekend?.door === "a@beheer.test")
  ok("a sign-off no longer counts when the outcome changes", van([sys(38, "stop", "x", 1), af(38, 2), sys(38, "stop", "een andere treffer", 3)], 38).open)
  ok("a warning by hand stands over a later good of the system", van([hand(1, "let_op", "klopt niet", 1), sys(1, "goed", "x", 2)], 1).uitkomst === "let_op")
  ok("a good by hand fills in what the system does not know", van([sys(2, "onbekend", "x", 1), hand(2, "goed", "gezien", 2)], 2).uitkomst === "goed" && van([sys(2, "onbekend", "x", 3), hand(2, "goed", "gezien", 2)], 2).uitkomst === "goed")
  ok("a newer good of the system goes before an older good by hand", van([hand(1, "goed", "h", 1), sys(1, "goed", "s", 2)], 1).van === "systeem")
  ok("the totals count the outcomes and what is open", totalen(standVan([sys(38, "stop", "x", 1), sys(1, "goed", "x", 1), sys(40, "let_op", "x", 1), af(40, 2)])).stop === 1 && totalen(standVan([sys(38, "stop", "x", 1), sys(40, "let_op", "x", 1), af(40, 2)])).open === 1)

  const eerste = nieuweRegels(new Map([[1, { uitkomst: "goed" as Uitkomst, tekst: "a" }]]), [], 10)
  ok("a first outcome is one line", eerste.length === 1)
  ok("the same outcome again is no line", nieuweRegels(new Map([[1, { uitkomst: "goed" as Uitkomst, tekst: "a" }]]), eerste, 20).length === 0)
  ok("another text is a line", nieuweRegels(new Map([[1, { uitkomst: "goed" as Uitkomst, tekst: "b" }]]), eerste, 20).length === 1)
  ok("a rule that has nothing to go on any more says so once", nieuweRegels(new Map(), eerste, 20)[0]?.soort === "uitkomst" && nieuweRegels(new Map(), [...eerste, ...nieuweRegels(new Map(), eerste, 20)], 30).length === 0)
  ok("an outcome for part K is never written", nieuweRegels(new Map([[120, { uitkomst: "goed" as Uitkomst, tekst: "a" }]]), [], 10).length === 0)

  /* ---------- the route ---------- */
  const NS = "http://www.rechtspraak.nl/namespaces/cir01"
  const gevraagd: string[] = []
  const sanctieVragen: string[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.includes("api.opensanctions.org")) { gevraagd.push("sancties"); sanctieVragen.push(String(init?.body || "")); return new Response(JSON.stringify({ responses: { q: { results: [] } } }), { status: 200 }) }
    if (url.includes("cir.asmx")) {
      const actie = String((init?.headers as Record<string, string>).SOAPAction || "").replace(/"/g, "").split("/").pop() || ""
      gevraagd.push(actie)
      return new Response(`<?xml version="1.0"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><${actie}Response xmlns="${NS}"><${actie}Result><publicatieLijst /></${actie}Result></${actie}Response></soap:Body></soap:Envelope>`, { status: 200 })
    }
    gevraagd.push(`anders:${url}`)
    return new Response("{}", { status: 404 })
  }) as typeof fetch
  process.env.OPENSANCTIONS_API_KEY = "test"
  process.env.RECHTSPRAAK_CIR_URL = "https://cir.test/cir.asmx"
  process.env.RECHTSPRAAK_CIR_USER = "gebruiker"
  process.env.RECHTSPRAAK_CIR_PASSWORD = "geheim"
  delete process.env.RECHTSPRAAK_CCBR_USER

  fakeDb.reset()
  await fakeDb.collection("aanvragen").doc("A1").set({ ...zakelijk, status: "in_behandeling", createdAt: new Date("2026-12-01T10:00:00Z") })
  await fakeDb.collection("aanvragen").doc("A2").set({ ...particulier, naam: "Piet Jansen", achternaam: "Jansen", geboortedatum: "1980-01-01", objects: [{ adres: "Kerklaan 5", postcode: "1234 CD", plaats: "Voorbeeldstad", waarde: "1" }], status: "afgewezen", createdAt: new Date("2026-06-01T10:00:00Z") })
  const voor = JSON.stringify(fakeDb.read("aanvragen", "A1"))
  const lijnen = () => fakeDb.all("aanvragen/A1/checklijst").length

  const roep = async (method: "GET" | "POST", id: string, token: string, body?: unknown, query = "") => {
    const req = new Request(`https://nonbancaireleningen.nl/api/admin/aanvragen/${id}/checklijst${query}`, { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined })
    const res = await (method === "GET" ? GET : POST)(req as never, { params: Promise.resolve({ id }) } as never)
    return { status: res.status, body: await res.json() as Record<string, any> } // eslint-disable-line @typescript-eslint/no-explicit-any
  }
  const check = (body: Record<string, any>, nr: number) => (body.checks as { nr: number; uitkomst: string; tekst: string; open: boolean; van: string | null; afgetekend: unknown; regels: number }[]).find((c) => c.nr === nr)! // eslint-disable-line @typescript-eslint/no-explicit-any

  ok("an adviser of a partner office gets no checklist", (await roep("GET", "A1", "tok-A")).status === 401 && (await roep("POST", "A1", "tok-A", { actie: "bijwerken" })).status === 401)
  ok("an aanvraag that does not exist is a 404", (await roep("GET", "bestaat-niet", "tok-admin")).status === 404)

  const leeg = await roep("GET", "A1", "tok-admin")
  ok("reading the list writes nothing", leeg.status === 200 && lijnen() === 0 && leeg.body.checks.length === 118)
  ok("the list says who the registers would be asked about", leeg.body.teRaadplegen.length === 2 && leeg.body.teRaadplegen[0].type === "legal_entity" && leeg.body.teRaadplegen[0].kvkNummer === "12345678" && leeg.body.registers === null, JSON.stringify(leeg.body.teRaadplegen))
  const p0 = leeg.body.teRaadplegen[1]
  ok("a person is given with first name and surname apart, and the date of birth", p0.type === "natural_person" && p0.naam === "Bas van der Meer" && p0.voornaam === "Bas" && p0.achternaam === "van der Meer" && p0.geboortedatum === "1975-04-12", JSON.stringify(p0))
  ok("reading the list keeps nothing on the aanvraag", JSON.stringify(fakeDb.read("aanvragen", "A1")) === voor)
  ok("the sources of a new aanvraag: no folder, nothing read, nothing ordered, no earlier check", leeg.body.bronnen.stukken.map === false && leeg.body.bronnen.stukken.gelezenOp === null && leeg.body.bronnen.kadaster.producten === 0 && leeg.body.bronnen.achtergrondcheck === null, JSON.stringify(leeg.body.bronnen))

  const b1 = await roep("POST", "A1", "tok-admin", { actie: "bijwerken" })
  const na1 = lijnen()
  ok("bringing the list up to date writes the outcomes of the rules", b1.status === 200 && na1 > 5 && check(b1.body, 1).uitkomst === "goed", String(na1))
  ok("seen before finds the other aanvraag with the same onderpand", check(b1.body, 114).uitkomst === "let_op" && check(b1.body, 114).tekst.includes("Piet Jansen") && check(b1.body, 114).tekst.includes("afgewezen"), check(b1.body, 114).tekst)
  ok("no register was asked by bringing the list up to date", gevraagd.length === 0, gevraagd.join(","))
  const kaart1 = fakeDb.read("aanvragen", "A1")?.checklijstStand as { stop: number; letOp: number; onbekend: number; op: number } | undefined
  ok("the state for the card is kept on the aanvraag: one let op open", !!kaart1 && kaart1.stop === 0 && kaart1.letOp === 1 && kaart1.onbekend > 50 && kaart1.op > 0 && b1.body.kaart.letOp === 1, JSON.stringify(kaart1))
  await new Promise((r) => setTimeout(r, 5))
  await roep("POST", "A1", "tok-admin", { actie: "bijwerken" })
  ok("bringing it up to date again writes nothing", lijnen() === na1, `${lijnen()} vs ${na1}`)
  ok("and the state for the card is not written again", (fakeDb.read("aanvragen", "A1")?.checklijstStand as { op: number }).op === kaart1!.op)

  const r1 = await roep("POST", "A1", "tok-admin", { actie: "registers" })
  ok("the registers are asked for the company and the person", r1.status === 200 && gevraagd.filter((g) => g === "sancties").length === 2 && gevraagd.includes("searchUndertaking") && gevraagd.includes("searchNaturalPerson"), gevraagd.join(","))
  ok("nothing else was asked", !gevraagd.some((g) => g.startsWith("anders:")), gevraagd.join(","))
  ok("the answers of the registers are kept in the log", fakeDb.all("aanvragen/A1/checklijst").filter(([, d]) => d.soort === "registers").length === 1 && r1.body.registers?.namen.length === 2)
  ok("clean registers turn the checks good", check(r1.body, 28).uitkomst === "goed" && check(r1.body, 30).uitkomst === "goed" && check(r1.body, 38).uitkomst === "goed" && check(r1.body, 39).uitkomst === "goed")
  ok("the curatele register without a login is unknown with the reason, not good", check(r1.body, 6).uitkomst === "onbekend" && /inloggegevens/i.test(check(r1.body, 6).tekst), check(r1.body, 6).tekst)
  ok("asking the registers is logged", activity.some((a) => a.action === "checklijst_registers" && a.targetId === "A1"))

  // A colleague corrects the list before the click.
  const voorLijst = gevraagd.length
  const regLijnen = () => fakeDb.all("aanvragen/A1/checklijst").filter(([, d]) => d.soort === "registers")
  ok("a list that is not a list asks nothing", (await roep("POST", "A1", "tok-admin", { actie: "registers", subjecten: "iedereen" })).status === 400 && gevraagd.length === voorLijst)
  ok("a list without a name asks nothing", (await roep("POST", "A1", "tok-admin", { actie: "registers", subjecten: [{ type: "natural_person", naam: " ", voornaam: "", achternaam: "" }, { type: "both", naam: "Iemand" }, null] })).status === 400 && gevraagd.length === voorLijst)
  ok("more than ten names in one go asks nothing", (await roep("POST", "A1", "tok-admin", { actie: "registers", subjecten: Array.from({ length: 11 }, (_, i) => ({ type: "natural_person", naam: `Persoon ${i}` })) })).status === 400 && gevraagd.length === voorLijst && regLijnen().length === 1)
  sanctieVragen.length = 0
  const r2 = await roep("POST", "A1", "tok-admin", { actie: "registers", subjecten: [
    { type: "legal_entity", naam: "Voorbeeld Vastgoed B.V.", kvkNummer: "1234 5678", role: "x", loanAmount: "9" },
    { type: "natural_person", naam: "Sebastiaan van der Meer", voornaam: "Sebastiaan", achternaam: "van der Meer", geboortedatum: "12-04-1975" },
    { type: "natural_person", naam: "Eva Voorbeeld", voornaam: "Eva", achternaam: "Voorbeeld", geboortedatum: "" },
  ] })
  ok("the corrected list is asked, once per name", r2.status === 200 && gevraagd.length - voorLijst >= 3 && sanctieVragen.length === 3 && sanctieVragen.some((v) => v.includes("Sebastiaan van der Meer")) && sanctieVragen.some((v) => v.includes("Eva Voorbeeld")) && !sanctieVragen.some((v) => v.includes("Bas van der Meer")), `${sanctieVragen.length} ${gevraagd.slice(voorLijst).join(",")}`)
  const laatste = regLijnen().map(([, d]) => d as { op: number; subjecten: Record<string, unknown>[] }).sort((x, y) => y.op - x.op)[0]
  ok("what the search went on is kept: the surname, the KvK number in digits, nothing else that was sent", laatste.subjecten.length === 3 && laatste.subjecten[0].kvkNummer === "12345678" && laatste.subjecten[1].achternaam === "van der Meer" && laatste.subjecten[1].dob === "12-04-1975" && !JSON.stringify(laatste.subjecten).includes("loanAmount") && !JSON.stringify(laatste.subjecten).includes("role"), JSON.stringify(laatste.subjecten.map((x) => ({ ...x, sancties: 0, curatele: 0, insolventie: 0 }))))
  ok("a person without a date of birth is not searched in curatele and insolvency, and the list says so", check(r2.body, 6).uitkomst === "onbekend" || check(r2.body, 38).uitkomst === "onbekend", `${check(r2.body, 6).tekst} | ${check(r2.body, 38).tekst}`)
  ok("the next time starts from the corrected list; the aanvraag's own list stays within reach", r2.body.teRaadplegen.length === 3 && r2.body.teRaadplegen[1].voornaam === "Sebastiaan" && r2.body.teRaadplegen[1].achternaam === "van der Meer" && r2.body.teRaadplegen[2].naam === "Eva Voorbeeld" && r2.body.uitAanvraag.length === 2 && r2.body.uitAanvraag[1].voornaam === "Bas", JSON.stringify(r2.body.teRaadplegen))

  const h1 = await roep("POST", "A1", "tok-admin", { actie: "beoordelen", check: 4, uitkomst: "goed", tekst: "Gezien op het stuk." })
  ok("a colleague fills in a check by hand", h1.status === 200 && check(h1.body, 4).uitkomst === "goed" && check(h1.body, 4).van === "hand")
  ok("an outcome by hand cannot replace a warning of the system", (await roep("POST", "A1", "tok-admin", { actie: "beoordelen", check: 114, uitkomst: "goed", tekst: "is goed" })).status === 409)
  ok("a let op by hand needs a note", (await roep("POST", "A1", "tok-admin", { actie: "beoordelen", check: 5, uitkomst: "let_op", tekst: "" })).status === 400)
  ok("a check of part K cannot be filled in", (await roep("POST", "A1", "tok-admin", { actie: "beoordelen", check: 119, uitkomst: "goed", tekst: "x" })).status === 400)
  ok("an unknown outcome is refused", (await roep("POST", "A1", "tok-admin", { actie: "beoordelen", check: 5, uitkomst: "prima", tekst: "x" })).status === 400)
  ok("an unknown action is refused", (await roep("POST", "A1", "tok-admin", { actie: "wissen" })).status === 400)

  ok("a sign-off needs a note", (await roep("POST", "A1", "tok-admin", { actie: "aftekenen", check: 114, tekst: "" })).status === 400)
  ok("a check without a warning cannot be signed off", (await roep("POST", "A1", "tok-admin", { actie: "aftekenen", check: 1, tekst: "akkoord" })).status === 409)
  const a1 = await roep("POST", "A1", "tok-admin", { actie: "aftekenen", check: 114, tekst: "Andere aanvrager, het pand is doorverkocht." })
  ok("a warning is signed off with a note and a name", a1.status === 200 && check(a1.body, 114).uitkomst === "let_op" && check(a1.body, 114).open === false && (check(a1.body, 114).afgetekend as { door: string }).door === "beheer@beheer.test")
  const b3 = await roep("POST", "A1", "tok-admin", { actie: "bijwerken" })
  ok("the sign-off stays when nothing changed", check(b3.body, 114).open === false)

  const hist = await roep("GET", "A1", "tok-admin", undefined, "?historie=114")
  ok("the history of a check gives its lines, oldest first", hist.status === 200 && hist.body.regels.length === 2 && hist.body.regels[0].soort === "uitkomst" && hist.body.regels[1].soort === "aftekening")

  const kaart2 = fakeDb.read("aanvragen", "A1")?.checklijstStand as { letOp: number; op: number }
  ok("signing off a warning takes it off the card", a1.body.kaart.letOp === b1.body.kaart.letOp - 1 && kaart2.letOp === a1.body.kaart.letOp && kaart2.op > kaart1!.op, JSON.stringify(kaart2))

  const { checklijstStand: _stand, ...rest } = fakeDb.read("aanvragen", "A1") as Record<string, unknown>
  void _stand
  ok("of the aanvraag itself only the state for the card was changed", JSON.stringify(rest) === voor)

  // The sources: what was fetched when.
  await fakeDb.collection("aanvragen").doc("A1").update({ driveFolderId: "map-1", analysisStatus: "data_ready", analysisReadyAt: NU - 1000, documentsProcessed: 4, analysisRest: 2, reputationScanResults: [{ subjectName: "x", result: { zonderAi: true } }], reputationScanCompleted: new Date(NU - 5000) })
  await fakeDb.collection("aanvragen").doc("A1").collection("kadaster_producten").doc("p1").set({ product: "eigendom", geleverd: true, gekochtOp: NU - 500 })
  await fakeDb.collection("aanvragen").doc("A1").collection("kadaster_producten").doc("p2").set({ product: "hypotheken", bezigTot: NU })
  const br = (await roep("GET", "A1", "tok-admin")).body.bronnen
  ok("the documents: the folder, when they were read, how many, how many are left", br.stukken.map === true && br.stukken.status === "data_ready" && br.stukken.gelezenOp === NU - 1000 && br.stukken.aantal === 4 && br.stukken.over === 2 && br.stukken.fout === null, JSON.stringify(br.stukken))
  ok("the Kadaster: what was delivered counts, an order under way does not", br.kadaster.producten === 1 && br.kadaster.laatst === NU - 500, JSON.stringify(br.kadaster))
  ok("an earlier achtergrondcheck is named, with whether it was the registers alone", br.achtergrondcheck?.op === NU - 5000 && br.achtergrondcheck?.zonderAi === true, JSON.stringify(br.achtergrondcheck))
  await fakeDb.collection("aanvragen").doc("A1").update({ analysisStatus: "error", analysisError: "De dossiermap is niet bereikbaar." })
  ok("a failed run of reading says why", (await roep("GET", "A1", "tok-admin")).body.bronnen.stukken.fout === "De dossiermap is niet bereikbaar.")

  const del = await verwijderAanvraag(new Request("https://nonbancaireleningen.nl/api/admin/aanvragen/A1", { method: "DELETE", headers: { authorization: "Bearer tok-admin" } }) as never, { params: Promise.resolve({ id: "A1" }) } as never)
  ok("deleting the aanvraag deletes its checklist", del.status === 200 && lijnen() === 0 && fakeDb.read("aanvragen", "A1") === undefined)

  console.log(fails === 0 ? "\nAll tests passed." : `\n${fails} test(s) failed.`)
  process.exit(fails === 0 ? 0 : 1)
}
main()
