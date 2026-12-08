// The pre-fill of a termsheet reads the dossier: the real route handler
// (app/api/admin/extract-termsheet), the real asking of the model (lib/ai.ts),
// "Gegevens extraheren" (app/api/admin/trigger-analysis) and the list of
// aanvragen, against the in-memory database, a stand-in for SharePoint, a
// stand-in for the model and a stand-in for reading a pdf. No request leaves
// this test. Every name, address, parcel and number is made up.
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
//   6. "Gegevens extraheren" says so when the service is off, and an aanvraag
//      that hung on "analyzing" is freed.
import "../concepten/harness/setup"
import { fakeDb } from "../concepten/harness/fake-firestore"
import { activity } from "../concepten/harness/stubs/activity-log"
import { fakeDrive } from "../concepten/harness/fake-graph"
import { sdk, fout, tekst } from "./stubs/anthropic"
import { AI_MODELLEN, vraagAi } from "../../lib/ai"
import { POST as extract } from "../../app/api/admin/extract-termsheet/route"
import { POST as trigger } from "../../app/api/admin/trigger-analysis/route"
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
let railway: "uit" | "aan" | "onbereikbaar" = "uit"
const railwayCalls: unknown[] = []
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
  if (u.host === "web-production-bcfbf.up.railway.app") {
    railwayCalls.push(JSON.parse(String(init?.body || "{}")))
    if (railway === "onbereikbaar") throw new TypeError("fetch failed")
    return railway === "aan" ? new Response('{"status":"processing"}', { status: 202 }) : new Response("Not Found", { status: 404 })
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
  fakeDb.reset(); sdk.reset(); activity.length = 0; downloads.length = 0; railwayCalls.length = 0
  map = dossier(); mapKapot = false; railway = "uit"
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

async function main() {
  /* ---------- who may ask ---------- */
  await seed()
  eq("without a login nothing is read", (await vraagExtract("")).status, 401)
  eq("a partner cannot ask", (await vraagExtract("tok-A")).status, 401)
  ok("and nothing was fetched or asked for them", downloads.length === 0 && sdk.calls.length === 0)

  /* ---------- the documents reach the model ---------- */
  sdk.antwoord = () => tekst("```json\n" + JSON.stringify(ANTWOORD) + "\n```")
  let r = await vraagExtract()
  eq("the pre-fill answers", r.status, 200)
  eq("the model is asked once, the first model", sdk.calls.map((c) => c.model), [AI_MODELLEN[0]])
  const prompt = sdk.calls[0].prompt
  const tekstDeel = prompt.slice(prompt.indexOf("Document text:"))
  const volgorde = [...tekstDeel.matchAll(/^--- (.+) ---$/gm)].map((m) => m[1])
  eq("every readable document is in it, the Kadaster's first", volgorde, [
    "Kadaster Hypotheekinformatie Voorbeeldstad B 1234 2026-12-07.pdf", "Kadaster Eigendomsinformatie Voorbeeldstad B 1234 2026-12-07.pdf", "Kadaster Akte Hyp4 12345-67 2026-12-08.pdf",
    "aanvraag-samenvatting.txt", "bankafschrift.pdf",
  ])
  ok("the text of a pdf is in it", tekstDeel.includes("Hypothecair bericht object") && tekstDeel.includes("sectie B nummer 1234"))
  ok("a BSN, an IBAN and a passport number are not", !/999970124|NWH824R51|0417 1643/.test(prompt) && prompt.includes("[BSN-MASKED]") && prompt.includes("[IBAN-MASKED]") && prompt.includes("[DOCNR-MASKED]"))
  ok("the model is told to copy the omschrijving and not to derive a rank", /COPY IT LITERALLY/.test(prompt) && /Never work it out from the mortgages that are registered now/.test(prompt))
  ok("the instruction holds no real address", !/Venray|Spurkt/i.test(prompt))

  const lezen = r.json.source.lezen
  eq("the answer names what was read", lezen.gelezen, volgorde)
  eq("and what was not, with the reason", lezen.nietGelezen, [{ naam: "paspoort.jpg", reden: "soort" }, { naam: "ID scan.pdf", reden: "scan" }, { naam: "beschadigd.pdf", reden: "fout" }])
  eq("and that the model answered", lezen.ai, { ok: true, model: AI_MODELLEN[0] })
  eq("the count on the old field is the real count", [r.json.source.documentsProcessed, r.json.source.oneDriveFiles], [5, 5])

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
  eq("a mortgage registered now is not put in the termsheet as one that stays", objecten.map((o: any) => [o.hypotheekRank, o.priorLienholders]), [["1e", []], ["1e", []]])

  sdk.antwoord = () => tekst(JSON.stringify({ ...ANTWOORD, hypotheekRank: "2e" }))
  r = await vraagExtract()
  eq("with a rank from a document, the lender before it comes along", [r.json.termsheetData.objects[0].hypotheekRank, r.json.termsheetData.objects[0].priorLienholders], ["2e", ANTWOORD.priorLienholders])
  sdk.antwoord = () => tekst(JSON.stringify({ ...ANTWOORD, hypotheekRank: "eerste" }))
  r = await vraagExtract()
  eq("a rank that is no rank is ignored", r.json.termsheetData.objects[0].hypotheekRank, "1e")

  /* ---------- an omschrijving that is no copy ---------- */
  const anders = JSON.parse(JSON.stringify(ANTWOORD))
  anders.objects[1].kadastraleOmschrijving = "Woonhuis aan de Dorpsstraat 1 te Voorbeeldstad, kadastraal bekend Voorbeeldstad B 1234, groot 3 are en 12 centiare"
  sdk.antwoord = () => tekst(JSON.stringify(anders))
  r = await vraagExtract()
  eq("it is still put in the form", r.json.termsheetData.objects[0].description, anders.objects[1].kadastraleOmschrijving)
  eq("but reported as not found in the documents", r.json.source.lezen.omschrijvingen[1], { adres: "Dorpsstraat 1, Voorbeeldstad", letterlijkUit: null })

  /* ---------- an object the form does not have ---------- */
  const extra = JSON.parse(JSON.stringify(ANTWOORD))
  extra.objects.push({ address: "Molenpad 9, Voorbeeldstad", kadastraleOmschrijving: "" })
  sdk.antwoord = () => tekst(JSON.stringify(extra))
  r = await vraagExtract()
  eq("it is added, not laid over another one", r.json.termsheetData.objects.map((o: any) => o.address), ["Dorpsstraat 1, Voorbeeldstad", "Kerkweg 12, Voorbeeldstad", "Molenpad 9, Voorbeeldstad"])

  /* ---------- the model: retired, refused, silent, rubbish ---------- */
  sdk.calls = []
  sdk.antwoord = (model) => (model === AI_MODELLEN[0] ? fout(404, "NotFoundError") : tekst(JSON.stringify(ANTWOORD)))
  r = await vraagExtract()
  eq("a retired first model: the second one is asked", sdk.calls.map((c) => c.model), [...AI_MODELLEN])
  eq("and the answer says which one read", [r.json.source.lezen.ai, r.json.termsheetData.objects[0].description], [{ ok: true, model: AI_MODELLEN[1] }, AKTE])

  sdk.calls = []
  sdk.antwoord = () => fout(404, "NotFoundError")
  r = await vraagExtract()
  eq("every model retired: the pre-fill still answers, with the form's own fields", [r.status, r.json.termsheetData.objects.length, r.json.termsheetData.objects[0].description], [200, 2, ""])
  ok("and says the documents were not used, and why", r.json.source.lezen.ai.ok === false && /niet meer geleverd/.test(r.json.source.lezen.ai.uitleg))
  eq("what was read is still named", r.json.source.lezen.gelezen.length, 5)

  for (const [status, woord] of [[401, /sleutel/], [429, /overbelast|tegoed/], [500, /fout/]] as [number, RegExp][]) {
    sdk.calls = []
    sdk.antwoord = () => fout(status)
    r = await vraagExtract()
    ok(`status ${status} of the model is told, and no second model is tried`, r.status === 200 && r.json.source.lezen.ai.ok === false && woord.test(r.json.source.lezen.ai.uitleg) && sdk.calls.length === 1)
  }
  sdk.antwoord = () => fout(0, "APIConnectionTimeoutError")
  r = await vraagExtract()
  ok("a model that does not answer in time is told", /niet op tijd/.test(r.json.source.lezen.ai.uitleg))
  sdk.geenSleutel = true
  r = await vraagExtract()
  ok("no key for the model is told", r.status === 200 && /sleutel/.test(r.json.source.lezen.ai.uitleg))
  sdk.geenSleutel = false
  sdk.antwoord = () => tekst("Ik kan dat niet doen.")
  r = await vraagExtract()
  ok("an answer that is no JSON is told", r.json.source.lezen.ai.ok === false && /niet leesbaar/.test(r.json.source.lezen.ai.uitleg))
  sdk.antwoord = () => tekst('{"objects":[{"address":"Dorps', "max_tokens")
  r = await vraagExtract()
  ok("an answer that was cut off is told", /afgekapt/.test(r.json.source.lezen.ai.uitleg))
  const direct = await vraagAi({ prompt: "x", maxTokens: 10 }, [])
  eq("without any model to ask, that is the answer", direct.ok, false)

  /* ---------- the folder and the files ---------- */
  await seed()
  mapKapot = true
  sdk.antwoord = () => tekst(JSON.stringify(ANTWOORD))
  r = await vraagExtract()
  eq("a folder that cannot be listed: the pre-fill answers and says so", [r.status, r.json.source.lezen.nietGelezen, r.json.source.lezen.ai], [200, [{ naam: "de dossiermap", reden: "fout" }], null])
  ok("the model is not asked about nothing", sdk.calls.length === 0)

  await seed()
  map.find((b) => b.id === "f6")!.kapot = true
  sdk.antwoord = () => tekst(JSON.stringify(ANTWOORD))
  r = await vraagExtract()
  ok("a document that cannot be fetched is named, the others are read", r.json.source.lezen.nietGelezen.some((n: any) => n.naam.startsWith("Kadaster Eigendomsinformatie") && n.reden === "fout") && r.json.source.lezen.gelezen.length === 4)

  await seed({ driveFolderId: "" })
  r = await vraagExtract()
  eq("an aanvraag without a dossier folder: nothing read, nothing asked, no complaint", [r.status, r.json.source.lezen.gelezen, r.json.source.lezen.nietGelezen, r.json.source.lezen.ai, sdk.calls.length], [200, [], [], null, 0])

  await seed()
  map = [{ id: "g1", name: "groot.pdf", inhoud: `PDF:${"woord ".repeat(5000)}` }]
  sdk.antwoord = () => tekst("{}")
  r = await vraagExtract()
  eq("a long document: its first part is read, and that is said", r.json.source.lezen.ingekort, ["groot.pdf"])

  /* ---------- what the adviser adds in the window ---------- */
  await seed()
  map = []
  sdk.antwoord = () => tekst(JSON.stringify({ objects: [{ address: "Dorpsstraat 1, Voorbeeldstad", kadastraleOmschrijving: AKTE }] }))
  r = await vraagExtract("tok-admin", {
    aanvraagId: "a1", extraText: "Rente 8% afgesproken, IBAN NL91 ABNA 0417 1643 00",
    files: new File([aktePdf], "akte levering.pdf", { type: "application/pdf" }),
  })
  ok("a file added in the window is read", r.json.source.lezen.gelezen.join() === "akte levering.pdf (toegevoegd)" && r.json.source.filesUploaded === 1)
  ok("and the omschrijving is checked against it", r.json.source.lezen.omschrijvingen[0].letterlijkUit === "akte levering.pdf (toegevoegd)")
  ok("typed notes go along, masked", sdk.calls[0].prompt.includes("Rente 8% afgesproken") && !sdk.calls[0].prompt.includes("0417 1643"))
  r = await vraagExtract("tok-admin", { aanvraagId: "a1", files: new File(["xx"], "foto.png", { type: "image/png" }) })
  eq("an added picture is named as not read", r.json.source.lezen.nietGelezen, [{ naam: "foto.png", reden: "soort" }])

  eq("an unknown aanvraag", (await vraagExtract("tok-admin", { aanvraagId: "bestaat-niet" })).status, 404)
  eq("no aanvraag", (await vraagExtract("tok-admin", {})).status, 400)

  /* ---------- "Gegevens extraheren": the service is off ---------- */
  const vraagTrigger = async (token = "tok-admin", id = "a1") => {
    const res = await trigger(new Request("https://x.test/api/admin/trigger-analysis", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ aanvraagId: id }) }) as never)
    return { status: res.status, json: (await res.json()) as Record<string, any> }
  }
  await seed()
  eq("only an admin", (await vraagTrigger("tok-A")).status, 401)
  let t = await vraagTrigger()
  eq("the service is off: the button is told", [t.status, t.json.code], [503, "dienst_uit"])
  ok("in words a colleague understands", /staat uit/.test(t.json.error) && !/[\u2013\u2014]/.test(t.json.error))
  eq("the aanvraag does not hang on analyzing", [fakeDb.read("aanvragen", "a1")?.analysisStatus, fakeDb.read("aanvragen", "a1")?.analysisError], ["error", t.json.error])
  ok("the service was asked with a signed request", railwayCalls.length === 1 && (railwayCalls[0] as any).applicationId === "a1" && (railwayCalls[0] as any).folderId === "map1" && /^[0-9a-f]{64}$/.test((railwayCalls[0] as any).signature))
  ok("the attempt is in the log, with the outcome", activity.length === 1 && activity[0].action === "analysis_triggered" && (activity[0].details as any).uitkomst === "dienst_uit")
  railway = "onbereikbaar"
  t = await vraagTrigger()
  eq("a service that cannot be reached at all: the same", [t.status, fakeDb.read("aanvragen", "a1")?.analysisStatus], [503, "error"])
  railway = "aan"
  t = await vraagTrigger()
  const na = fakeDb.read("aanvragen", "a1")!
  ok("a service that takes the job: analyzing, with the start recorded and the old error gone", t.status === 200 && na.analysisStatus === "analyzing" && typeof na.analysisStartedAt === "number" && na.analysisError === null)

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
  eq("one the service took and did not finish in half an hour: says so", [van("a3").analysisStatus, /niet afgerond/.test(van("a3").analysisError), fakeDb.read("aanvragen", "a3")?.analysisStatus], ["error", true, "error"])
  eq("a finished one is not touched", van("a4").analysisStatus, "data_ready")

  console.log(fails ? `\n${fails} FAILED` : "\nall passed")
  process.exit(fails ? 1 : 0)
}
main().catch((err) => { console.error(err); process.exit(1) })
