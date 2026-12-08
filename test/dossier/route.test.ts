// The pre-fill of a termsheet reads the dossier: the real route handler
// (app/api/admin/extract-termsheet), the real asking of the model (lib/ai.ts)
// and the list of aanvragen, against the in-memory database, a stand-in for
// SharePoint, a stand-in for the model and a stand-in for reading a pdf. No
// request leaves this test. Every name, address, parcel and number is made up.
// "Gegevens extraheren" itself is tested in test/dossier/uitlezen.test.ts.
//
// Run from the repo root:
//   npx tsx --tsconfig test/dossier/tsconfig.json test/dossier/route.test.ts
//
// What is guarded here:
//   1. Every pdf in the dossier reaches the model, Kadaster documents first,
//      with BSN, IBAN and document numbers masked.
//   2. When the first model is retired the second one is asked, and when the
//      model cannot be asked at all the answer says so instead of nothing.
//   3. A kadastrale omschrijving is reported as a copy of the deed only when it
//      is one, and it lands on the onderpand it belongs to.
//   4. Mortgages the Kadaster has now are shown as facts and not put in the
//      termsheet as lenders that stay.
//   5. A document that was not read is named with the reason.
//   6. A scan or a photo is read by letting the model look at it, a few per
//      run, once: what was read is kept and used the next time.
//   7. An aanvraag that hung on "analyzing" is freed.
import "../concepten/harness/setup"
import { fakeDb } from "../concepten/harness/fake-firestore"
import { activity } from "../concepten/harness/stubs/activity-log"
import { fakeDrive } from "../concepten/harness/fake-graph"
import { sdk, fout, geenTegoed, tekst, type Call } from "./stubs/anthropic"
import { overzicht } from "./stubs/overzicht"
import { AI_MODELLEN, vraagAi } from "../../lib/ai"
import { POST as extract } from "../../app/api/admin/extract-termsheet/route"
import { GET as lijst } from "../../app/api/admin/aanvragen/route"

let fails = 0
const ok = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${extra ? ": " + extra : ""}`); if (!cond) fails++
}
const eq = (label: string, got: unknown, want: unknown) => ok(label, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)

/* ---------- the stand-in for SharePoint and for the service on Railway ---------- */
interface Bestand { id: string; name: string; size?: number; mime?: string; inhoud: string; kapot?: boolean }
let map: Bestand[] = []
let mapKapot = false
const downloads: string[] = []
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input)
  const u = new URL(url)
  if (u.host === "graph.microsoft.com") {
    const path = decodeURIComponent(u.pathname)
    let m: RegExpExecArray | null
    if ((m = /\/items\/([^/]+)\/children$/.exec(path)) && m[1] === "map1") {
      if (mapKapot) return new Response("{}", { status: 503 })
      return new Response(JSON.stringify({ value: map.map((b) => ({ id: b.id, name: b.name, size: b.size ?? b.inhoud.length, file: { mimeType: b.mime ?? "" } })) }), { status: 200, headers: { "content-type": "application/json" } })
    }
    if ((m = /\/items\/([^/]+)\/content$/.exec(path))) {
      const b = map.find((x) => x.id === m![1])
      downloads.push(b?.name ?? m[1])
      if (!b || b.kapot) return new Response("", { status: 404 })
      return new Response(b.inhoud, { status: 200 })
    }
  }
  return fakeDrive.fetch(input, init)
}) as typeof fetch

const AKTE = "het woonhuis met ondergrond en tuin, plaatselijk bekend 1234 AB Voorbeeldstad, Dorpsstraat 1, kadastraal bekend gemeente Voorbeeldstad, sectie B nummer 1234, groot drie are en twaalf centiare (3.12 a)"
const AKTE2 = "het bedrijfsgebouw met ondergrond en erf, plaatselijk bekend 1234 CD Voorbeeldstad, Kerkweg 12, kadastraal bekend gemeente Voorbeeldstad, sectie C nummer 987, groot twaalf are (12.00 a)"
const aktePdf = `PDF:AKTE VAN LEVERING\nHeden verscheen voor mij de heer Jan Jansen, paspoort NWH824R51, BSN 999970124.\n1. ${AKTE.replace("Voorbeeldstad, Dorpsstraat", "Voorbeeld-\nstad,  Dorpsstraat")}, hierna: het verkochte;\n2. ${AKTE2}.`
const eigendomPdf = "PDF:Kadastraal bericht eigendom\nBETREFT Voorbeeldstad B 1234\nGerechtigde: J. Jansen\nKoopsom EUR 310.000 (2019)"
const hypotheekPdf = "PDF:Hypothecair bericht object\nBETREFT Voorbeeldstad B 1234\nHypotheek EUR 350.000 Voorbeeldbank N.V. 12-03-2019"

function dossier(): Bestand[] {
  return [
    { id: "f1", name: "bankafschrift.pdf", inhoud: "PDF:Rekening NL91 ABNA 0417 1643 00 saldo EUR 12.345" },
    { id: "f2", name: "paspoort.jpg", inhoud: "xx" },
    { id: "f3", name: "ID scan.pdf", inhoud: "SCAN" },
    { id: "f4", name: "aanvraag-samenvatting.txt", inhoud: "Naam: Jan Jansen\nBedrag: 250000" },
    { id: "f5", name: "Kadaster Hypotheekinformatie Voorbeeldstad B 1234 2026-12-07.pdf", inhoud: hypotheekPdf },
    { id: "f6", name: "Kadaster Eigendomsinformatie Voorbeeldstad B 1234 2026-12-07.pdf", inhoud: eigendomPdf },
    { id: "f7", name: "Kadaster Akte Hyp4 12345-67 2026-12-08.pdf", inhoud: aktePdf },
    { id: "f8", name: "beschadigd.pdf", inhoud: "geen pdf" },
    { id: "f9", name: "_upload_compleet_.txt", inhoud: "x" },
  ]
}

const AANVRAAG = {
  naam: "Jan Jansen", aanvragerType: "Particulier", adres: "Dorpsstraat 1, 1234 AB Voorbeeldstad", leningDoel: "herfinanciering", leningBedrag: "250000", looptijd: "24",
  driveFolderId: "map1",
  objects: [{ objectAdres: "Dorpsstraat 1", objectPostcode: "1234 AB", objectPlaats: "Voorbeeldstad" }, { objectAdres: "Kerkweg 12", objectPostcode: "1234 CD", objectPlaats: "Voorbeeldstad" }],
}

async function seed(over: Record<string, unknown> = {}) {
  fakeDb.reset(); sdk.reset(); activity.length = 0; downloads.length = 0
  map = dossier(); mapKapot = false; stuk = paspoort
  sdk.antwoord = pre(() => tekst("{}"))
  await fakeDb.collection("aanvragen").doc("a1").set({ ...AANVRAAG, ...over })
}

async function vraagExtract(token = "tok-admin", velden: Record<string, string | File> = { aanvraagId: "a1" }) {
  const body = new FormData()
  for (const [k, v] of Object.entries(velden)) body.append(k, v)
  const res = await extract(new Request("https://x.test/api/admin/extract-termsheet", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body }) as never)
  return { status: res.status, json: (await res.json()) as Record<string, any> }
}

// The model's answer for the dossier above, in the order a model might give it:
// the second onderpand first.
const ANTWOORD = {
  borrowerNames: [{ fullName: "Jan Jansen", initials: "J." }],
  objects: [
    { address: "Kerkweg 12, Voorbeeldstad", postalCode: "1234 CD", kadastraleOmschrijving: AKTE2, kadastraleAanduiding: "Voorbeeldstad C 987" },
    {
      address: "Dorpsstraat 1, Voorbeeldstad", postalCode: "1234 AB", kadastraleOmschrijving: AKTE, kadastraleAanduiding: "Voorbeeldstad B 1234",
      eigenaren: ["J. Jansen (eigendom, 1/1)"], hypotheekinformatieGelezen: true,
      bestaandeHypotheken: [{ hypotheekhouder: "Voorbeeldbank N.V.", bedrag: 350000, datum: "12-03-2019" }], beslagen: [],
    },
  ],
  priorLienholders: [{ name: "Voorbeeldbank N.V.", inschrijving: 350000, currentOwed: 0 }],
  receivedDocuments: ["Bewijs van eigendom object 1"],
}

// The model gets two kinds of question: one document to read (with the fixed
// instruction, lib/stuk-lezen.ts) and the pre-fill itself. `pre` answers the
// second with what the test gives and the first with `stuk`.
const paspoort = () => tekst(JSON.stringify({ type: "passport", confidence: 0.93, fields: { document_type: "passport", full_name: "Jan Jansen", date_of_birth: "1979-03-14", document_number: "NWH824R51", date_of_expiry: "2031-02-09" } }))
let stuk: (call: Call) => unknown = paspoort
const pre = (f: (model: string) => unknown) => (model: string, _prompt: string, call: Call) => (call.systeem ? stuk(call) : f(model))
const vragen = () => sdk.calls.filter((c) => !c.systeem)
const stukVragen = () => sdk.calls.filter((c) => c.systeem)
const record = (id: string) => fakeDb.read("aanvragen/a1/stukken", id)

async function main() {
  /* ---------- who may ask ---------- */
  await seed()
  eq("without a login nothing is read", (await vraagExtract("")).status, 401)
  eq("a partner cannot ask", (await vraagExtract("tok-A")).status, 401)
  ok("and nothing was fetched or asked for them", downloads.length === 0 && sdk.calls.length === 0)

  /* ---------- the documents reach the model ---------- */
  sdk.antwoord = pre(() => tekst("```json\n" + JSON.stringify(ANTWOORD) + "\n```"))
  let r = await vraagExtract()
  eq("the pre-fill answers", r.status, 200)
  eq("the pre-fill asks the model once, the first model", vragen().map((c) => c.model), [AI_MODELLEN[0]])
  const prompt = vragen()[0].prompt
  const tekstDeel = prompt.slice(prompt.indexOf("Document text:"))
  const volgorde = [...tekstDeel.matchAll(/^--- (.+) ---$/gm)].map((m) => m[1])
  eq("every readable document is in it, the Kadaster's first", volgorde, [
    "Kadaster Hypotheekinformatie Voorbeeldstad B 1234 2026-12-07.pdf", "Kadaster Eigendomsinformatie Voorbeeldstad B 1234 2026-12-07.pdf", "Kadaster Akte Hyp4 12345-67 2026-12-08.pdf",
    "paspoort.jpg", "ID scan.pdf", "aanvraag-samenvatting.txt", "bankafschrift.pdf",
  ])
  ok("the text of a pdf is in it", tekstDeel.includes("Hypothecair bericht object") && tekstDeel.includes("sectie B nummer 1234"))
  ok("a BSN, an IBAN and a passport number are not", !/999970124|NWH824R51|0417 1643/.test(prompt) && prompt.includes("[BSN-MASKED]") && prompt.includes("[IBAN-MASKED]") && prompt.includes("[DOCNR-MASKED]"))
  ok("the model is told to copy the omschrijving and not to derive a rank", /COPY IT LITERALLY/.test(prompt) && /Never work it out from the mortgages that are registered now/.test(prompt))
  ok("the example in the instruction is the made-up one", /for example "Voorbeeldstad B 1234"/.test(prompt))

  const lezen = r.json.source.lezen
  eq("the answer names what was read", lezen.gelezen, volgorde)
  eq("and what was not, with the reason", lezen.nietGelezen, [{ naam: "beschadigd.pdf", reden: "fout" }])
  eq("and that the model answered", lezen.ai, { ok: true, model: AI_MODELLEN[0] })
  eq("the count on the old field is the real count", [r.json.source.documentsProcessed, r.json.source.oneDriveFiles], [7, 7])

  /* ---------- a photo and a scan: the model looks at the document itself ---------- */
  eq("the photo and the scan each went to the model, as they are", stukVragen().map((c) => [c.bijlage, c.bijlageBytes > 0, c.cache]), [["afbeelding", true, true], ["pdf", true, true]])
  ok("with the instruction for reading one document", stukVragen().every((c) => /akte_levering/.test(c.systeem) && /Never return a burgerservicenummer/.test(c.systeem)))
  eq("the answer says which documents were read that way", lezen.scans, ["paspoort.jpg", "ID scan.pdf"])
  ok("what was read from them is in the text for the pre-fill, under Dutch names", tekstDeel.includes("--- paspoort.jpg ---\nSoort stuk: Identiteitsbewijs\nType document: Paspoort\nNaam: Jan Jansen\nGeboortedatum: 14-03-1979\nGeldig tot: 09-02-2031"))
  eq("it is kept with the aanvraag", [record("f2")?.status, record("f2")?.soort, record("f2")?.wijze, record("f3")?.wijze, record("f2")?.velden.full_name], ["gelezen", "passport", "afbeelding", "scan", "Jan Jansen"])
  eq("the number of the passport is not kept, though the model returned it", record("f2")?.velden.document_number, null)
  eq("documents with text are not kept by the pre-fill", record("f5"), undefined)

  /* ---------- the omschrijving lands on the right onderpand, checked ---------- */
  const objecten = r.json.termsheetData.objects
  eq("two onderpanden, as on the form", objecten.length, 2)
  eq("each got its own omschrijving, though the model listed them the other way round", [objecten[0].description, objecten[1].description], [AKTE, AKTE2])
  eq("both are reported as a copy of the akte", lezen.omschrijvingen, [
    { adres: "Kerkweg 12, Voorbeeldstad", letterlijkUit: "Kadaster Akte Hyp4 12345-67 2026-12-08.pdf" },
    { adres: "Dorpsstraat 1, Voorbeeldstad", letterlijkUit: "Kadaster Akte Hyp4 12345-67 2026-12-08.pdf" },
  ])

  /* ---------- what the Kadaster says is shown, not decided ---------- */
  eq("the facts of the Kadaster come with the answer", lezen.kadaster, [
    { adres: "Kerkweg 12, Voorbeeldstad", aanduiding: "Voorbeeldstad C 987", eigenaren: [], hypotheken: [], beslagen: [], geenHypotheken: false, geenBeslagen: false },
    { adres: "Dorpsstraat 1, Voorbeeldstad", aanduiding: "Voorbeeldstad B 1234", eigenaren: ["J. Jansen (eigendom, 1/1)"], hypotheken: [{ hypotheekhouder: "Voorbeeldbank N.V.", bedrag: 350000, datum: "12-03-2019" }], beslagen: [], geenHypotheken: false, geenBeslagen: true },
  ])
  eq("the mortgage the Kadaster has on an onderpand goes into the termsheet as the one before the new mortgage, with the lender and the registered amount; the outstanding amount is left open", objecten.map((o: any) => [o.hypotheekRank, o.priorLienholders]), [["2e", [{ name: "Voorbeeldbank N.V.", inschrijving: 350000, currentOwed: 0 }]], ["1e", []]])
  eq("the answer says what was taken over", lezen.overgenomen, [{ adres: "Dorpsstraat 1, Voorbeeldstad", rang: "2e", aantal: 1, meer: false }])

  sdk.antwoord = pre(() => tekst(JSON.stringify({ ...ANTWOORD, hypotheekRank: "2e" })))
  r = await vraagExtract()
  eq("with a rank from a document, the lender before it comes along", [r.json.termsheetData.objects[0].hypotheekRank, r.json.termsheetData.objects[0].priorLienholders], ["2e", ANTWOORD.priorLienholders])
  sdk.antwoord = pre(() => tekst(JSON.stringify({ ...ANTWOORD, hypotheekRank: "eerste" })))
  r = await vraagExtract()
  eq("a rank that is no rank is ignored: the rank from the Kadaster stands", r.json.termsheetData.objects[0].hypotheekRank, "2e")
  sdk.antwoord = pre(() => tekst(JSON.stringify({ ...ANTWOORD, hypotheekRank: "1e" })))
  r = await vraagExtract()
  eq("a document that says the new mortgage is first goes over the Kadaster: nothing before it, and nothing reported as taken over", [r.json.termsheetData.objects[0].hypotheekRank, r.json.termsheetData.objects[0].priorLienholders, r.json.source.lezen.overgenomen], ["1e", [], []])
  const drie = JSON.parse(JSON.stringify(ANTWOORD))
  drie.objects[1].bestaandeHypotheken = [
    { hypotheekhouder: "Derde Bank", bedrag: 100000, datum: "2021-06-01" }, { hypotheekhouder: "Eerste Bank", bedrag: 400000, datum: "12-03-2015" },
    { hypotheekhouder: "Vierde Bank", bedrag: 50000, datum: "2023-01-10" }, { hypotheekhouder: "Tweede Bank", bedrag: 200000, datum: "2018-09-30" },
  ]
  sdk.antwoord = pre(() => tekst(JSON.stringify(drie)))
  r = await vraagExtract()
  eq("several mortgages: the oldest first, three at most, and the new one is fourth", [r.json.termsheetData.objects[0].hypotheekRank, r.json.termsheetData.objects[0].priorLienholders.map((p: any) => p.name), r.json.source.lezen.overgenomen[0]], ["4e", ["Eerste Bank", "Tweede Bank", "Derde Bank"], { adres: "Dorpsstraat 1, Voorbeeldstad", rang: "4e", aantal: 3, meer: true }])
  sdk.antwoord = pre(() => tekst(JSON.stringify(ANTWOORD)))
  await fakeDb.collection("aanvragen").doc("a1").update({ quote: { version: 1, savedAt: "2026-12-08T10:00:00.000Z", savedBy: "bea@beheer.test", text: "x", textManual: false, data: { loanAmount: 250000, looptijdMaanden: 24, rentePct: 8, objects: [{ address: "Dorpsstraat 1, Voorbeeldstad", waarde: 500000, noun: "de woning", hypotheekRank: "1e", priorLienholders: [] }] } } })
  r = await vraagExtract()
  ok("a saved quote that puts the new mortgage first: the banner does not claim the Kadaster's mortgage was taken over", r.json.termsheetData.objects[0].hypotheekRank === "1e" && r.json.source.lezen.overgenomen.length === 0, JSON.stringify([r.json.termsheetData.objects[0].hypotheekRank, r.json.source.lezen.overgenomen]))
  await fakeDb.collection("aanvragen").doc("a1").update({ quote: null })

  /* ---------- an omschrijving that is no copy ---------- */
  const anders = JSON.parse(JSON.stringify(ANTWOORD))
  anders.objects[1].kadastraleOmschrijving = "Woonhuis aan de Dorpsstraat 1 te Voorbeeldstad, kadastraal bekend Voorbeeldstad B 1234, groot 3 are en 12 centiare"
  sdk.antwoord = pre(() => tekst(JSON.stringify(anders)))
  r = await vraagExtract()
  eq("it is still put in the form, with the article it lacks", r.json.termsheetData.objects[0].description, `het w${anders.objects[1].kadastraleOmschrijving.slice(1)}`)
  eq("but reported as not found in the documents", r.json.source.lezen.omschrijvingen[1], { adres: "Dorpsstraat 1, Voorbeeldstad", letterlijkUit: null, lidwoord: ["het"] })

  /* ---------- an object the form does not have ---------- */
  const extra = JSON.parse(JSON.stringify(ANTWOORD))
  extra.objects.push({ address: "Molenpad 9, Voorbeeldstad", kadastraleOmschrijving: "" })
  sdk.antwoord = pre(() => tekst(JSON.stringify(extra)))
  r = await vraagExtract()
  eq("it is added, not laid over another one", r.json.termsheetData.objects.map((o: any) => o.address), ["Dorpsstraat 1, Voorbeeldstad", "Kerkweg 12, Voorbeeldstad", "Molenpad 9, Voorbeeldstad"])

  /* ---------- the model: retired, refused, silent, rubbish ---------- */
  sdk.calls = []
  sdk.antwoord = pre((model) => (model === AI_MODELLEN[0] ? fout(404, "NotFoundError") : tekst(JSON.stringify(ANTWOORD))))
  r = await vraagExtract()
  eq("a retired first model: the second one is asked", vragen().map((c) => c.model), [...AI_MODELLEN])
  eq("the photo and the scan are not sent to the model a second time", stukVragen().length, 0)
  eq("and the answer says which one read", [r.json.source.lezen.ai, r.json.termsheetData.objects[0].description], [{ ok: true, model: AI_MODELLEN[1] }, AKTE])

  sdk.calls = []
  sdk.antwoord = pre(() => fout(404, "NotFoundError"))
  r = await vraagExtract()
  eq("every model retired: the pre-fill still answers, with the form's own fields", [r.status, r.json.termsheetData.objects.length, r.json.termsheetData.objects[0].description], [200, 2, ""])
  ok("and says the documents were not used, and why", r.json.source.lezen.ai.ok === false && /niet meer geleverd/.test(r.json.source.lezen.ai.uitleg))
  eq("what was read is still named", r.json.source.lezen.gelezen.length, 7)

  for (const [status, woord] of [[401, /sleutel/], [429, /overbelast|tegoed/], [500, /fout/]] as [number, RegExp][]) {
    sdk.calls = []
    sdk.antwoord = pre(() => fout(status))
    r = await vraagExtract()
    ok(`status ${status} of the model is told, and no second model is tried`, r.status === 200 && r.json.source.lezen.ai.ok === false && woord.test(r.json.source.lezen.ai.uitleg) && vragen().length === 1)
  }
  sdk.antwoord = pre(() => fout(0, "APIConnectionTimeoutError"))
  r = await vraagExtract()
  ok("a model that does not answer in time is told", /niet op tijd/.test(r.json.source.lezen.ai.uitleg))
  sdk.antwoord = pre(() => geenTegoed())
  r = await vraagExtract()
  ok("no credit left is told, with where to add it", r.status === 200 && /tegoed .* is op/.test(r.json.source.lezen.ai.uitleg) && /console\.anthropic\.com/.test(r.json.source.lezen.ai.uitleg))
  sdk.antwoord = pre(() => fout(500, "InternalServerError", "500 something else"))
  r = await vraagExtract()
  ok("an error nobody foresaw comes with what the supplier said", /De AI gaf een fout terug\. \(500 500 something else\)/.test(r.json.source.lezen.ai.uitleg))
  sdk.geenSleutel = true
  r = await vraagExtract()
  ok("no key for the model is told", r.status === 200 && /sleutel/.test(r.json.source.lezen.ai.uitleg))
  sdk.geenSleutel = false
  sdk.antwoord = pre(() => tekst("Ik kan dat niet doen."))
  r = await vraagExtract()
  ok("an answer that is no JSON is told", r.json.source.lezen.ai.ok === false && /niet leesbaar/.test(r.json.source.lezen.ai.uitleg))
  sdk.antwoord = pre(() => tekst('{"objects":[{"address":"Dorps', "max_tokens"))
  r = await vraagExtract()
  ok("an answer that was cut off is told", /afgekapt/.test(r.json.source.lezen.ai.uitleg))
  const direct = await vraagAi({ prompt: "x", maxTokens: 10 }, [])
  eq("without any model to ask, that is the answer", direct.ok, false)

  /* ---------- the folder and the files ---------- */
  await seed()
  mapKapot = true
  sdk.antwoord = pre(() => tekst(JSON.stringify(ANTWOORD)))
  r = await vraagExtract()
  eq("a folder that cannot be listed: the pre-fill answers and says so", [r.status, r.json.source.lezen.nietGelezen, r.json.source.lezen.ai], [200, [{ naam: "de dossiermap", reden: "fout" }], null])
  ok("the model is not asked about nothing", sdk.calls.length === 0)

  await seed()
  map.find((b) => b.id === "f6")!.kapot = true
  sdk.antwoord = pre(() => tekst(JSON.stringify(ANTWOORD)))
  r = await vraagExtract()
  ok("a document that cannot be fetched is named, the others are read", r.json.source.lezen.nietGelezen.some((n: any) => n.naam.startsWith("Kadaster Eigendomsinformatie") && n.reden === "fout") && r.json.source.lezen.gelezen.length === 6)

  await seed({ driveFolderId: "" })
  r = await vraagExtract()
  eq("an aanvraag without a dossier folder: nothing read, nothing asked, no complaint", [r.status, r.json.source.lezen.gelezen, r.json.source.lezen.nietGelezen, r.json.source.lezen.ai, sdk.calls.length], [200, [], [], null, 0])

  await seed()
  map = [{ id: "g1", name: "groot.pdf", inhoud: `PDF:${"woord ".repeat(5000)}` }]
  sdk.antwoord = pre(() => tekst("{}"))
  r = await vraagExtract()
  eq("a long document: its first part is read, and that is said", r.json.source.lezen.ingekort, ["groot.pdf"])

  /* ---------- what the adviser adds in the window ---------- */
  await seed()
  map = []
  sdk.antwoord = pre(() => tekst(JSON.stringify({ objects: [{ address: "Dorpsstraat 1, Voorbeeldstad", kadastraleOmschrijving: AKTE }] })))
  r = await vraagExtract("tok-admin", {
    aanvraagId: "a1", extraText: "Rente 8% afgesproken, IBAN NL91 ABNA 0417 1643 00",
    files: new File([aktePdf], "akte levering.pdf", { type: "application/pdf" }),
  })
  ok("a file added in the window is read", r.json.source.lezen.gelezen.join() === "akte levering.pdf (toegevoegd)" && r.json.source.filesUploaded === 1)
  ok("and the omschrijving is checked against it", r.json.source.lezen.omschrijvingen[0].letterlijkUit === "akte levering.pdf (toegevoegd)")
  ok("typed notes go along, masked", vragen()[0].prompt.includes("Rente 8% afgesproken") && !vragen()[0].prompt.includes("0417 1643"))
  r = await vraagExtract("tok-admin", { aanvraagId: "a1", files: new File(["xx"], "foto.png", { type: "image/png" }) })
  eq("an added photo is read by the model", [r.json.source.lezen.gelezen, r.json.source.lezen.scans, r.json.source.lezen.nietGelezen], [["foto.png (toegevoegd)"], ["foto.png (toegevoegd)"], []])
  ok("and not kept: it is not in the dossier", fakeDb.all("aanvragen/a1/stukken").length === 0)
  r = await vraagExtract("tok-admin", { aanvraagId: "a1", files: new File(["xx"], "tekening.dwg", { type: "application/octet-stream" }) })
  eq("an added file of a kind the portal cannot read is named", r.json.source.lezen.nietGelezen, [{ naam: "tekening.dwg", reden: "soort" }])

  /* ---------- scans: a few per run, the akte among them, and a model that fails ---------- */
  await seed()
  map = [
    ...["a", "b", "c", "d", "e"].map((x, i) => ({ id: `s${i}`, name: `bijlage ${x}.pdf`, inhoud: "SCAN" })),
    { id: "akte", name: "akte van levering 1998.pdf", inhoud: "SCAN" },
  ]
  stuk = (call) => (/akte van levering/.test(call.prompt)
    ? tekst(JSON.stringify({ type: "akte_levering", confidence: 0.9, fields: { property_descriptions: [{ description: AKTE, cadastral_designation: "Voorbeeldstad B 1234" }], buyer_name: "J. Jansen", purchase_price: "310.000,00" } }))
    : tekst(JSON.stringify({ type: "other", confidence: 0.4, fields: {} })))
  sdk.antwoord = pre(() => tekst(JSON.stringify({ objects: [{ address: "Dorpsstraat 1, Voorbeeldstad", kadastraleOmschrijving: AKTE }] })))
  r = await vraagExtract()
  eq("four scans are looked at in one run, the akte first", [stukVragen().length, /akte van levering 1998/.test(stukVragen()[0].prompt)], [4, true])
  eq("the others are named as not read yet", r.json.source.lezen.nietGelezen, [{ naam: "bijlage d.pdf", reden: "scan" }, { naam: "bijlage e.pdf", reden: "scan" }])
  ok("the omschrijving of the scanned akte reaches the pre-fill word for word", vragen()[0].prompt.includes(AKTE) && r.json.termsheetData.objects[0].description === AKTE)
  eq("it is reported as coming from a scan, so the banner can ask for a check by hand", [r.json.source.lezen.omschrijvingen[0].letterlijkUit, r.json.source.lezen.scans.includes("akte van levering 1998.pdf")], ["akte van levering 1998.pdf", true])
  eq("an amount the model wrote the Dutch way is kept as a number", record("akte")?.velden.purchase_price, 310000)
  sdk.calls = []
  r = await vraagExtract()
  eq("the next run looks at the two that were left and at nothing twice", [stukVragen().length, r.json.source.lezen.nietGelezen], [2, []])

  /* ---------- the omschrijving by rule, without the model ---------- */
  const LEVERING = (omschrijving: string) => `PDF:AKTE VAN LEVERING\nHeden verschenen voor mij, mr. Anna Adelaar, notaris te Voorbeeldstad, de comparanten, de heer Jan Jansen, BSN 999970124.\nTer uitvoering van de koopovereenkomst levert verkoper aan koper, die aanvaardt, het\nvolgende registergoed:\n${omschrijving.replace(", kadastraal", ",\nkadastraal")};\nverder ook te noemen: het gekochte.\nDe koopprijs bedraagt een bedrag.`
  await seed()
  map = [{ id: "k1", name: "Kadaster Akte Hyp4 12345-67 2026-12-08.pdf", inhoud: LEVERING(AKTE) }, { id: "k2", name: "akte levering Kerkweg.pdf", inhoud: LEVERING(AKTE2) }]
  sdk.antwoord = pre(() => geenTegoed())
  r = await vraagExtract()
  eq("the account of the model is out of credit: the omschrijvingen are in the form all the same, each on its own onderpand", [r.status, r.json.termsheetData.objects.map((o: any) => o.description)], [200, [AKTE, AKTE2]])
  eq("and reported as cut out of the deeds by rule", r.json.source.lezen.omschrijvingen, [
    { adres: "Dorpsstraat 1, 1234 AB Voorbeeldstad", letterlijkUit: "Kadaster Akte Hyp4 12345-67 2026-12-08.pdf", regel: true, zeker: true, aantal: 1 },
    { adres: "Kerkweg 12, 1234 CD Voorbeeldstad", letterlijkUit: "akte levering Kerkweg.pdf", regel: true, zeker: true, aantal: 1 },
  ])
  ok("the answer still says the model did not read", r.json.source.lezen.ai.ok === false && /tegoed/.test(r.json.source.lezen.ai.uitleg))
  const fantasie = JSON.parse(JSON.stringify(ANTWOORD))
  fantasie.objects[1].kadastraleOmschrijving = "Een woonhuis aan de Dorpsstraat 1, kadastraal bekend Voorbeeldstad B 1234"
  sdk.antwoord = pre(() => tekst(JSON.stringify(fantasie)))
  r = await vraagExtract()
  eq("the model answers something else for the same onderpand: what the rule cut out of the deed stands", [r.json.termsheetData.objects[0].description, r.json.source.lezen.omschrijvingen.find((o: any) => o.adres.startsWith("Dorpsstraat 1"))?.regel], [AKTE, true])
  ok("one report per onderpand, not two", r.json.source.lezen.omschrijvingen.filter((o: any) => o.adres.startsWith("Dorpsstraat 1")).length === 1)

  /* ---------- the article the deed left out ---------- */
  const KAAL = "bedrijfsgebouw met ondergrond en erf, plaatselijk bekend 1234 AB Voorbeeldstad, Dorpsstraat 1, kadastraal bekend gemeente Voorbeeldstad, sectie A nummer 4321, groot twee en vijftig are (52.00 a)"
  await seed({ objects: [{ objectAdres: "Dorpsstraat 1", objectPostcode: "1234 AB", objectPlaats: "Voorbeeldstad" }] })
  map = [{ id: "k6", name: "Kadaster Akte Hyp4 1-2 2026-12-08.pdf", inhoud: LEVERING(KAAL) }]
  sdk.antwoord = pre(() => geenTegoed())
  r = await vraagExtract()
  eq("a deed that starts the description without an article: 'het' goes in front, and the report says it is not in the deed", [r.json.termsheetData.objects[0].description, r.json.source.lezen.omschrijvingen[0].lidwoord, r.json.source.lezen.omschrijvingen[0].zonderLidwoord], [`het ${KAAL}`, ["het"], undefined])
  map = [{ id: "k7", name: "Kadaster Akte Hyp4 1-2 2026-12-08.pdf", inhoud: LEVERING(KAAL.replace("bedrijfsgebouw", "vrijstaand bedrijfsgebouw")) }]
  r = await vraagExtract()
  eq("a first word the portal does not know: nothing is added and the adviser is told", [r.json.termsheetData.objects[0].description.startsWith("vrijstaand bedrijfsgebouw"), r.json.source.lezen.omschrijvingen[0].lidwoord, r.json.source.lezen.omschrijvingen[0].zonderLidwoord], [true, undefined, true])
  map = [{ id: "k8", name: "akte.pdf", inhoud: `PDF:AKTE VAN LEVERING\nHeden verschenen voor mij, mr. Anna Adelaar, notaris te Voorbeeldstad, de comparanten.\nVerkoper levert op grond daarvan aan koper, die bij deze aanvaardt:\nI.\n${KAAL};\nII. parkeerplaatsen gelegen aan de Dorpsstraat te Voorbeeldstad, kadastraal bekend gemeente Voorbeeldstad, sectie A nummer 4322, groot een are;\nde sub I en II vermelde registergoederen hierna tezamen te noemen het verkochte.` }]
  r = await vraagExtract()
  ok("two registergoederen in one omschrijving: each gets its own article", r.json.termsheetData.objects[0].description.startsWith("het bedrijfsgebouw") && r.json.termsheetData.objects[0].description.includes("; de parkeerplaatsen gelegen") && JSON.stringify(r.json.source.lezen.omschrijvingen[0].lidwoord) === '["het","de"]')

  await seed({ objects: [{ objectAdres: "Dorpsstraat 1", objectPostcode: "1234 AB", objectPlaats: "Voorbeeldstad" }] })
  const TWEE = `PDF:AKTE VAN LEVERING\nHeden verschenen voor mij, mr. Anna Adelaar, notaris te Voorbeeldstad, de comparanten.\nVerkoper levert op grond daarvan aan koper, die bij deze aanvaardt:\nI.\n${AKTE};\nII. een perceel grond gelegen aan de Dorpsstraat te Voorbeeldstad, kadastraal bekend gemeente Voorbeeldstad, sectie B nummer 1235, groot een are;\nde sub I en II vermelde registergoederen hierna tezamen te noemen het verkochte.`
  map = [{ id: "k3", name: "eigendomsbewijs.pdf", inhoud: TWEE }]
  sdk.antwoord = pre(() => tekst("{}"))
  r = await vraagExtract()
  eq("one onderpand and a deed with two registergoederen: both are in the omschrijving, and the count is reported", [r.json.termsheetData.objects[0].description, r.json.source.lezen.omschrijvingen[0].aantal, r.json.source.lezen.nietGeplaatst], [`${AKTE}; een perceel grond gelegen aan de Dorpsstraat te Voorbeeldstad, kadastraal bekend gemeente Voorbeeldstad, sectie B nummer 1235, groot een are`, 2, []])
  await seed()
  map = [{ id: "k3", name: "eigendomsbewijs.pdf", inhoud: TWEE }]
  r = await vraagExtract()
  eq("two onderpanden: only what carries the address is placed, the other registergoed is handed to the adviser", [r.json.termsheetData.objects.map((o: any) => o.description), r.json.source.lezen.nietGeplaatst.map((n: any) => [n.uit, n.tekst.slice(0, 17)])], [[AKTE, ""], [["eigendomsbewijs.pdf", "een perceel grond"]]])
  await seed()
  map = [{ id: "k4", name: "taxatierapport.pdf", inhoud: `PDF:TAXATIERAPPORT Het object Dorpsstraat 1 is kadastraal bekend gemeente Voorbeeldstad, sectie B, nummer 1234, groot 312 m2. Marktwaarde EUR 500.000.` }]
  r = await vraagExtract()
  eq("a document that is no deed of a notary is not cut from", [r.json.termsheetData.objects[0].description, r.json.source.lezen.omschrijvingen], ["", []])
  await seed({ objects: [{ objectAdres: "Dorpsstraat 1", objectPostcode: "1234 AB", objectPlaats: "Voorbeeldstad" }] })
  map = [{ id: "k5", name: "akte.pdf", inhoud: `PDF:AKTE VAN LEVERING Heden verschenen voor mij, notaris, de comparanten. Verkoper levert aan koper ${AKTE}; hierna het verkochte.` }]
  sdk.antwoord = pre(() => tekst("{}"))
  r = await vraagExtract()
  ok("a deed the rule is not sure of: what it found is in the form, marked as not certain", r.json.termsheetData.objects[0].description.includes(AKTE) && r.json.source.lezen.omschrijvingen[0].zeker === false)
  sdk.antwoord = pre(() => tekst(JSON.stringify({ objects: [{ address: "Dorpsstraat 1, 1234 AB Voorbeeldstad", kadastraleOmschrijving: AKTE }] })))
  r = await vraagExtract()
  eq("unless the model gave a copy that is found back word for word: then that one stands", [r.json.termsheetData.objects[0].description, r.json.source.lezen.omschrijvingen[0]], [AKTE, { adres: "Dorpsstraat 1, 1234 AB Voorbeeldstad", letterlijkUit: "akte.pdf" }])

  /* ---------- hypotheekinformatie of the Kadaster by rule: the inschrijving goes into the termsheet ---------- */
  const OV1 = overzicht({ aanduiding: "Voorbeeldstad B 1234", locatie: "Dorpsstraat 1", plaats: "1234 AB Voorbeeldstad", hypotheken: [
    { stuk: "Hyp3 79001/179", dag: "14-10-2020", bedrag: "\u20ac 100.000", houder: "Tweede Holding B.V." },
    { stuk: "Hyp3 61001/116", dag: "31-12-2010", bedrag: "\u20ac 750.000", houder: "Voorbeeldbank N.V.", ookOp: "Voorbeelddorp L 51" },
  ] })
  const OV2 = overzicht({ aanduiding: "Voorbeeldstad C 987", locatie: "Kerkweg 12", plaats: "1234 CD Voorbeeldstad", hypotheken: [{ stuk: "Hyp3 70001/1", dag: "01-02-2016", bedrag: "\u20ac 300.000", houder: "Derde Bank N.V." }] })
  await seed()
  map = [{ id: "o2", name: "Kadaster Hypotheekinformatie Voorbeeldstad C 987 2026-12-08.pdf", inhoud: `PDF:${OV2}` }, { id: "o1", name: "Kadaster Hypotheekinformatie Voorbeeldstad B 1234 2026-12-07.pdf", inhoud: `PDF:${OV1}` }]
  sdk.antwoord = pre(() => geenTegoed())
  r = await vraagExtract()
  eq("with no credit for the model: each onderpand gets the mortgages of its own overview, oldest first, and the rank that is left", r.json.termsheetData.objects.map((o: any) => [o.address, o.hypotheekRank, o.priorLienholders]), [
    ["Dorpsstraat 1, 1234 AB Voorbeeldstad", "3e", [{ name: "Voorbeeldbank N.V.", inschrijving: 750000, currentOwed: 0 }, { name: "Tweede Holding B.V.", inschrijving: 100000, currentOwed: 0 }]],
    ["Kerkweg 12, 1234 CD Voorbeeldstad", "2e", [{ name: "Derde Bank N.V.", inschrijving: 300000, currentOwed: 0 }]],
  ])
  eq("the report says what was taken over", r.json.source.lezen.overgenomen, [{ adres: "Kerkweg 12, 1234 CD Voorbeeldstad", rang: "2e", aantal: 1, meer: false }, { adres: "Dorpsstraat 1, 1234 AB Voorbeeldstad", rang: "3e", aantal: 2, meer: false }])
  const feit = r.json.source.lezen.kadaster.find((k: any) => k.adres.startsWith("Dorpsstraat 1"))
  eq("and the facts with the overview they came from: stuk, other objects, no beslag", [feit.bron, feit.aanduiding, feit.hypotheken[1], feit.geenBeslagen, feit.letOp], ["Kadaster Hypotheekinformatie Voorbeeldstad B 1234 2026-12-07.pdf", "Voorbeeldstad B 1234", { hypotheekhouder: "Voorbeeldbank N.V.", bedrag: 750000, datum: "2010-12-31", stuk: "Hyp3 61001/116", ookOp: ["Voorbeelddorp L 51"] }, true, undefined])
  sdk.antwoord = pre(() => tekst(JSON.stringify(ANTWOORD)))
  r = await vraagExtract()
  const beide = r.json.source.lezen.kadaster.find((k: any) => k.adres.startsWith("Dorpsstraat 1"))
  eq("when the model answers too: its owner stays, the mortgages are the ones the rule read", [beide.eigenaren, beide.hypotheken.map((h: any) => h.hypotheekhouder), r.json.source.lezen.kadaster.filter((k: any) => k.adres.startsWith("Dorpsstraat 1")).length], [["J. Jansen (eigendom, 1/1)"], ["Tweede Holding B.V.", "Voorbeeldbank N.V."], 1])
  map = [{ id: "o3", name: "Kadaster Hypotheekinformatie Elders A 1 2026-12-08.pdf", inhoud: `PDF:${overzicht({ aanduiding: "Elders A 1", locatie: "Molenpad 9", plaats: "9999 ZZ Elders", hypotheken: [{ stuk: "Hyp3 1/1", dag: "01-01-2020", bedrag: "\u20ac 50.000", houder: "Vierde Bank" }] })}` }]
  sdk.antwoord = pre(() => geenTegoed())
  r = await vraagExtract()
  eq("an overview of an object that is no onderpand of this aanvraag is shown and put nowhere", [r.json.termsheetData.objects.map((o: any) => o.hypotheekRank), r.json.source.lezen.kadaster.map((k: any) => k.adres), r.json.source.lezen.overgenomen], [["1e", "1e"], ["Molenpad 9, 9999 ZZ Elders"], []])
  await seed({ objects: [{ objectAdres: "Dorpsstr. 1", objectPostcode: "1234 AB", objectPlaats: "Voorbeeldstad" }] })
  map = [{ id: "o1", name: "Kadaster Hypotheekinformatie Voorbeeldstad B 1234 2026-12-07.pdf", inhoud: `PDF:${OV1.replace("De bewaarder", "BESLAG\nAfkomstig uit stuk Hyp3 80001/5\nIngeschreven op 02-02-2024 om 09:00\nBeslaglegger Ontvanger Voorbeeldstad\nDe bewaarder")}` }]
  r = await vraagExtract()
  eq("one onderpand and one overview belong together though the address is written another way; a beslag is passed on with the warning", [r.json.termsheetData.objects[0].hypotheekRank, r.json.source.lezen.kadaster[0].beslagen.length, r.json.source.lezen.kadaster[0].letOp], ["3e", 1, ["er staat een beslag in"]])

  await seed()
  map = [{ id: "s1", name: "scan.pdf", inhoud: "SCAN" }, { id: "t1", name: "tekst.pdf", inhoud: "PDF:Een document met genoeg tekst om te lezen, zonder bijzonderheden." }]
  stuk = () => fout(500)
  r = await vraagExtract()
  eq("a scan the model could not read is named, and nothing is kept for it", [r.json.source.lezen.nietGelezen, record("s1"), r.json.source.lezen.gelezen], [[{ naam: "scan.pdf", reden: "ai" }], undefined, ["tekst.pdf"]])
  map = [{ id: "s2", name: "enorm.pdf", size: 30_000_000, inhoud: "SCAN" }]
  r = await vraagExtract()
  eq("a scan that is too large for the model is named", r.json.source.lezen.nietGelezen, [{ naam: "enorm.pdf", reden: "te_groot" }])

  eq("an unknown aanvraag", (await vraagExtract("tok-admin", { aanvraagId: "bestaat-niet" })).status, 404)
  eq("no aanvraag", (await vraagExtract("tok-admin", {})).status, 400)

  /* ---------- reading with the model switched off (lib/ai-lezen.ts) ---------- */
  process.env.AI_STUKKEN_LEZEN = "uit"
  await seed()
  map = [
    { id: "u1", name: "Kadaster Hypotheekinformatie Voorbeeldstad B 1234 2026-12-07.pdf", inhoud: `PDF:${OV1}` },
    { id: "u2", name: "akte van levering.pdf", inhoud: `PDF:AKTE VAN LEVERING Heden verschenen voor mij, notaris, de comparanten. De verkoper levert aan de koper: ${AKTE}; hierna te noemen: het verkochte.` },
    { id: "u3", name: "taxatie.pdf", inhoud: "PDF:TAXATIERAPPORT van het object Dorpsstraat 1 te Voorbeeldstad. Marktwaarde EUR 500.000 per 1 november 2026." },
    { id: "u4", name: "ID scan.pdf", inhoud: "SCAN" },
  ]
  sdk.calls = []
  sdk.antwoord = pre(() => tekst(JSON.stringify(ANTWOORD)))
  r = await vraagExtract()
  eq("switched off: the pre-fill still answers, and nothing is sent to the model", [r.status, sdk.calls.length], [200, 0])
  eq("switched off: the report says so, as a choice and not as a failure", r.json.source.lezen.ai, { ok: false, uit: true, uitleg: "Het lezen van stukken door de AI staat uit." })
  const uitObject = r.json.termsheetData.objects.find((o: any) => o.address.startsWith("Dorpsstraat 1"))
  ok("switched off: the omschrijving still comes out of the akte by rule", uitObject.description.includes("woonhuis met ondergrond en tuin") && r.json.source.lezen.omschrijvingen.some((o: any) => o.regel && o.letterlijkUit === "akte van levering.pdf"), JSON.stringify(r.json.source.lezen.omschrijvingen))
  eq("switched off: the mortgages still come out of the hypotheekinformatie by rule", [uitObject.hypotheekRank, uitObject.priorLienholders.map((p: any) => p.name)], ["3e", ["Voorbeeldbank N.V.", "Tweede Holding B.V."]])
  eq("switched off: a scan is named as not read for that reason, not as a failure of the model", r.json.source.lezen.nietGelezen, [{ naam: "ID scan.pdf", reden: "ai_uit" }])
  process.env.AI_STUKKEN_LEZEN = "aan"
  sdk.calls = []
  r = await vraagExtract()
  ok("switched on again: the model is asked as before", sdk.calls.length >= 1 && r.json.source.lezen.ai?.ok === true, String(sdk.calls.length))

  /* ---------- an aanvraag that hung on analyzing is freed ---------- */
  const vraagLijst = async () => {
    const res = await lijst(new Request("https://x.test/api/admin/aanvragen", { headers: { Authorization: "Bearer tok-admin" } }) as never)
    return ((await res.json()) as { aanvragen: Record<string, any>[] }).aanvragen
  }
  await seed({ analysisStatus: "analyzing" })
  await fakeDb.collection("aanvragen").doc("a2").set({ ...AANVRAAG, analysisStatus: "analyzing", analysisStartedAt: Date.now() - 5 * 60 * 1000 })
  await fakeDb.collection("aanvragen").doc("a3").set({ ...AANVRAAG, analysisStatus: "analyzing", analysisStartedAt: Date.now() - 31 * 60 * 1000 })
  await fakeDb.collection("aanvragen").doc("a4").set({ ...AANVRAAG, analysisStatus: "data_ready" })
  const rijen = await vraagLijst()
  const van = (id: string) => rijen.find((x) => x.id === id)!
  eq("one that hung from before the start was recorded: clean again", [van("a1").analysisStatus, fakeDb.read("aanvragen", "a1")?.analysisStatus], [undefined, null])
  eq("one that is busy for five minutes: left alone", van("a2").analysisStatus, "analyzing")
  eq("one that was started and did not finish: says so", [van("a3").analysisStatus, /niet afgerond/.test(van("a3").analysisError), fakeDb.read("aanvragen", "a3")?.analysisStatus], ["error", true, "error"])
  eq("a finished one is not touched", van("a4").analysisStatus, "data_ready")

  console.log(fails ? `\n${fails} FAILED` : "\nall passed")
  process.exit(fails ? 1 : 0)
}
main().catch((err) => { console.error(err); process.exit(1) })
