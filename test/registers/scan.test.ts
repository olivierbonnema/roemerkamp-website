// The stop signal of the registers and the loop of the achtergrondcheck.
// Every name, date and number is made up. No request leaves this test: the
// model, OpenSanctions and the insolvency register are stand-ins.
//
// Run from the repo root:
//   npx tsx --tsconfig test/dossier/tsconfig.json test/registers/scan.test.ts
//
// What is guarded here:
//   1. A register hit sets the stop signal in code, whatever the model says:
//      a sanctions hit confirmed on the date of birth, a running curatele, a
//      running bankruptcy found with an exact search.
//   2. What is not certain does not stop by itself: a namesake with another
//      date of birth, a company found on its name, a bewind, a schuldsanering.
//   3. A turn the API paused is continued instead of dropped.
//   4. A company goes through the insolvency register.
//   5. With the search by the AI switched off (lib/ai-schakelaars.ts) the
//      model is never asked: the report is what the registers answered, it
//      never says "schoon", and the chat on the site answers that it is off.
import "../concepten/harness/setup"
import { sdk, tekst } from "../dossier/stubs/anthropic"
import { geboortedatumPast, pasStopsToe, registerStops, sanctieOordeel } from "../../lib/register-oordeel"
import { sanctieUitkomst } from "../../lib/register-tekst"
import { rapportZonderAi } from "../../lib/register-rapport"
import { aiChatAan, aiZoekenAan } from "../../lib/ai-schakelaars"
import type { SanctionsScreenResult } from "../../lib/sanctions-screen"
import type { CcbrResult } from "../../lib/ccbr"
import type { CirResult } from "../../lib/cir"

let fails = 0
const ok = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${extra ? ": " + extra : ""}`); if (!cond) fails++
}

/* ---------- stand-ins ---------- */
const NS = "http://www.rechtspraak.nl/namespaces/cir01"
const envelop = (inner: string) => `<?xml version="1.0"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>${inner}</soap:Body></soap:Envelope>`
let kandidaten: Record<string, unknown>[] = []
let cirKenmerken: string[] = []
const cirActies: string[] = []
const sanctieVragen: string[] = []

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input)
  if (url.includes("api.opensanctions.org")) {
    sanctieVragen.push(String(init?.body || ""))
    return new Response(JSON.stringify({ responses: { q: { results: kandidaten } } }), { status: 200 })
  }
  if (url.includes("cir.asmx")) {
    const actie = String((init?.headers as Record<string, string>).SOAPAction || "").replace(/"/g, "").split("/").pop() || ""
    cirActies.push(actie)
    if (actie === "getCase") {
      return new Response(envelop(`<getCaseResponse xmlns="${NS}"><getCaseResult><inspubWebserviceInsolvente><insolvente>
        <insolventienummer>F.01/26/9</insolventienummer>
        <persoon><rechtspersoonlijkheid>rechtspersoon</rechtspersoonlijkheid><achternaam>Voorbeeld Vastgoed B.V.</achternaam><KvKNummer>12345678</KvKNummer></persoon>
        <behandelendeInstantieNaam>Rechtbank Voorbeeld</behandelendeInstantieNaam>
        <publicatiegeschiedenis><publicatie><publicatieDatum>2026-05-05</publicatieDatum><publicatieOmschrijving>Uitspraak faillissement op 5 mei 2026</publicatieOmschrijving></publicatie></publicatiegeschiedenis>
      </insolvente></inspubWebserviceInsolvente></getCaseResult></getCaseResponse>`), { status: 200 })
    }
    return new Response(envelop(`<${actie}Response xmlns="${NS}"><${actie}Result><publicatieLijst>${cirKenmerken.map((k) => `<publicatieKenmerk>${k}</publicatieKenmerk>`).join("")}</publicatieLijst></${actie}Result></${actie}Response>`), { status: 200 })
  }
  return new Response("{}", { status: 404 })
}) as typeof fetch

const kandidaat = (o: Partial<{ caption: string; score: number; match: boolean; topics: string[]; birthDate: string[]; schema: string }>) => ({
  id: "Q1", caption: o.caption ?? "Jan Voorbeeld", score: o.score ?? 0.95, match: o.match ?? true, schema: o.schema ?? "Person",
  topics: o.topics ?? ["sanction"], datasets: ["lijst"], properties: { birthDate: o.birthDate ?? ["1970-01-02"], country: ["nl"] },
})
const scherm = (c: ReturnType<typeof kandidaat>[]): SanctionsScreenResult => ({
  checked: true, query: { name: "x", schema: "Person" }, hasMatch: true, hasSanctionTopic: true, hasPepTopic: false, hasRcaTopic: false,
  hasWantedTopic: false, hasRegulatoryTopic: false, checkedAt: "2026-12-09T10:00:00.000Z",
  candidates: c.map((r) => ({ name: r.caption, score: r.score, match: r.match, schema: r.schema, topics: r.topics, datasets: [], birthDates: r.properties.birthDate, countries: [], url: "" })),
})
const SCHOON = JSON.stringify({ scanStatus: "CLEAR", killSignal: false, subjectName: "x", adverseHits: 0, topFindings: [], overallAssessment: "Niets gevonden.", detailedFindings: [], cleanProfile: "", searchAuditTrail: [], gapsAndManualChecks: [] })

async function main() {
  /* ---------- dates of birth ---------- */
  ok("the same date in another notation fits", geboortedatumPast("02-01-1970", ["1970-01-02"]) === "ja")
  ok("a list with a year only fits as a year", geboortedatumPast("1970-01-02", ["1970"]) === "jaar")
  ok("another date does not fit", geboortedatumPast("1970-01-02", ["1971-01-02", "1969"]) === "nee")
  ok("no date on our side is unknown", geboortedatumPast(undefined, ["1970-01-02"]) === "onbekend")
  ok("no date on the list is unknown", geboortedatumPast("1970-01-02", []) === "onbekend")

  /* ---------- the lists ---------- */
  const persoon = { type: "natural_person", dob: "02-01-1970" }
  const o1 = sanctieOordeel(persoon, scherm([kandidaat({})]))
  ok("match and the same date of birth is a hit", o1.oordelen[0]?.soort === "sanctie" && o1.oordelen[0]?.niveau === "treffer")
  const o2 = sanctieOordeel(persoon, scherm([kandidaat({ birthDate: ["1955-05-05"] })]))
  ok("another date of birth is a namesake and no finding", o2.oordelen.length === 0 && o2.naamgenoten === 1)
  const o3 = sanctieOordeel(persoon, scherm([kandidaat({ birthDate: [] })]))
  ok("a strong name without a date is possible, not a hit", o3.oordelen[0]?.niveau === "mogelijk")
  const o4 = sanctieOordeel(persoon, scherm([kandidaat({ birthDate: [], match: false, score: 0.55 })]))
  ok("a weak name without a date is weak", o4.oordelen[0]?.niveau === "zwak")
  const o5 = sanctieOordeel({ type: "legal_entity" }, scherm([kandidaat({ schema: "Company", birthDate: [] })]))
  ok("a company is never more than possible", o5.oordelen[0]?.niveau === "mogelijk")
  const o6 = sanctieOordeel(persoon, scherm([kandidaat({ topics: ["role.rca", "wanted", "reg.warn", "role.pep"] })]))
  ok("the other lists are told apart", ["pep", "rca", "opsporing", "toezicht"].every((s) => o6.oordelen.some((o) => o.soort === s)) && !o6.oordelen.some((o) => o.soort === "sanctie"), JSON.stringify(o6.oordelen.map((o) => o.soort)))
  ok("a candidate without a listed topic is no finding", sanctieOordeel(persoon, scherm([kandidaat({ topics: ["gov"] })])).oordelen.length === 0)

  /* ---------- the stops ---------- */
  const curatele = (soortRegister: string, actief: boolean | undefined, volledigeMatch = true): CcbrResult => ({
    checked: true, query: { achternaam: "x", voorvoegsel: "", geboortedatum: "1970-01-02" }, actieveRegistratie: true, checkedAt: "",
    treffers: [{ soortRegister, volledigeMatch, naam: "x", geboortedatum: "1970-01-02", aanduiding: "a", actief }],
  })
  const cir = (query: Record<string, string>, soort: string, actief: boolean | null): CirResult => ({
    checked: true, query, actieveInsolventie: actief !== false, checkedAt: "", onbekendeVelden: [],
    publicaties: [{ soort, status: "", rechtbank: "Rechtbank Voorbeeld", publicatienummer: "F.01/26/9", naam: "x", geboortedatum: "", actief, curatorOfBewindvoerder: "" }],
  })
  const geen = { sancties: null, curatele: null, insolventie: null }
  ok("a confirmed sanctions hit stops", registerStops(persoon, { ...geen, sancties: scherm([kandidaat({})]) }).length === 1)
  ok("a possible sanctions hit does not stop by itself", registerStops(persoon, { ...geen, sancties: scherm([kandidaat({ birthDate: [] })]) }).length === 0)
  ok("a sanctions candidate for a company does not stop by itself", registerStops({ type: "legal_entity" }, { ...geen, sancties: scherm([kandidaat({ birthDate: [] })]) }).length === 0)
  ok("a running curatele stops", registerStops(persoon, { ...geen, curatele: curatele("curatele", true) })[0]?.bron === "curatele")
  ok("a bewind does not stop", registerStops(persoon, { ...geen, curatele: curatele("bewind", true) }).length === 0)
  ok("an ended curatele does not stop", registerStops(persoon, { ...geen, curatele: curatele("curatele", false) }).length === 0)
  ok("a curatele whose details are missing does not stop by itself", registerStops(persoon, { ...geen, curatele: curatele("curatele", undefined) }).length === 0)
  ok("a curatele that is no full match does not stop", registerStops(persoon, { ...geen, curatele: curatele("curatele", true, false) }).length === 0)
  const opPersoon = { achternaam: "x", geboortedatum: "1970-01-02" }
  ok("a running bankruptcy of a person stops", registerStops(persoon, { ...geen, insolventie: cir(opPersoon, "Faillissement", true) })[0]?.bron === "insolventie")
  ok("a running bankruptcy found on the KvK number stops", registerStops({ type: "legal_entity" }, { ...geen, insolventie: cir({ op: "kvk", kvkNummer: "12345678" }, "Faillissement", true) }).length === 1)
  ok("a bankruptcy found on a company name does not stop by itself", registerStops({ type: "legal_entity" }, { ...geen, insolventie: cir({ op: "naam", naam: "x" }, "Faillissement", true) }).length === 0)
  ok("a bankruptcy found on an address does not stop by itself", registerStops(persoon, { ...geen, insolventie: cir({ achternaam: "x", postcode: "1234AB", huisnummer: "1" }, "Faillissement", true) }).length === 0)
  ok("a schuldsanering does not stop by itself", registerStops(persoon, { ...geen, insolventie: cir(opPersoon, "Schuldsanering", true) }).length === 0)
  ok("an ended bankruptcy does not stop", registerStops(persoon, { ...geen, insolventie: cir(opPersoon, "Faillissement", false) }).length === 0)
  ok("a bankruptcy of unknown status does not set the stop signal", registerStops(persoon, { ...geen, insolventie: cir(opPersoon, "Faillissement", null) }).length === 0)

  const met = pasStopsToe({ scanStatus: "CLEAR", killSignal: false, adverseHits: 0, topFindings: [{ severity: "LOW", summary: "iets", source: "web" }] }, [{ bron: "curatele", reden: "Staat onder curatele." }])
  ok("a stop sets the signal and the status", met.killSignal === true && met.scanStatus === "ADVERSE_FOUND" && met.adverseHits === 1)
  ok("the reason goes first and what the model found stays", (met.topFindings as { summary: string }[]).map((f) => f.summary).join("|") === "Staat onder curatele.|iets")
  const zonder = { scanStatus: "CLEAR", killSignal: false }
  ok("without a stop the result is not touched", pasStopsToe(zonder, []) === zonder)

  /* ---------- the wording of the sanctions outcome ---------- */
  ok("no candidates", sanctieUitkomst({}).tekst === "geen treffer" && !sanctieUitkomst({}).geraakt)
  ok("candidates without a listed topic", sanctieUitkomst({ candidates: 2 }).tekst === "2 mogelijke naamgenoten, geen sanctietreffer")
  ok("a PEP", sanctieUitkomst({ hasPepTopic: true }).tekst === "geen sanctietreffer, wel een politiek prominent persoon")
  ok("a wanted list is named", sanctieUitkomst({ hasWantedTopic: true, hasRcaTopic: true }).tekst === "treffer op een opsporingslijst; ook familie of een naaste relatie van een politiek prominent persoon")

  /* ---------- the report from the registers alone ---------- */
  const leeg = { sancties: scherm([]), curatele: { checked: true as const, query: { achternaam: "x", voorvoegsel: "", geboortedatum: "1970-01-02" }, treffers: [], actieveRegistratie: false, checkedAt: "2026-12-09T10:00:00.000Z" }, insolventie: { checked: true as const, query: opPersoon, publicaties: [], actieveInsolventie: false, checkedAt: "2026-12-09T10:00:00.000Z", onbekendeVelden: [] } }
  const jan = { type: "natural_person", fullName: "Jan Voorbeeld", dob: "02-01-1970" }
  const z1 = rapportZonderAi(jan, leeg, "2026-12-09")
  ok("registers without a hit: its own status, never 'schoon'", z1.scanStatus === "REGISTERS_ONLY" && z1.cleanProfile === "" && z1.zonderAi === true, String(z1.scanStatus))
  ok("the first sentence says the internet was not searched", String(z1.overallAssessment).startsWith("Alleen de registers zijn geraadpleegd; de zoekopdrachten op internet door de AI staan uit."))
  ok("each register is named with its outcome", /Sanctie- en PEP-lijsten: geen treffer\./.test(String(z1.overallAssessment)) && /Curatele- en bewindregister: geen registratie\./.test(String(z1.overallAssessment)) && /Insolventieregister: geen registratie\./.test(String(z1.overallAssessment)))
  ok("the first thing left to do by hand is the search on the internet", String((z1.gapsAndManualChecks as string[])[0]).includes("de AI staat uit"))
  const z2 = rapportZonderAi(jan, { ...leeg, sancties: scherm([kandidaat({ topics: ["role.pep"] })]) }, "2026-12-09")
  ok("a PEP is information, not adverse, and asks for the extra research", z2.scanStatus === "AMBIGUOUS" && z2.adverseHits === 0 && (z2.detailedFindings as { severity: string }[])[0].severity === "INFO" && (z2.gapsAndManualChecks as string[]).some((g) => g.includes("Wwft art. 8")))
  const z3 = rapportZonderAi(jan, { ...leeg, sancties: scherm([kandidaat({ birthDate: [] })]) }, "2026-12-09")
  ok("a possible sanctions hit is unclear and heavy, not a finding that is sure", z3.scanStatus === "AMBIGUOUS" && (z3.detailedFindings as { severity: string; matchConfidence: string }[])[0].severity === "HIGH" && (z3.detailedFindings as { matchConfidence: string }[])[0].matchConfidence === "MEDIUM")
  const z4 = rapportZonderAi(jan, { ...leeg, insolventie: cir(opPersoon, "Schuldsanering", true) }, "2026-12-09")
  ok("a running schuldsanering is a finding", z4.scanStatus === "ADVERSE_FOUND" && z4.adverseHits === 1)
  const z5 = rapportZonderAi({ type: "legal_entity", fullName: "Voorbeeld B.V.", company: "Voorbeeld B.V." }, { sancties: scherm([]), curatele: null, insolventie: cir({ op: "naam", naam: "Voorbeeld" }, "Faillissement", true) }, "2026-12-09")
  ok("a bankruptcy found on a company name is unclear, with the reason", z5.scanStatus === "AMBIGUOUS" && String((z5.detailedFindings as { facts: string }[])[0].facts).includes("op naam gezocht"))
  ok("a company has no line about curatele", !String(z5.overallAssessment).includes("Curatele"))
  const z6 = rapportZonderAi(jan, { sancties: null, curatele: null, insolventie: null }, "2026-12-09")
  ok("no register at all is not enough data", z6.scanStatus === "INSUFFICIENT_DATA" && (z6.gapsAndManualChecks as string[]).some((g) => g.includes("handmatig uitvoeren")))
  ok("no text of such a report holds a dash character", ![z1, z2, z3, z4, z5, z6].some((z) => JSON.stringify(z).includes(String.fromCharCode(0x2014)) || JSON.stringify(z).includes(String.fromCharCode(0x2013))))

  /* ---------- the scan itself ---------- */
  ok("the search by the AI and the chat are off unless a setting says otherwise", aiZoekenAan() === false && aiChatAan() === false)
  process.env.OPENSANCTIONS_API_KEY = "test"
  process.env.RECHTSPRAAK_CIR_URL = "https://cir.test/cir.asmx"
  process.env.RECHTSPRAAK_CIR_USER = "gebruiker"
  process.env.RECHTSPRAAK_CIR_PASSWORD = "geheim"
  delete process.env.RECHTSPRAAK_CCBR_USER
  const { performReputationScan } = await import("../../lib/reputation-scan")

  // 0. Switched off: the model is never asked and the registers are the report.
  kandidaten = []
  cirKenmerken = []
  sdk.reset()
  sdk.antwoord = () => { throw new Error("the model may not be asked") }
  const u1 = await performReputationScan({ type: "natural_person", fullName: "Jan Voorbeeld", surname: "Voorbeeld", dob: "02-01-1970" })
  ok("switched off: the model is not asked", sdk.calls.length === 0)
  ok("switched off: the check ends with a report from the registers", u1.zonderAi === true && u1.scanStatus === "REGISTERS_ONLY" && u1.killSignal === false, JSON.stringify({ s: u1.scanStatus, z: u1.zonderAi }))
  ok("switched off: the report says which registers were asked", (u1.sanctionsScreening as Record<string, unknown>).performed === true && (u1.insolventieCheck as Record<string, unknown>).performed === true)
  kandidaten = [kandidaat({})]
  const u2 = await performReputationScan({ type: "natural_person", fullName: "Jan Voorbeeld", surname: "Voorbeeld", dob: "02-01-1970" })
  ok("switched off: a confirmed sanctions hit still sets the stop signal", u2.killSignal === true && u2.scanStatus === "ADVERSE_FOUND" && sdk.calls.length === 0)
  kandidaten = []
  cirKenmerken = ["01.vbd.26.9.F.1300.1.26"]
  const u3 = await performReputationScan({ type: "legal_entity", fullName: "Voorbeeld Vastgoed B.V.", company: "Voorbeeld Vastgoed B.V.", kvkNummer: "12345678" })
  ok("switched off: a running bankruptcy of the company still stops", u3.killSignal === true && (u3.registerStops as { bron: string }[])[0].bron === "insolventie" && sdk.calls.length === 0)
  cirKenmerken = []
  const { POST: chat } = await import("../../app/api/chat/route")
  const chatAntwoord = await chat(new Request("https://nonbancaireleningen.nl/api/chat", { method: "POST", body: JSON.stringify({ messages: [{ role: "user", content: "Hallo" }] }) }) as never)
  ok("switched off: the chat answers that it is not available and asks no model", chatAntwoord.status === 503 && sdk.calls.length === 0)

  // From here the search by the AI is on, as it is when Olivier switches it on again.
  process.env.AI_ACHTERGRONDCHECK = "aan"

  // 1. A paused turn is continued.
  kandidaten = []
  sdk.reset()
  let n = 0
  sdk.antwoord = () => (++n === 1
    ? { content: [{ type: "server_tool_use", id: "t1", name: "web_search", input: { query: "x" } }], stop_reason: "pause_turn" }
    : tekst(SCHOON))
  const r1 = await performReputationScan({ type: "natural_person", fullName: "Jan Voorbeeld", surname: "Voorbeeld" })
  ok("a paused turn is asked again", sdk.calls.length === 2, String(sdk.calls.length))
  ok("the paused answer goes back as the last message", sdk.calls[1]?.rollen.join(",") === "user,assistant", sdk.calls[1]?.rollen.join(","))
  ok("the answer after the pause is the result", r1.scanStatus === "CLEAR" && r1.killSignal === false)

  // 2. The model says no stop, the register says stop.
  kandidaten = [kandidaat({})]
  sdk.reset(); sdk.antwoord = () => tekst(SCHOON)
  const r2 = await performReputationScan({ type: "natural_person", fullName: "Jan Voorbeeld", surname: "Voorbeeld", dob: "02-01-1970" })
  ok("a confirmed sanctions hit sets the stop signal in code", r2.killSignal === true && r2.scanStatus === "ADVERSE_FOUND", JSON.stringify({ k: r2.killSignal, s: r2.scanStatus }))
  ok("the stop is kept with its source", (r2.registerStops as { bron: string }[])?.[0]?.bron === "sancties")
  ok("the summary names the new kinds of listing", (r2.sanctionsScreening as Record<string, unknown>).hasWantedTopic === false && (r2.sanctionsScreening as Record<string, unknown>).hasSanctionTopic === true)

  // 3. A namesake with another date of birth: the code does not stop.
  kandidaten = [kandidaat({ birthDate: ["1955-05-05"] })]
  sdk.reset(); sdk.antwoord = () => tekst(SCHOON)
  const r3 = await performReputationScan({ type: "natural_person", fullName: "Jan Voorbeeld", surname: "Voorbeeld", dob: "02-01-1970" })
  ok("a namesake with another date of birth does not stop", r3.killSignal === false && r3.registerStops === undefined)

  // 4. A stop of the model itself stays.
  kandidaten = []
  sdk.reset(); sdk.antwoord = () => tekst(SCHOON.replace('"killSignal":false', '"killSignal":true'))
  const r4 = await performReputationScan({ type: "natural_person", fullName: "Jan Voorbeeld", surname: "Voorbeeld" })
  ok("a stop signal of the model is not taken away", r4.killSignal === true)

  // 5. A company goes through the insolvency register, on its KvK number.
  kandidaten = []
  cirKenmerken = ["01.vbd.26.9.F.1300.1.26"]
  cirActies.length = 0
  sdk.reset(); sdk.antwoord = () => tekst(SCHOON)
  const r5 = await performReputationScan({ type: "legal_entity", fullName: "Voorbeeld Vastgoed B.V.", company: "Voorbeeld Vastgoed B.V.", kvkNummer: "12345678" })
  ok("a company is searched in the insolvency register", cirActies.join(",") === "searchUndertaking,getCase", cirActies.join(","))
  ok("the model is told what the register answered", sdk.calls[0]?.prompt.includes("INSOLVENCY REGISTER CHECK: PERFORMED, ENTRY FOUND"))
  ok("a running bankruptcy of the company sets the stop signal", r5.killSignal === true && (r5.registerStops as { bron: string }[])?.[0]?.bron === "insolventie")
  ok("the result says the register was queried", (r5.insolventieCheck as Record<string, unknown>).performed === true && (r5.insolventieCheck as Record<string, unknown>).opNaam === false)

  // 6. A person without a date of birth is not searched in the insolvency register.
  cirActies.length = 0
  sdk.reset(); sdk.antwoord = () => tekst(SCHOON)
  const r6 = await performReputationScan({ type: "natural_person", fullName: "Jan Voorbeeld", surname: "Voorbeeld" })
  ok("a person without a date of birth is not searched", cirActies.length === 0 && (r6.insolventieCheck as Record<string, unknown>).performed === false)

  console.log(fails === 0 ? "\nAll tests passed." : `\n${fails} test(s) failed.`)
  process.exit(fails === 0 ? 0 : 1)
}
main()
