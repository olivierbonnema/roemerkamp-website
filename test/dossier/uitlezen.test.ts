// "Gegevens extraheren" in the portal itself: reading one document
// (lib/stuk-lezen.ts), reading a whole dossier and keeping the result
// (lib/dossier-uitlezen.ts), and the real route handlers
// (app/api/admin/trigger-analysis, app/api/admin/aanvragen/[id]/stukken, the
// DELETE of an aanvraag), against the in-memory database and stand-ins for
// SharePoint, the model and the pdf reader. No request leaves this test.
// Every name, address, parcel and number is made up.
//
// Run from the repo root:
//   npx tsx --tsconfig test/dossier/tsconfig.json test/dossier/uitlezen.test.ts
//
// What is guarded here:
//   1. Only an admin can start it, and only one run at a time per aanvraag.
//   2. Text is masked before it goes to the model; a BSN, an IBAN or the
//      number of an identity document never ends up in what is kept, also not
//      from a scan.
//   3. Only the fields of the kind are kept, in the shape that was asked for.
//   4. A document that was read and has not changed is not read (and paid
//      for) again.
//   5. Whatever goes wrong ends as a status the screen can show; nothing hangs.
//   6. Nothing here depends on the service on Railway any more.
//   7. Every document that is opened is measured (text or scan, pages) and
//      gets the kind the rules give it, read or not; a kind a colleague set by
//      hand stays; a run that only measures never asks the model.
import "../concepten/harness/setup"
import { fakeDb } from "../concepten/harness/fake-firestore"
import { fakeDrive } from "../concepten/harness/fake-graph"
import { activity } from "../concepten/harness/stubs/activity-log"
import { runAfter } from "../concepten/harness/stubs/next-server"
import { sdk, fout, geenSleutel, geenTegoed, tekst, type Call } from "./stubs/anthropic"
import { overzicht as kadasterOverzicht } from "./stubs/overzicht"
import { STUKSOORTEN, STUKSOORT, toonLijst, toonWaarde } from "../../lib/stuksoorten"
import { instructie, leesStuk, schoonVelden, soortUitNaam, gevuld, MAX_TEKENS_STUK, STUK_VERSIE } from "../../lib/stuk-lezen"
import { leesDossierUit, stukAlsTekst, type StukRecord } from "../../lib/dossier-uitlezen"
import { overzicht, stukBlok } from "../../lib/stukken-weergave"
import { POST as trigger } from "../../app/api/admin/trigger-analysis/route"
import { GET as stukkenRoute, POST as zetSoort } from "../../app/api/admin/aanvragen/[id]/stukken/route"
import { GET as metingRoute } from "../../app/api/admin/stukken-meting/route"
import { telStukken } from "../../lib/stukken-meting"
import { DELETE as verwijder } from "../../app/api/admin/aanvragen/[id]/route"

let fails = 0
const ok = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${extra ? ": " + extra : ""}`); if (!cond) fails++
}
const eq = (label: string, got: unknown, want: unknown) => ok(label, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)

/* ---------- the stand-in for SharePoint ---------- */
interface Bestand { id: string; name: string; size?: number; inhoud: string; kapot?: boolean }
let map: Bestand[] = []
let mapKapot = false
const downloads: string[] = []
const andere: string[] = []
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = new URL(String(input))
  if (u.host === "graph.microsoft.com") {
    const path = decodeURIComponent(u.pathname)
    let m: RegExpExecArray | null
    if ((m = /\/items\/([^/]+)\/children$/.exec(path)) && m[1] === "map1") {
      if (mapKapot) return new Response("{}", { status: 503 })
      return new Response(JSON.stringify({ value: map.map((b) => ({ id: b.id, name: b.name, size: b.size ?? b.inhoud.length, file: { mimeType: "" } })) }), { status: 200, headers: { "content-type": "application/json" } })
    }
    if ((m = /\/items\/([^/]+)\/content$/.exec(path))) {
      const b = map.find((x) => x.id === m![1])
      downloads.push(b?.name ?? m[1])
      if (!b || b.kapot) return new Response("", { status: 404 })
      return new Response(b.inhoud, { status: 200 })
    }
  }
  if (u.host !== "graph.microsoft.com" && u.host !== "login.microsoftonline.com") andere.push(u.host)
  return fakeDrive.fetch(input, init)
}) as typeof fetch

const AKTE = "het woonhuis met ondergrond en tuin, plaatselijk bekend 1234 AB Voorbeeldstad, Dorpsstraat 1, kadastraal bekend gemeente Voorbeeldstad, sectie B nummer 1234, groot drie are en twaalf centiare (3.12 a)"

// A deed of transfer as a pdf gives it: the description after a colon, ended by a semicolon.
const AKTE_TEKST = `AKTE VAN LEVERING\nHeden verschenen voor mij, mr. Anna Adelaar, notaris te Voorbeeldstad, de comparanten.\nTer uitvoering van de koopovereenkomst levert verkoper aan koper, die aanvaardt, het\nvolgende registergoed:\n${AKTE.replace("Voorbeeldstad, Dorpsstraat", "Voorbeeldstad,\nDorpsstraat")};\nverder ook te noemen: het gekochte.\nDe koopprijs bedraagt driehonderdtienduizend euro.`

// What the model answers for each document of the dossier below, by file name.
const ANTWOORDEN: Record<string, unknown> = {
  "paspoort.jpg": { type: "passport", confidence: 0.95, fields: { document_type: "passport", full_name: "Jan Jansen", date_of_birth: "1979-03-14", document_number: "NWH824R51", date_of_expiry: "2031-02-09" } },
  "bankafschrift.pdf": { type: "bank_statement", confidence: 0.9, fields: { account_holder: "J. Jansen", bank_name: "Voorbeeldbank", closing_balance: 12345, notable_transactions: "Storting van NL91 ABNA 0417 1643 00 op 3 maart", iban: "NL91ABNA0417164300" } },
  "Kadaster Eigendomsinformatie Voorbeeldstad B 1234 2026-12-07.pdf": {
    type: "ownership_proof", confidence: 0.5,
    fields: {
      cadastral_designation: "Voorbeeldstad B 1234", property_address: "Dorpsstraat 1, 1234 AB Voorbeeldstad", surface_area: 312, purchase_price: "310.000", purchase_year: 2019,
      owners: [{ name: "J. Jansen", right: "eigendom", share: "1/1" }], acquisition_deeds: [{ register: "Hyp4", deel_nummer: "12345/67", date: "2019-03-12" }], encumbrances: null,
    },
  },
  "Kadaster Hypotheekinformatie Voorbeeldstad B 1234 2026-12-07.pdf": {
    type: "kadaster_hypotheek", confidence: 0.99,
    fields: { cadastral_designation: "Voorbeeldstad B 1234", mortgages: [{ lender: "Voorbeeldbank N.V.", amount: 350000, date: "2019-03-12", deed: "Hyp3 54321/10" }, "rommel", { lender: null }], attachments: [] },
  },
  "Kadaster Akte Hyp4 12345-67 2026-12-08.pdf": { type: "akte_levering", confidence: 0.97, fields: { property_descriptions: [{ description: AKTE, cadastral_designation: "Voorbeeldstad B 1234" }], buyer_name: "J. Jansen", seller_name: "P. Pietersen", purchase_price: 310000, date_executed: "2019-03-12" } },
  "onbekend.pdf": { type: "iets_dat_niet_bestaat", confidence: 7, fields: { full_name: "x" } },
  "ID scan.pdf": { type: "passport", confidence: 0.8, fields: { document_type: "id_card", full_name: "Jan Jansen", document_number: "IX1234567" } },
}

function dossier(): Bestand[] {
  return [
    { id: "f1", name: "bankafschrift.pdf", inhoud: "PDF:Rekening NL91 ABNA 0417 1643 00 van J. Jansen, BSN 999970124, saldo EUR 12.345" },
    { id: "f2", name: "paspoort.jpg", inhoud: "jpeg-bytes" },
    { id: "f3", name: "ID scan.pdf", inhoud: "SCAN" },
    { id: "f4", name: "aanvraag-samenvatting.txt", inhoud: "Naam: Jan Jansen\nBedrag: 250000" },
    { id: "f5", name: "Kadaster Hypotheekinformatie Voorbeeldstad B 1234 2026-12-07.pdf", inhoud: "PDF:Hypothecair bericht object Voorbeeldstad B 1234 Hypotheek EUR 350.000 Voorbeeldbank N.V." },
    { id: "f6", name: "Kadaster Eigendomsinformatie Voorbeeldstad B 1234 2026-12-07.pdf", inhoud: "PDF:Kadastraal bericht eigendom Voorbeeldstad B 1234 Gerechtigde J. Jansen Koopsom EUR 310.000" },
    { id: "f7", name: "Kadaster Akte Hyp4 12345-67 2026-12-08.pdf", inhoud: `PDF:${AKTE_TEKST}` },
    { id: "f8", name: "beschadigd.pdf", inhoud: "geen pdf" },
    { id: "f9", name: "_upload_compleet_.txt", inhoud: "x" },
    { id: "f10", name: "Kadaster Kadastrale kaart Voorbeeldstad B 1234 2026-12-07.pdf", inhoud: "SCAN" },
    { id: "f11", name: "cijfers.xlsx", inhoud: "xx" },
    { id: "f12", name: "onbekend.pdf", inhoud: "PDF:Een brief over iets anders, met genoeg tekst om gelezen te worden." },
    { id: "f13", name: "Gegevensoverzicht-Jan_Jansen.pdf", inhoud: "PDF:een oud overzicht van de vorige dienst met genoeg tekst" },
  ]
}

const naamUit = (c: Call) => /^File name: (.+)$/m.exec(c.prompt)?.[1] ?? ""
const model = (_m: string, _p: string, c: Call) => tekst(JSON.stringify(ANTWOORDEN[naamUit(c)] ?? { type: "other", confidence: 0.3, fields: {} }))

async function seed(over: Record<string, unknown> = {}) {
  fakeDb.reset(); sdk.reset(); activity.length = 0; downloads.length = 0; andere.length = 0
  map = dossier(); mapKapot = false
  sdk.antwoord = model
  await fakeDb.collection("aanvragen").doc("a1").set({ naam: "Jan Jansen", driveFolderId: "map1", ...over })
}
const aanvraag = () => fakeDb.read("aanvragen", "a1")!
const record = (id: string) => fakeDb.read("aanvragen/a1/stukken", id) as StukRecord | undefined
const records = () => fakeDb.all("aanvragen/a1/stukken").map(([, d]) => d as StukRecord)

async function start(token = "tok-admin", body: Record<string, unknown> = { aanvraagId: "a1" }) {
  const res = await trigger(new Request("https://x.test/api/admin/trigger-analysis", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) }) as never)
  return { status: res.status, json: (await res.json()) as Record<string, any> }
}
async function lijst(token = "tok-admin", id = "a1") {
  const res = await stukkenRoute(new Request(`https://x.test/api/admin/aanvragen/${id}/stukken`, { headers: { Authorization: `Bearer ${token}` } }) as never, { params: Promise.resolve({ id }) })
  return { status: res.status, json: (await res.json()) as Record<string, any> }
}

async function main() {
  /* ---------- the kinds and their fields ---------- */
  const sleutels = STUKSOORTEN.map((s) => s.sleutel)
  ok("every kind has its own key", new Set(sleutels).size === sleutels.length && sleutels.length >= 44)
  ok("the documents of the Kadaster and the akte are kinds of their own", ["kadaster_eigendom", "kadaster_hypotheek", "akte_levering", "kadastrale_kaart"].every((k) => STUKSOORT[k]))
  ok("every field has a Dutch name and an explanation for the model", STUKSOORTEN.every((s) => s.naam && s.uitleg && s.velden.every((v) => v.naam && v.uitleg && !v.naam.includes("_"))))
  ok("a list says what one entry holds", STUKSOORTEN.every((s) => s.velden.every((v) => (v.soort === "lijst") === (Array.isArray(v.velden) && v.velden.length > 0))))
  ok("the omschrijving of an akte is asked for word for word", STUKSOORT.akte_levering.velden[0].velden![0].soort === "letterlijk")
  const alles = JSON.stringify(STUKSOORTEN) + instructie()
  ok("no dashes and no old name of the office anywhere in it", !/[\u2013\u2014]/.test(alles) && !/Lange Financieel/.test(alles))
  ok("the instruction names every kind", sleutels.every((k) => instructie().includes(`## ${k}:`)))
  ok("and is the same text every time, so the supplier can keep it", instructie() === instructie())

  eq("a number as the screen shows it", [toonWaarde(STUKSOORT.property_appraisal.velden[2], 1250000), toonWaarde(STUKSOORT.loan_agreement.velden[4], 7.5), toonWaarde(STUKSOORT.kadaster_eigendom.velden[5], 2019), toonWaarde(STUKSOORT.kadaster_eigendom.velden[2], 5237)], ["€ 1.250.000", "7,5 %", "2019", "5.237"])
  eq("a date, a yes, a fixed word and nothing", [toonWaarde(STUKSOORT.passport.velden[2], "1979-03-14"), toonWaarde(STUKSOORT.vve_documents.velden[4], true), toonWaarde(STUKSOORT.passport.velden[0], "id_card"), toonWaarde(STUKSOORT.passport.velden[1], null)], ["14-03-1979", "Ja", "Identiteitskaart", ""])
  eq("an entry with text that was copied word for word keeps that text apart", toonLijst(STUKSOORT.akte_levering.velden[0], [{ description: AKTE, cadastral_designation: "Voorbeeldstad B 1234" }, { description: AKTE }]), [`${AKTE}\n(Kadastrale aanduiding: Voorbeeldstad B 1234)`, AKTE])
  eq("a list, one line per entry", toonLijst(STUKSOORT.kadaster_hypotheek.velden[2], [{ lender: "Voorbeeldbank N.V.", amount: 350000, date: "2019-03-12", deed: null }]), ["Voorbeeldbank N.V., € 350.000, 12-03-2019"])

  /* ---------- the kind by the name of the file ---------- */
  eq("what the portal itself put in the dossier is known by its name", ["Kadaster Eigendomsinformatie Voorbeeldstad B 1234 2026-12-07.pdf", "Kadaster Hypotheekinformatie x.pdf", "Kadaster Akte Hyp4 1-2 2026-12-08.pdf", "Kadaster Kadastrale kaart x.pdf", "aanvraag-samenvatting.txt", "eigendomsbewijs.pdf"].map(soortUitNaam), ["kadaster_eigendom", "kadaster_hypotheek", "akte_levering", "kadastrale_kaart", "application_summary", null])

  /* ---------- only the fields of the kind, in the shape that was asked for ---------- */
  const schoon = schoonVelden(STUKSOORT.loan_agreement, { lender_name: "  Voorbeeldbank N.V. ", original_amount: "350.000,00", outstanding_balance: "€ 312500", interest_rate: "4,1", start_date: 20190312, collateral: ["x"], mortgage_rank: "", verzonnen: "weg" })
  eq("text is trimmed, amounts become numbers, the wrong shape becomes nothing", schoon, { lender_name: "Voorbeeldbank N.V.", borrower_name: null, original_amount: 350000, outstanding_balance: 312500, interest_rate: 4.1, start_date: "20190312", end_date: null, collateral: null, mortgage_rank: null })
  eq("a number the model wrote as words is not guessed at", schoonVelden(STUKSOORT.property_appraisal, { market_value: "circa 1,2 miljoen", forced_sale_value: Infinity }).market_value, null)
  eq("the Dutch way of writing a number is read the Dutch way", ["310.000", "1.250.000,50", "4,1", "1500", "7.5", "1.500", "12.34.56"].map((x) => schoonVelden(STUKSOORT.property_appraisal, { market_value: x }).market_value), [310000, 1250000.5, 4.1, 1500, 7.5, 1500, null])
  eq("a field that is a BSN, an IBAN or a document number is not kept", schoonVelden(STUKSOORT.passport, { full_name: "Jan Jansen", document_number: "NWH824R51" }), { document_type: null, full_name: "Jan Jansen", date_of_birth: null, document_number: null, date_of_expiry: null })
  eq("a masked token the model echoed is not kept either", schoonVelden(STUKSOORT.passport, { document_number: "[DOCNR-MASKED]", full_name: "[BSN-MASKED]." }).full_name, null)
  eq("inside a sentence it is masked and the sentence stays", schoonVelden(STUKSOORT.bank_statement, { notable_transactions: "Storting van NL91 ABNA 0417 1643 00 op 3 maart" }).notable_transactions, "Storting van [IBAN-MASKED] op 3 maart")
  eq("an empty list is an answer, no list is not", [schoonVelden(STUKSOORT.kadaster_hypotheek, { mortgages: [], attachments: "geen" }).mortgages, schoonVelden(STUKSOORT.kadaster_hypotheek, { mortgages: [], attachments: "geen" }).attachments], [[], null])
  eq("how many fields hold something", gevuld(schoonVelden(STUKSOORT.kadaster_hypotheek, { mortgages: [], cadastral_designation: "Voorbeeldstad B 1234" })), 2)
  eq("something that is no object gives empty fields", gevuld(schoonVelden(STUKSOORT.passport, "rommel")), 0)

  /* ---------- reading one document ---------- */
  sdk.reset()
  sdk.antwoord = () => tekst("```json\n" + JSON.stringify(ANTWOORDEN["bankafschrift.pdf"]) + "\n```")
  let uit = await leesStuk({ naam: "bankafschrift.pdf", tekst: "Rekening NL91 ABNA 0417 1643 00 van J. Jansen, BSN 999970124" })
  ok("text goes to the model masked", sdk.calls.length === 1 && !/0417 1643|999970124/.test(sdk.calls[0].prompt) && sdk.calls[0].prompt.includes("[IBAN-MASKED]") && sdk.calls[0].prompt.includes("[BSN-MASKED]") && sdk.calls[0].bijlage === "")
  ok("with the fixed instruction, marked to be kept by the supplier", sdk.calls[0].systeem === instructie() && sdk.calls[0].cache)
  ok("the kind and its fields come back; a field the kind does not have is dropped", uit.ok && uit.soort === "bank_statement" && uit.velden.closing_balance === 12345 && !("iban" in uit.velden) && uit.zekerheid === 0.9)
  uit = await leesStuk({ naam: "lang.pdf", tekst: "woord ".repeat(MAX_TEKENS_STUK) })
  ok("a very long document: its first part goes, and that is known", uit.ok && uit.ingekort && sdk.calls[1].prompt.length < MAX_TEKENS_STUK + 500)
  sdk.antwoord = () => tekst(JSON.stringify(ANTWOORDEN["onbekend.pdf"]))
  uit = await leesStuk({ naam: "onbekend.pdf", tekst: "een brief" })
  ok("a kind that does not exist is 'overig', and a wild certainty is cut to 1", uit.ok && uit.soort === "other" && uit.zekerheid === 1 && gevuld(uit.velden) === 0)
  sdk.antwoord = () => tekst(JSON.stringify(ANTWOORDEN["Kadaster Eigendomsinformatie Voorbeeldstad B 1234 2026-12-07.pdf"]))
  uit = await leesStuk({ naam: "Kadaster Eigendomsinformatie Voorbeeldstad B 1234 2026-12-07.pdf", tekst: "Kadastraal bericht eigendom" })
  ok("a document known by its name keeps that kind, whatever the model says", uit.ok && uit.soort === "kadaster_eigendom" && uit.zekerheid === 1 && /known to be of the kind "kadaster_eigendom"/.test(sdk.calls.at(-1)!.prompt))
  ok("and its fields are read as that kind", uit.ok && uit.velden.purchase_price === 310000 && JSON.stringify(uit.velden.owners) === '[{"name":"J. Jansen","right":"eigendom","share":"1/1"}]' && JSON.stringify(uit.velden.acquisition_deeds) === '[{"register":"Hyp4","deel_nummer":"12345/67","date":"2019-03-12"}]')
  sdk.antwoord = () => tekst(JSON.stringify(ANTWOORDEN["ID scan.pdf"]))
  uit = await leesStuk({ naam: "ID scan.pdf", bijlage: { soort: "pdf", mediaType: "application/pdf", data: Buffer.from("scan-bytes") } })
  ok("a scan goes to the model as the document itself", sdk.calls.at(-1)!.bijlage === "pdf" && sdk.calls.at(-1)!.bijlageBytes === 10 && /scan or a photo/.test(sdk.calls.at(-1)!.prompt))
  ok("the number on it comes back from the model and is not kept", uit.ok && uit.velden.full_name === "Jan Jansen" && uit.velden.document_number === null && uit.velden.document_type === "id_card")
  sdk.antwoord = () => tekst("Dat kan ik niet lezen.")
  uit = await leesStuk({ naam: "x.pdf", tekst: "iets" })
  ok("an answer that is no JSON", !uit.ok && uit.reden === "antwoord" && /niet leesbaar/.test(uit.uitleg))
  sdk.antwoord = () => fout(413)
  uit = await leesStuk({ naam: "x.pdf", bijlage: { soort: "pdf", mediaType: "application/pdf", data: Buffer.from("x") } })
  ok("a document the supplier does not take", !uit.ok && uit.reden === "bijlage" && /te groot|pagina/.test(uit.uitleg))
  sdk.antwoord = () => fout(400)
  uit = await leesStuk({ naam: "x.pdf", bijlage: { soort: "pdf", mediaType: "application/pdf", data: Buffer.from("x") } })
  ok("a scan the supplier refuses says the same", !uit.ok && uit.reden === "bijlage")

  /* ---------- who may start it ---------- */
  await seed()
  eq("without a login", (await start("")).status, 401)
  eq("a partner", (await start("tok-A")).status, 401)
  eq("an unknown aanvraag", (await start("tok-admin", { aanvraagId: "bestaat-niet" })).status, 404)
  eq("no aanvraag", (await start("tok-admin", {})).status, 400)
  ok("nothing was read for any of them", downloads.length === 0 && sdk.calls.length === 0 && aanvraag().analysisStatus === undefined)
  await seed({ driveFolderId: "" })
  eq("an aanvraag without a dossier folder is refused in words", [(await start()).status, aanvraag().analysisStatus], [400, undefined])

  /* ---------- a whole dossier ---------- */
  await seed()
  let t = await start()
  eq("the button gets its answer at once", [t.status, t.json.ok], [200, true])
  ok("the aanvraag says the documents are being read, with the start recorded", aanvraag().analysisStatus === "analyzing" && typeof aanvraag().analysisStartedAt === "number" && aanvraag().analysisError === null)
  eq("a second press while it runs is refused", [(await start()).status, (await start()).json.code], [409, "bezig"])
  ok("the start is in the log, once", activity.length === 1 && activity[0].action === "analysis_triggered")
  await runAfter()
  eq("when it is done the aanvraag says so, with the counts", [aanvraag().analysisStatus, aanvraag().analysisError, aanvraag().documentsProcessed, aanvraag().documentsExtracted, aanvraag().analysisRest, typeof aanvraag().analysisReadyAt], ["data_ready", null, 11, 6, 0, "number"])
  ok("nothing was asked of any other service", andere.length === 0)
  ok("when the reading is done the checklist of the aanvraag is brought up to date, by the rules alone", fakeDb.all("aanvragen/a1/checklijst").length > 5 && fakeDb.all("aanvragen/a1/checklijst").every(([, d]) => d.soort === "uitkomst" && d.bron === "systeem") && typeof (aanvraag().checklijstStand as { op?: unknown } | undefined)?.op === "number", String(fakeDb.all("aanvragen/a1/checklijst").length))
  eq("the portal's own files are not read: its marker and an old Gegevensoverzicht", [downloads.includes("_upload_compleet_.txt"), downloads.includes("Gegevensoverzicht-Jan_Jansen.pdf"), record("f9"), record("f13")], [false, false, undefined, undefined])
  eq("the map and the summary are known by their name: not fetched, not sent to the model", [downloads.includes("aanvraag-samenvatting.txt"), downloads.some((d) => d.startsWith("Kadaster Kadastrale kaart")), record("f10")?.soort, record("f10")?.wijze, record("f4")?.soort], [false, false, "kadastrale_kaart", "naam", "application_summary"])
  eq("the model was asked once per document it is needed for; the akte is read by rule", sdk.calls.map(naamUit).sort(), ["ID scan.pdf", "Kadaster Eigendomsinformatie Voorbeeldstad B 1234 2026-12-07.pdf", "Kadaster Hypotheekinformatie Voorbeeldstad B 1234 2026-12-07.pdf", "bankafschrift.pdf", "onbekend.pdf", "paspoort.jpg"])
  eq("text as text, the scan and the photo as themselves", sdk.calls.map((c) => [naamUit(c).slice(0, 8), c.bijlage]).sort(), [["ID scan.", "pdf"], ["Kadaster", ""], ["Kadaster", ""], ["bankafsc", ""], ["onbekend", ""], ["paspoort", "afbeelding"]])
  ok("no BSN, IBAN or passport number went to the model in text", sdk.calls.every((c) => !/999970124|0417 1643|NWH824R51/.test(c.prompt)))

  const hyp = record("f5")!
  eq("the hypotheekinformatie: every mortgage as a row, rubbish dropped, no beslag as an empty list", [hyp.soort, hyp.wijze, hyp.velden?.mortgages, hyp.velden?.attachments], ["kadaster_hypotheek", "tekst", [{ lender: "Voorbeeldbank N.V.", amount: 350000, date: "2019-03-12", deed: "Hyp3 54321/10", right: null, also_on: null }], []])
  eq("the akte: the omschrijving word for word, cut out by rule without the model", [(record("f7")!.velden!.property_descriptions as any[])[0], record("f7")!.wijze, record("f7")!.model, record("f7")!.velden!.buyer_name], [{ description: AKTE, cadastral_designation: "Voorbeeldstad B 1234" }, "regel", undefined, null])
  eq("the eigendomsinformatie: known by its name though the model called it something else", [record("f6")!.soort, record("f6")!.zekerheid], ["kadaster_eigendom", 1])
  eq("the photo: read, and the passport number is not kept", [record("f2")!.wijze, record("f2")!.velden?.full_name, record("f2")!.velden?.document_number], ["afbeelding", "Jan Jansen", null])
  eq("the bank statement: the IBAN inside a sentence is masked", record("f1")!.velden?.notable_transactions, "Storting van [IBAN-MASKED] op 3 maart")
  ok("nothing that is kept holds a BSN, an IBAN or a document number", !/999970124|0417 ?1643|NWH824R51|IX1234567/.test(JSON.stringify(records())))
  eq("a document that cannot be opened is recorded as not read", [record("f8")?.status, record("f8")?.reden], ["niet_gelezen", "fout"])
  ok("a kind of file the portal cannot read is recorded too, under its name", records().some((r) => r.naam === "cijfers.xlsx" && r.status === "niet_gelezen" && r.reden === "soort"))
  ok("every record carries the version of the kinds and when it was read", records().every((r) => r.versie === STUK_VERSIE && typeof r.gelezenOp === "number"))

  /* ---------- the window ---------- */
  eq("only an admin sees what was read", [(await lijst("")).status, (await lijst("tok-A")).status, (await lijst("tok-admin", "bestaat-niet")).status], [401, 401, 404])
  const l = await lijst()
  eq("the window is told where the reading stands", [l.json.status, l.json.fout, typeof l.json.gelezenOp], ["data_ready", null, "number"])
  eq("identity first, then the onderpand, what was not read last", l.json.stukken.map((r: StukRecord) => r.soort ?? "niet").filter((x: string, i: number, a: string[]) => a.indexOf(x) === i), ["passport", "bank_statement", "kadaster_eigendom", "kadaster_hypotheek", "akte_levering", "application_summary", "other", "kadastrale_kaart", "niet"])
  eq("an aanvraag without an onderpand gives the window no onderpanden", l.json.onderpanden, [])
  fakeDb.collection("aanvragen").doc("a1").update({ objects: [{ adres: "Dorpsstraat 1", postcode: "1234 AB", plaats: "Voorbeeldstad" }, { adres: "Kerkweg 12", postcode: "", plaats: "Voorbeeldstad" }, { adres: "", postcode: "", plaats: "Nergens" }] })
  eq("the window is told the addresses of the onderpanden, in the order of the aanvraag", (await lijst()).json.onderpanden, ["Dorpsstraat 1, 1234 AB Voorbeeldstad", "Kerkweg 12, Voorbeeldstad"])
  const o = overzicht(l.json.stukken)
  eq("blocks for what holds fields, a line for what was only recognised, a list of what was not read", [o.blokken.map((b) => b.titel), o.herkend.map((h) => h.soort), o.nietGelezen.map((n) => n.naam).sort()], [
    ["Identiteitsbewijs", "Identiteitsbewijs", "Bankafschrift", "Eigendomsinformatie Kadaster", "Hypotheekinformatie Kadaster", "Akte van levering"],
    ["Aanvraagsamenvatting", "Overig document", "Kadastrale kaart"], ["beschadigd.pdf", "cijfers.xlsx"],
  ])
  const hypBlok = o.blokken.find((b) => b.titel === "Hypotheekinformatie Kadaster")!
  eq("a block shows its fields under Dutch names", hypBlok.rijen, [{ naam: "Kadastrale aanduiding", waarde: "Voorbeeldstad B 1234" }, { naam: "Hypotheken", waarde: "", regels: ["Voorbeeldbank N.V., € 350.000, 12-03-2019, Hyp3 54321/10"] }, { naam: "Beslagen", waarde: "Geen" }])
  ok("a scan and a photo carry the note to check them", o.blokken.filter((b) => b.titel === "Identiteitsbewijs").every((b) => b.opmerkingen.some((x) => /De AI heeft het stuk zelf bekeken/.test(x))))
  const los = (over: Partial<StukRecord>) => stukBlok({ itemId: "x", naam: "x.pdf", grootte: 1, versie: STUK_VERSIE, status: "gelezen", soort: "property_appraisal", zekerheid: 0.9, velden: { market_value: 500000 }, wijze: "tekst", gelezenOp: 1, ...over })!
  eq("a plain document has no notes", los({}).opmerkingen, [])
  ok("a document the model was not sure about says so", los({ zekerheid: 0.4 }).opmerkingen.some((x) => /niet zeker/.test(x)))
  ok("a long document says only its first part was read", los({ ingekort: true }).opmerkingen.some((x) => /eerste deel/.test(x)))
  ok("a document nothing was found in says so", los({ velden: {} }).opmerkingen.some((x) => /geen gegevens/.test(x)) && los({ velden: {} }).rijen.length === 0)
  eq("a record that was not read is no block", stukBlok({ itemId: "x", naam: "x.pdf", grootte: 1, versie: 1, status: "niet_gelezen", reden: "fout", gelezenOp: 1 }), null)
  eq("what was read, as text for the termsheet", stukAlsTekst(record("f5")!), "Soort stuk: Hypotheekinformatie Kadaster\nKadastrale aanduiding: Voorbeeldstad B 1234\nHypotheken:\n  - Voorbeeldbank N.V., € 350.000, 12-03-2019, Hyp3 54321/10\nBeslagen: geen")

  /* ---------- reading with the model switched off (lib/ai-lezen.ts) ---------- */
  {
    process.env.AI_STUKKEN_LEZEN = "uit"
    sdk.calls = []
    fakeDb.collection("aanvragen").doc("a1").update({ analysisStartedAt: Date.now() - 10 * 60 * 1000 })
    eq("switched off: a run can still be started", (await start("tok-admin", { aanvraagId: "a1", opnieuw: true })).status, 200)
    await runAfter()
    eq("switched off: nothing is sent to the model", sdk.calls.length, 0)
    eq("switched off: the run ends well, with nothing left for a next run and no error", [aanvraag().analysisStatus, aanvraag().analysisError, aanvraag().analysisRest], ["data_ready", null, 0])
    const uit = (await lijst()).json.stukken as StukRecord[]
    // The hypotheekinformatie of this dossier is not in the shape of the Kadaster, so the rule leaves it to the model.
    eq("switched off: what a rule reads is read, without the model", uit.filter((r) => r.status === "gelezen").map((r) => `${r.soort}:${r.wijze}`).sort(), ["akte_levering:regel", "application_summary:naam", "kadastrale_kaart:naam"])
    ok("switched off: every document that needs the model is named as not read for that reason", uit.filter((r) => r.reden === "ai_uit").length >= 4 && uit.filter((r) => r.reden === "ai_uit").every((r) => r.status === "niet_gelezen" && r.uitleg === "het lezen door de AI staat uit"), JSON.stringify(uit.map((r) => [r.naam, r.status, r.reden])))
    ok("switched off: no document is recorded as a failure of the model", !uit.some((r) => r.reden === "ai"))
    const ou = overzicht(uit)
    ok("switched off: the window lists those documents apart, not under what went wrong", ou.aiUit.length === uit.filter((r) => r.reden === "ai_uit").length && !ou.nietGelezen.some((n) => /AI/.test(n.reden)), JSON.stringify(ou.nietGelezen))
    // On again: the same documents are read by the model in the next run, without "opnieuw".
    process.env.AI_STUKKEN_LEZEN = "aan"
    sdk.calls = []
    fakeDb.collection("aanvragen").doc("a1").update({ analysisStartedAt: Date.now() - 10 * 60 * 1000 })
    await start("tok-admin", { aanvraagId: "a1" })
    await runAfter()
    ok("switched on again: a plain run reads what was left, and not what the rules had read", sdk.calls.length >= 4 && !(await lijst()).json.stukken.some((r: StukRecord) => r.reden === "ai_uit"), String(sdk.calls.length))
  }

  /* ---------- reading everything again, as the button in the window asks ---------- */
  sdk.calls = []
  fakeDb.collection("aanvragen").doc("a1").update({ analysisStartedAt: Date.now() - 10 * 60 * 1000 })
  eq("an aanvraag that was read before can be started again", (await start("tok-admin", { aanvraagId: "a1", opnieuw: true })).status, 200)
  eq("while it runs the window is told so", (await lijst()).json.status, "analyzing")
  await runAfter()
  eq("every document is read again, also what was read before", [sdk.calls.length, aanvraag().analysisStatus, (await lijst()).json.status], [6, "data_ready", "data_ready"])

  /* ---------- pressing it again ---------- */
  sdk.calls = []; downloads.length = 0
  fakeDb.collection("aanvragen").doc("a1").update({ analysisStartedAt: Date.now() - 10 * 60 * 1000 })
  await start(); await runAfter()
  eq("only the document that failed is tried again; nothing is asked of the model", [downloads, sdk.calls.length, aanvraag().analysisStatus, aanvraag().documentsExtracted], [["beschadigd.pdf"], 0, "data_ready", 6])
  map.find((b) => b.id === "f1")!.inhoud += " en een nieuwe regel"
  map = map.filter((b) => b.id !== "f12")
  map.push({ id: "f20", name: "taxatierapport.pdf", inhoud: "PDF:Taxatierapport marktwaarde EUR 500.000 per 1 december 2026" })
  sdk.calls = []
  await leesDossierUit("a1")
  eq("a changed document and a new one are read; the rest is left", sdk.calls.map(naamUit).sort(), ["bankafschrift.pdf", "taxatierapport.pdf"])
  eq("the record of a document that left the folder goes away", [record("f12"), aanvraag().documentsProcessed], [undefined, 11])
  sdk.calls = []
  await leesDossierUit("a1", { opnieuw: true })
  eq("'opnieuw' reads everything again", sdk.calls.length, 6)

  /* ---------- hypotheekinformatie of the Kadaster, by rule ---------- */
  await seed()
  const HYP = kadasterOverzicht({ aanduiding: "Voorbeeldstad B 1234", locatie: "Dorpsstraat 1", plaats: "1234 AB Voorbeeldstad", hypotheken: [
    { stuk: "Hyp3 61001/116", dag: "31-12-2010", bedrag: "\u20ac 750.000", houder: "Voorbeeldbank N.V.", ookOp: "Voorbeelddorp L 51" },
    { stuk: "Hyp3 79001/179", dag: "14-10-2020", bedrag: "\u20ac 100.000", houder: "Tweede Holding B.V." },
  ] })
  map = [{ id: "h1", name: "Kadaster Hypotheekinformatie Voorbeeldstad B 1234 2026-12-07.pdf", inhoud: `PDF:${HYP}` }, { id: "h2", name: "hypotheken uit mijn kadaster.pdf", inhoud: `PDF:${HYP}` }]
  sdk.antwoord = () => geenTegoed()
  const hr = await leesDossierUit("a1")
  eq("an overview in the Kadaster's own shape is read without the model, whatever the file is called and also with no credit", [hr.ok, sdk.calls.length, record("h1")?.wijze, record("h2")?.soort, record("h2")?.wijze, aanvraag().analysisStatus], [true, 0, "regel", "kadaster_hypotheek", "regel", "data_ready"])
  eq("the object, the day of the overview and every mortgage with lender, amount, day, stuk, right and other objects", record("h1")?.velden, {
    cadastral_designation: "Voorbeeldstad B 1234", property_address: "Dorpsstraat 1, 1234 AB Voorbeeldstad",
    mortgages: [
      { lender: "Voorbeeldbank N.V.", amount: 750000, date: "2010-12-31", deed: "Hyp3 61001/116", right: "Eigendom", also_on: "Voorbeelddorp L 51" },
      { lender: "Tweede Holding B.V.", amount: 100000, date: "2020-10-14", deed: "Hyp3 79001/179", right: "Eigendom", also_on: null },
    ],
    attachments: [], reference_date: "2026-12-07",
  })
  eq("nothing to warn about", [record("h1")?.letOp, stukBlok(record("h1")!)?.opmerkingen, stukBlok(record("h1")!)?.zonderAi], [undefined, [], true])
  map = [{ id: "h3", name: "Kadaster Hypotheekinformatie Voorbeeldstad B 1234 2026-12-07.pdf", inhoud: `PDF:${kadasterOverzicht({ aanduiding: "Voorbeeldstad B 1234", locatie: "Dorpsstraat 1", plaats: "1234 AB Voorbeeldstad", hypotheken: [{ stuk: "Hyp3 61001/116", dag: "31-12-2010", bedrag: "\u20ac 750.000", houder: "Voorbeeldbank N.V." }], extra: "BESLAG\nAfkomstig uit stuk Hyp3 80001/5\nIngeschreven op 02-02-2024 om 09:00\nBeslaglegger Ontvanger Voorbeeldstad\n" })}` }]
  await leesDossierUit("a1")
  ok("an overview with a beslag is still read by rule, and the window says to read the document itself", record("h3")?.wijze === "regel" && (record("h3")?.velden?.attachments as any[]).length === 1 && stukBlok(record("h3")!)!.opmerkingen.some((x) => x === "Let op: er staat een beslag in. Lees het stuk zelf."))

  /* ---------- a deed the rule is not sure of goes to the model ---------- */
  await seed()
  map = [{ id: "v1", name: "Kadaster Akte Hyp4 12345-67 2026-12-08.pdf", inhoud: `PDF:AKTE VAN LEVERING Heden verschenen voor mij, notaris, de comparanten. Verkoper levert aan koper ${AKTE} en meer` }]
  await leesDossierUit("a1")
  eq("the model is asked, and its answer is kept", [sdk.calls.map(naamUit), record("v1")?.wijze, (record("v1")?.velden?.property_descriptions as any[])?.[0]?.description], [["Kadaster Akte Hyp4 12345-67 2026-12-08.pdf"], "tekst", AKTE])
  await seed()
  map = [{ id: "v2", name: "transportakte woonhuis.pdf", inhoud: `PDF:${AKTE_TEKST}` }]
  await leesDossierUit("a1")
  eq("a deed of transfer under any name is recognised by what it says, without the model", [sdk.calls.length, record("v2")?.soort, record("v2")?.wijze], [0, "akte_levering", "regel"])
  await seed(); sdk.antwoord = () => geenTegoed()
  map = [{ id: "v2", name: "transportakte woonhuis.pdf", inhoud: `PDF:${AKTE_TEKST}` }]
  const zonder = await leesDossierUit("a1")
  ok("with the account of the model out of credit the akte is still read", zonder.ok && record("v2")?.status === "gelezen" && aanvraag().analysisStatus === "data_ready" && aanvraag().documentsExtracted === 1)

  /* ---------- time runs out ---------- */
  await seed()
  let klok = 0
  let r = await leesDossierUit("a1", { nu: () => (klok += 30_000), budgetMs: 100_000 })
  ok("a run that runs out of time stops taking on documents and says how many are left", r.ok && r.over > 0 && r.nieuwGelezen > 0 && aanvraag().analysisStatus === "data_ready" && aanvraag().analysisRest === r.over)
  const eerst = r.nieuwGelezen
  r = await leesDossierUit("a1")
  ok("the next run picks up the rest and leaves what was read", r.ok && r.over === 0 && r.nieuwGelezen + eerst === 9 && aanvraag().analysisRest === 0)
  eq("the window is told how many are left", (await lijst()).json.over, 0)

  /* ---------- the model cannot be asked ---------- */
  await seed()
  sdk.antwoord = (m, p, c) => (naamUit(c).startsWith("Kadaster Hypotheek") ? model(m, p, c) : fout(401))
  r = await leesDossierUit("a1")
  ok("a refused key stops the run", !r.ok && sdk.calls.length <= 8)
  ok("the aanvraag says why, and that one document was read", aanvraag().analysisStatus === "error" && /sleutel/.test(aanvraag().analysisError) && /wel gelezen\.$/.test(aanvraag().analysisError))
  ok("what was read is kept; a document the model was never asked about is not marked as unreadable", record("f5")?.status === "gelezen" && record("f1") === undefined)
  sdk.antwoord = () => fout(404, "NotFoundError")
  await seed(); sdk.antwoord = () => fout(404, "NotFoundError")
  r = await leesDossierUit("a1")
  ok("every model retired: an error that says so", !r.ok && aanvraag().analysisStatus === "error" && /niet meer geleverd/.test(aanvraag().analysisError))
  await seed()
  sdk.antwoord = (m, p, c) => (naamUit(c) === "onbekend.pdf" ? fout(500) : model(m, p, c))
  r = await leesDossierUit("a1")
  eq("one document the model chokes on does not stop the others", [r.ok, record("f12")?.status, record("f12")?.reden, aanvraag().analysisStatus, aanvraag().documentsExtracted], [true, "niet_gelezen", "ai", "data_ready", 6])

  /* ---------- the account of the model: no credit, no key, or an error nobody foresaw ---------- */
  // 2026-12-08, the first real run: every document came back as "De AI gaf een
  // fout terug" and the aanvraag said the overview was ready.
  await seed(); sdk.antwoord = () => geenTegoed()
  r = await leesDossierUit("a1")
  ok("no credit left: the run stops at the first answer", !r.ok && sdk.calls.length <= 4, String(sdk.calls.length))
  const naFout = await lijst()
  ok("the window gets the reason of a run that failed", naFout.json.status === "error" && /tegoed .* is op/.test(naFout.json.fout))
  ok("the aanvraag says the credit is used up and where to add it", aanvraag().analysisStatus === "error" && /tegoed .* is op/.test(aanvraag().analysisError) && /console\.anthropic\.com/.test(aanvraag().analysisError))
  ok("no document is marked as unreadable for it", records().every((x) => x.reden !== "ai"))
  await seed(); sdk.antwoord = () => geenSleutel()
  r = await leesDossierUit("a1")
  ok("no key: the same, and it names the setting", !r.ok && sdk.calls.length <= 4 && /sleutel .* ontbreekt/.test(aanvraag().analysisError) && /ANTHROPIC_API_KEY/.test(aanvraag().analysisError))
  await seed(); sdk.antwoord = () => fout(500, "InternalServerError", "500 the supplier has a problem, key sk-ant-api03-abcdefgh1234")
  r = await leesDossierUit("a1")
  ok("an error nobody foresaw, on one document after another: the run gives up after three", !r.ok && sdk.calls.length >= 3 && sdk.calls.length <= 6, String(sdk.calls.length))
  ok("and the aanvraag carries what the supplier said", aanvraag().analysisStatus === "error" && /De AI gaf een fout terug\. \(500 500 the supplier has a problem/.test(aanvraag().analysisError), aanvraag().analysisError)
  ok("without anything that looks like a key", !/sk-ant/.test(JSON.stringify([aanvraag(), records()])) && /\[sleutel\]/.test(aanvraag().analysisError))
  sdk.reset()
  sdk.antwoord = (m) => (m === "claude-sonnet-5-5" ? fout(400, "BadRequestError", "400 this model does not take that") : tekst(JSON.stringify(ANTWOORDEN["bankafschrift.pdf"])))
  uit = await leesStuk({ naam: "bankafschrift.pdf", tekst: "een afschrift" })
  ok("a request the first model refuses is tried on the second", uit.ok && uit.model === "claude-sonnet-4-6" && sdk.calls.length === 2)
  sdk.antwoord = () => geenTegoed()
  uit = await leesStuk({ naam: "scan.pdf", bijlage: { soort: "pdf", mediaType: "application/pdf", data: Buffer.from("x") } })
  ok("no credit is not mistaken for a scan the supplier refuses", !uit.ok && uit.reden === "tegoed" && sdk.calls.length === 3)

  /* ---------- the folder ---------- */
  await seed(); mapKapot = true
  r = await leesDossierUit("a1")
  ok("a folder that cannot be opened ends as an error in words", !r.ok && aanvraag().analysisStatus === "error" && /SharePoint/.test(aanvraag().analysisError))
  await seed(); map = [{ id: "m", name: "_marker_.txt", inhoud: "x" }]
  r = await leesDossierUit("a1")
  ok("an empty folder says there is nothing to read", !r.ok && /geen stukken/.test(aanvraag().analysisError))
  await seed()
  fakeDb.failures["get:aanvragen"] = 1
  r = await leesDossierUit("a1")
  ok("a database that fails does not throw", !r.ok)
  r = await leesDossierUit("bestaat-niet")
  ok("an aanvraag that is gone does not throw and creates nothing", !r.ok && fakeDb.read("aanvragen", "bestaat-niet") === undefined)

  /* ---------- measuring and recognising without the model ---------- */
  {
    const JAARREKENING = "PDF:Jaarrekening 2025 Voorbeeld Vastgoed B.V. te Voorbeeldstad. Samenstellingsverklaring. Balans per 31 december 2025. Winst-en-verliesrekening over 2025. Vaste activa. Vlottende activa. Eigen vermogen. Kortlopende schulden."
    const eigen = (): Bestand[] => [
      { id: "g1", name: "stuk 1.pdf", inhoud: JAARREKENING },
      { id: "g2", name: "Taxatierapport Kerklaan 5.pdf", inhoud: "SCAN" },
      { id: "g3", name: "brief.pdf", inhoud: "PDF:Geachte heer Jansen, hierbij ontvangt u de gevraagde stukken. Met vriendelijke groet, het kantoor." },
      { id: "g4", name: "foto.jpg", inhoud: "jpeg-bytes" },
      { id: "g5", name: "aanvraag-samenvatting.txt", inhoud: "Naam: Jan Jansen" },
    ]
    const soort = async (token: string, body: unknown, id = "a1") => {
      const res = await zetSoort(new Request(`https://x.test/api/admin/aanvragen/${id}/stukken`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) }) as never, { params: Promise.resolve({ id }) })
      return { status: res.status, json: (await res.json()) as Record<string, any> }
    }
    const meting = async (token = "tok-admin") => {
      const res = await metingRoute(new Request("https://x.test/api/admin/stukken-meting", { headers: { Authorization: `Bearer ${token}` } }) as never)
      return { status: res.status, json: (await res.json()) as Record<string, any>, tekst: "" }
    }
    process.env.AI_STUKKEN_LEZEN = "uit"
    await seed(); map = eigen()
    await leesDossierUit("a1")
    eq("with the model off nothing is sent to it", sdk.calls.length, 0)
    eq("a document with text is measured and recognised by the rules, and stays not read", [record("g1")?.status, record("g1")?.reden, record("g1")?.herkend?.soort, record("g1")?.herkend?.wijze, record("g1")?.meting?.vorm, (record("g1")?.meting?.tekens || 0) > 100, record("g1")?.meting?.paginas], ["niet_gelezen", "ai_uit", "annual_accounts", "regel", "pdf", true, 1])
    ok("what it was recognised by is kept as fixed phrases, never a name of the document", (record("g1")?.herkend?.treffers || []).includes("jaarrekening") && !JSON.stringify(record("g1")?.herkend).includes("voorbeeld vastgoed"), JSON.stringify(record("g1")?.herkend))
    eq("a scan has only its file name to go on, and says so", [record("g2")?.herkend?.soort, record("g2")?.herkend?.wijze, record("g2")?.meting?.vorm, record("g2")?.meting?.tekens, record("g2")?.meting?.paginas], ["property_appraisal", "naam", "pdf", 0, 3])
    eq("a letter is no kind: not recognised, but measured", [record("g3")?.herkend, record("g3")?.meting?.vorm, (record("g3")?.meting?.tekens || 0) > 40], [undefined, "pdf", true])
    eq("a photo is measured as a photo", [record("g4")?.meting?.vorm, record("g4")?.herkend], ["afbeelding", undefined])

    eq("a partner cannot set a kind", (await soort("tok-A", { stuk: "g3", soort: "rental_agreement" })).status, 401)
    eq("a kind that does not exist is refused", [(await soort("tok-admin", { stuk: "g3", soort: "iets" })).status, (await soort("tok-admin", { stuk: "g3" })).status, (await soort("tok-admin", { stuk: "a/b", soort: "" })).status], [400, 400, 400])
    eq("a document that is not in the dossier is a 404", (await soort("tok-admin", { stuk: "bestaat-niet", soort: "rental_agreement" })).status, 404)
    const gezet = await soort("tok-admin", { stuk: "g3", soort: "rental_agreement" })
    eq("a colleague sets the kind of a document by hand, with a name", [gezet.status, record("g3")?.herkend?.soort, record("g3")?.herkend?.wijze, record("g3")?.herkend?.door, record("g3")?.status], [200, "rental_agreement", "hand", "beheer@beheer.test", "niet_gelezen"])
    ok("setting a kind is in the log, without the name of the document", activity.some((a) => a.action === "stuk_soort_gezet" && a.targetId === "a1") && !JSON.stringify(activity).includes("brief"))
    await soort("tok-admin", { stuk: "g2", soort: "" })
    await leesDossierUit("a1")
    eq("a kind set by hand stays when the dossier is read again, also 'none of these'", [record("g3")?.herkend?.soort, record("g3")?.herkend?.wijze, record("g2")?.herkend?.soort, record("g2")?.herkend?.wijze, record("g1")?.herkend?.wijze], ["rental_agreement", "hand", "", "hand", "regel"])

    const m = telStukken(records())
    eq("the measurement counts form and kind; the portal's own summary is left out", [m.stukken, m.vorm, m.bekend, m.onbekend], [4, { tekst: 2, scan: 1, foto: 1, onbekend: 0 }, { gelezen: 0, regel: 1, naam: 0, hand: 2, onbekend: 1 }, { metTekst: 0, zonderTekst: 2 }])
    eq("per kind: how many, and how many of those have no text; most first, then by name", m.perSoort.map((x) => [x.naam, x.aantal, x.zonderTekst]), [["Huurovereenkomst", 1, 0], ["Jaarrekening", 1, 0]])
    eq("the measurement is for the office only", (await meting("tok-A")).status, 401)
    const mr = await meting()
    eq("the route gives the same counts and which dossiers there are", [mr.status, mr.json.metMap, mr.json.gemeten, mr.json.meting.stukken, mr.json.dossiers], [200, 1, 1, 4, [{ id: "a1", bezig: false }]])
    ok("no name of a document or of the aanvraag is in the measurement", !/brief|Taxatierapport|Kerklaan|Jansen|stuk 1/.test(JSON.stringify(mr.json)), JSON.stringify(mr.json).slice(0, 300))

    // A run that only measures never asks the model, also when reading with the model is on.
    process.env.AI_STUKKEN_LEZEN = "aan"
    await seed(); map = eigen()
    sdk.calls = []
    eq("a run that only measures can be started", (await start("tok-admin", { aanvraagId: "a1", zonderAi: true })).status, 200)
    await runAfter()
    eq("it asks the model nothing and still measures and recognises", [sdk.calls.length, record("g1")?.herkend?.soort, record("g1")?.status, aanvraag().analysisStatus], [0, "annual_accounts", "niet_gelezen", "data_ready"])
    await leesDossierUit("a1")
    ok("an ordinary run after it reads those documents with the model", sdk.calls.length > 0 && record("g1")?.status === "gelezen" && record("g1")?.herkend?.soort === "annual_accounts" && record("g1")?.meting?.vorm === "pdf", `${sdk.calls.length} ${record("g1")?.status}`)
  }

  /* ---------- a jaarrekening read by rule (lib/jaarrekening-lezen.ts) ---------- */
  {
    // Made up, in the shape of a real one: lines of figures that add up.
    const CIJFERS = (totaalPassiva = "325.000 275.000") => `PDF:Jaarrapport 2025
Bakkerij Voorbeeld B.V.
Aan de directie van Bakkerij Voorbeeld B.V.
Samenstellingsverklaring van de accountant
De vennootschap is geregistreerd bij de Kamer van Koophandel onder nummer 00000012.
Balans per 31 december 2025
Activa 31-12-2025 31-12-2024
Vaste activa
Materiële vaste activa 225.000 205.000
Vlottende activa
Vorderingen 55.000 58.000
Liquide middelen 45.000 12.000
100.000 70.000
Totaal activa 325.000 275.000
Passiva 31-12-2025 31-12-2024
Eigen vermogen
Geplaatst kapitaal 18.000 18.000
Overige reserves 132.000 87.000
150.000 105.000
Langlopende schulden
Schulden aan kredietinstellingen 100.000 108.000
Kortlopende schulden
Overlopende passiva 75.000 62.000
Totaal passiva ${totaalPassiva}
Winst-en-verliesrekening over 2025
2025 2024
Netto-omzet 640.000 590.000
Som der kosten 575.000 550.000
Bedrijfsresultaat 65.000 40.000
Rentelasten en soortgelijke kosten -5.000 -6.000
Resultaat voor belastingen 60.000 34.000
Vennootschapsbelasting 15.000 8.000
Resultaat na belastingen 45.000 26.000
Toelichting op de jaarrekening
`
    const dossier = (inhoud: string): Bestand[] => [
      { id: "j1", name: "document 7.pdf", inhoud },
      { id: "j2", name: "brief.pdf", inhoud: "PDF:Geachte heer Jansen, hierbij ontvangt u de gevraagde stukken. Met vriendelijke groet, het kantoor." },
    ]
    process.env.AI_STUKKEN_LEZEN = "uit"
    await seed(); map = dossier(CIJFERS())
    sdk.calls = []
    await leesDossierUit("a1")
    const v = () => (record("j1")?.velden || {}) as Record<string, unknown>
    eq("a jaarrekening with text is read by rule, with the model off and nothing sent to it", [sdk.calls.length, record("j1")?.status, record("j1")?.soort, record("j1")?.wijze, record("j1")?.regelVersie, record("j1")?.letOp, record("j1")?.herkend?.wijze, record("j1")?.meting?.vorm], [0, "gelezen", "annual_accounts", "regel", 1, undefined, "regel", "pdf"])
    eq("its fields: the company, the year, the figures of this year and of last year", [v().company_name, v().kvk_number, v().fiscal_year, v().statement_type, v().revenue, v().operating_profit, v().interest_expenses, v().result_before_tax, v().net_profit, v().balance_total, v().total_equity, v().long_term_debt, v().short_term_debt, v().total_liabilities, v().cash, v().previous_fiscal_year, v().net_profit_previous, v().total_equity_previous], ["Bakkerij Voorbeeld B.V.", "00000012", "2025", "Samenstellingsverklaring", 640000, 65000, 5000, 60000, 45000, 325000, 150000, 100000, 75000, 175000, 45000, "2024", 26000, 105000])
    eq("the other document stays as it was: not read, the model is off", [record("j2")?.status, record("j2")?.reden], ["niet_gelezen", "ai_uit"])
    eq("the aanvraag counts it as a document with data", [aanvraag().analysisStatus, aanvraag().documentsExtracted], ["data_ready", 1])
    eq("the measurement counts it as read by rule", telStukken(records()).perSoort.map((x) => [x.naam, x.aantal, x.gelezen, x.nietZeker]), [["Jaarrekening", 1, 1, 0]])
    const blok = stukBlok(record("j1")!)
    ok("the window shows it as read without the model, under the Dutch names", !!blok && blok.zonderAi && blok.opmerkingen.length === 0 && blok.rijen.some((r) => r.naam === "Omzet" && /640\.000/.test(r.waarde)) && blok.rijen.some((r) => r.naam === "Resultaat na belastingen vorig boekjaar"), JSON.stringify(blok).slice(0, 300))

    // A second run reads nothing again; a new version of the rules does.
    const eerste = record("j1")?.gelezenOp
    await leesDossierUit("a1")
    eq("a second run leaves the record as it is", record("j1")?.gelezenOp, eerste)
    await fakeDb.collection("aanvragen/a1/stukken").doc("j1").set({ ...record("j1"), regelVersie: 0, velden: { revenue: 1 } } as never)
    await leesDossierUit("a1")
    eq("a record of an older version of the rules is read again", [record("j1")?.regelVersie, v().revenue], [1, 640000])

    // What does not add up is kept and said.
    await seed(); map = dossier(CIJFERS("335.000 275.000"))
    await leesDossierUit("a1")
    eq("sums that do not come out: still read, with what is wrong", [record("j1")?.status, record("j1")?.wijze, (record("j1")?.letOp || []).length > 0, /niet gelijk/.test((record("j1")?.letOp || [])[0] || ""), v().revenue], ["gelezen", "regel", true, true, 640000])
    ok("and the window says to read the document itself", (stukBlok(record("j1")!)?.opmerkingen || []).some((o) => /^Let op: het totaal van de activa/.test(o) && /Lees het stuk zelf\.$/.test(o)))
    eq("the measurement counts it as read by rule and not sure", telStukken(records()).perSoort.map((x) => [x.naam, x.gelezen, x.nietZeker]), [["Jaarrekening", 1, 1]])

    // With the model on: sure of its sums, the rule reads and the model is not asked for this document.
    process.env.AI_STUKKEN_LEZEN = "aan"
    await seed(); map = dossier(CIJFERS())
    sdk.calls = []
    await leesDossierUit("a1")
    eq("with the model on a jaarrekening that adds up is still read by rule", [record("j1")?.wijze, record("j1")?.regelVersie, sdk.calls.length], ["regel", 1, 1])
    // Not sure: the model reads it.
    await seed(); map = dossier(CIJFERS("335.000 275.000"))
    sdk.calls = []
    await leesDossierUit("a1")
    eq("with the model on a jaarrekening that does not add up goes to the model", [record("j1")?.wijze, record("j1")?.regelVersie, sdk.calls.length], ["tekst", undefined, 2])
    // A run that only measures keeps what the rule found, model or not.
    await seed(); map = dossier(CIJFERS("335.000 275.000"))
    sdk.calls = []
    await leesDossierUit("a1", { zonderAi: true })
    eq("a run without the model keeps the reading by rule and its doubt", [record("j1")?.wijze, (record("j1")?.letOp || []).length > 0, sdk.calls.length], ["regel", true, 0])

    // The kind a colleague set by hand decides.
    process.env.AI_STUKKEN_LEZEN = "uit"
    await seed(); map = dossier(CIJFERS())
    await leesDossierUit("a1")
    await fakeDb.collection("aanvragen/a1/stukken").doc("j1").set({ ...record("j1"), herkend: { soort: "", wijze: "hand", door: "beheer@beheer.test", op: 1 }, regelVersie: 0 } as never)
    await leesDossierUit("a1")
    eq("set by hand to 'none of the kinds': not read as a jaarrekening", [record("j1")?.status, record("j1")?.reden, record("j1")?.herkend?.wijze], ["niet_gelezen", "ai_uit", "hand"])
    await fakeDb.collection("aanvragen/a1/stukken").doc("j2").set({ ...record("j2"), herkend: { soort: "annual_accounts", wijze: "hand", door: "beheer@beheer.test", op: 1 } } as never)
    await leesDossierUit("a1")
    eq("set by hand to jaarrekening, and no statements in it: nothing is made up", [record("j2")?.status, record("j2")?.herkend?.soort], ["niet_gelezen", "annual_accounts"])
    // As the tests before this block left it.
    process.env.AI_STUKKEN_LEZEN = "aan"
  }

  /* ---------- deleting the aanvraag ---------- */
  await seed()
  await leesDossierUit("a1")
  ok("there is something to delete", records().length > 5)
  const res = await verwijder(new Request("https://x.test/api/admin/aanvragen/a1", { method: "DELETE", headers: { Authorization: "Bearer tok-admin" } }) as never, { params: Promise.resolve({ id: "a1" }) })
  eq("what was read from its documents goes with the aanvraag", [res.status, fakeDb.read("aanvragen", "a1"), records().length], [200, undefined, 0])

  console.log(fails ? `\n${fails} FAILED` : "\nall passed")
  process.exit(fails ? 1 : 0)
}
main().catch((err) => { console.error(err); process.exit(1) })
