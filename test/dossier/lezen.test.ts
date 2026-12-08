// The rules for reading the documents of a dossier (lib/dossier-lezen.ts):
// which files, in which order, how much of each, and whether a kadastrale
// omschrijving that comes back is a copy of what the deed says. No network.
// Every name, address and parcel here is made up.
//
// Run from the repo root:
//   npx tsx test/dossier/lezen.test.ts
import {
  afbeeldingType, eigenBestand, kiesBestanden, koppelObjecten, leesJson, leesObject, leessoort, letterlijkIn, maskeer, skelet, stelSamen, voorrang,
  MAX_BESTANDEN, MAX_BESTAND_BYTES, MAX_TEKENS_PER_STUK, MAX_TEKENS_TOTAAL, NIET_GELEZEN_TEKST,
} from "../../lib/dossier-lezen"

let fails = 0
const ok = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${extra ? ": " + extra : ""}`); if (!cond) fails++
}
const eq = (label: string, got: unknown, want: unknown) => ok(label, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)

const f = (name: string, size = 1000, mimeType = "") => ({ name, id: `id-${name}`, mimeType, size })

/* ---------- which files ---------- */
eq("a pdf, a Word file, a text file and a mail can be read", ["a.PDF", "b.docx", "c.txt", "d.eml"].map((n) => leessoort(n, "")), ["pdf", "docx", "tekst", "tekst"])
eq("a photo is a kind of its own: the model has to look at it", ["foto.jpg", "scan.PNG", "x.jpeg"].map((n) => leessoort(n, "")), ["afbeelding", "afbeelding", "afbeelding"])
eq("a spreadsheet, an old Word file and a photo format the model does not take cannot be read", ["cijfers.xlsx", "oud.doc", "foto.heic"].map((n) => leessoort(n, "")), [null, null, null])
eq("the media type of a photo comes from its name", ["a.jpg", "b.PNG", "c.pdf"].map(afbeeldingType), ["image/jpeg", "image/png", ""])
eq("the kind the library reports counts when the name says nothing", leessoort("scan zonder extensie", "application/pdf"), "pdf")

let keuze = kiesBestanden([f("_marker_.txt"), f("Gegevensoverzicht-Jan_Jansen.pdf"), f("cijfers.xlsx"), f("groot.pdf", MAX_BESTAND_BYTES), f("gewoon.pdf"), f("foto.jpg")])
eq("the portal's own files are skipped without a word: its markers and its Gegevensoverzicht", [eigenBestand("_marker_.txt"), eigenBestand("Gegevensoverzicht-Jan_Jansen.pdf"), eigenBestand("Gegevensoverzicht Jan Jansen.pdf"), eigenBestand("gegevens klant.pdf")], [true, true, true, false])
eq("what is left out is named with the reason", keuze.nietGelezen, [{ naam: "cijfers.xlsx", reden: "soort" }, { naam: "groot.pdf", reden: "te_groot" }])
eq("the rest is read", keuze.lezen.map((x) => [x.name, x.soort]), [["gewoon.pdf", "pdf"], ["foto.jpg", "afbeelding"]])
eq("the caller can ask for more than the usual number", kiesBestanden(Array.from({ length: 50 }, (_, i) => f(`s${i}.pdf`)), 60).lezen.length, 50)

eq("what the Kadaster delivered and deeds go first", ["Kadaster Eigendomsinformatie Voorbeeldstad B 1234 2026-12-07.pdf", "Kadaster Akte Hyp4 12345-67 2026-12-08.pdf", "akte van levering.pdf", "Hypotheekakte.pdf"].map(voorrang), [0, 0, 0, 0])
eq("then the purchase agreement, the valuation, KvK and identity", ["Koopovereenkomst.pdf", "taxatierapport.pdf", "KvK uittreksel.pdf", "paspoort.pdf", "aanvraag-samenvatting.txt"].map(voorrang), [1, 1, 1, 1, 1])
eq("then everything else", ["jaarrekening 2024.pdf", "bankafschrift.pdf"].map(voorrang), [2, 2])
keuze = kiesBestanden([f("bankafschrift.pdf"), f("paspoort.pdf"), f("jaarrekening.pdf"), f("Kadaster Akte Hyp4 12345-67.pdf"), f("taxatie.pdf")])
eq("the order within a group is the order of the folder", keuze.lezen.map((x) => x.name), ["Kadaster Akte Hyp4 12345-67.pdf", "paspoort.pdf", "taxatie.pdf", "bankafschrift.pdf", "jaarrekening.pdf"])

const veel = Array.from({ length: MAX_BESTANDEN + 3 }, (_, i) => f(`stuk ${String(i).padStart(2, "0")}.pdf`))
keuze = kiesBestanden([...veel, f("Kadaster Hypotheekinformatie.pdf")])
ok("no more than the maximum is read at once", keuze.lezen.length === MAX_BESTANDEN)
ok("and a Kadaster document at the end of the folder is not the one that falls off", keuze.lezen[0].name === "Kadaster Hypotheekinformatie.pdf")
eq("the ones that fall off are named", keuze.nietGelezen.map((n) => n.reden), ["te_veel", "te_veel", "te_veel", "te_veel"])
ok("every reason has a sentence for the screen", Object.values(NIET_GELEZEN_TEKST).every((t) => t.length > 10 && !/[\u2013\u2014]/.test(t)))

/* ---------- what may not go to the model ---------- */
eq("a BSN, an IBAN and a document number are masked", maskeer("BSN 999970124, rekening NL91 ABNA 0417 1643 00, paspoort NWH824R51"), "BSN [BSN-MASKED], rekening [IBAN-MASKED], paspoort [DOCNR-MASKED]")
const akte = "het woonhuis met ondergrond en tuin, plaatselijk bekend 1234 AB Voorbeeldstad, Dorpsstraat 1, kadastraal bekend gemeente Voorbeeldstad, sectie B nummer 1234, groot drie are en twaalf centiare (3.12 a)"
eq("a kadastrale omschrijving passes through unchanged", maskeer(akte), akte)

/* ---------- how much of each ---------- */
let samen = stelSamen([{ naam: "kort.pdf", tekst: "abc" }, { naam: "lang.pdf", tekst: "x".repeat(MAX_TEKENS_PER_STUK + 10) }])
eq("a long document is cut at the limit and named", [samen.stukken[1].tekst.length, samen.ingekort], [MAX_TEKENS_PER_STUK, ["lang.pdf"]])
ok("the model gets every document under its name", samen.tekst.startsWith("--- kort.pdf ---\nabc\n\n--- lang.pdf ---\n"))
const vol = Array.from({ length: 12 }, (_, i) => ({ naam: `s${i}.pdf`, tekst: "y".repeat(MAX_TEKENS_PER_STUK) }))
samen = stelSamen(vol)
ok("the total stays within the budget", samen.stukken.reduce((n, s) => n + s.tekst.length, 0) <= MAX_TEKENS_TOTAAL)
eq("the documents that do not fit are named, not dropped in silence", [samen.stukken.length, samen.geenRuimte], [9, ["s9.pdf", "s10.pdf", "s11.pdf"]])
ok("what the check compares against is what the model saw", samen.stukken.every((s) => samen.tekst.includes(s.tekst)))

/* ---------- the answer of the model ---------- */
eq("plain JSON", leesJson('{"a":1}'), { a: 1 })
eq("JSON in a code fence", leesJson('```json\n{"a":1}\n```'), { a: 1 })
eq("JSON with a sentence around it", leesJson('Here is the result:\n{"a":{"b":2}}\nDone.'), { a: { b: 2 } })
eq("an answer cut off halfway is no answer", leesJson('{"a":1, "b": "half'), null)
eq("a list is no answer", leesJson("[1,2]"), null)

/* ---------- is the omschrijving a copy of the deed ---------- */
const pagina = `AKTE VAN LEVERING\n\nHeden verscheen voor mij\n1. het  woonhuis met ondergrond en tuin, plaatselijk bekend 1234 AB\nVoorbeeldstad, Dorpsstraat 1, kadas-\ntraal bekend gemeente Voorbeeldstad, sectie B nummer 1234, groot drie\nare en twaalf centiare (3.12 a), hierna te noemen: het verkochte.`
const stukken = [{ naam: "paspoort.pdf", tekst: "iets anders" }, { naam: "Kadaster Akte Hyp4 12345-67.pdf", tekst: pagina }]
eq("a copy is found back, whatever the pdf did to the lines and the spaces", letterlijkIn(akte, stukken), "Kadaster Akte Hyp4 12345-67.pdf")
eq("one changed word and it is not a copy", letterlijkIn(akte.replace("woonhuis", "bedrijfsgebouw"), stukken), null)
eq("a changed parcel number is not a copy", letterlijkIn(akte.replace("1234, groot", "1243, groot"), stukken), null)
eq("a shortened omschrijving that is still literally in the deed counts", letterlijkIn("kadastraal bekend gemeente Voorbeeldstad, sectie B nummer 1234", stukken), "Kadaster Akte Hyp4 12345-67.pdf")
eq("a few letters prove nothing", letterlijkIn("sectie B", stukken), null)
eq("an omschrijving put together from loose facts is not a copy", letterlijkIn("Woonhuis aan de Dorpsstraat 1 te Voorbeeldstad, kadastraal bekend Voorbeeldstad B 1234", stukken), null)
eq("letters and digits only", skelet("Kadas-\ntraal  bekend, Sectie B  nr. 12"), "kadastraalbekendsectiebnr12")

/* ---------- one object out of the answer ---------- */
const obj = leesObject({
  address: "Dorpsstraat 1, Voorbeeldstad", postalCode: "1234 AB", kadastraleOmschrijving: akte, kadastraleAanduiding: "Voorbeeldstad B 1234",
  eigenaren: ["J. Jansen (eigendom, 1/2)", "", 5, "P. Pietersen (eigendom, 1/2)"], hypotheekinformatieGelezen: true,
  bestaandeHypotheken: [{ hypotheekhouder: "Voorbeeldbank N.V.", bedrag: 350000, datum: "12-03-2019" }, { hypotheekhouder: "", bedrag: "veel" }, "rommel"],
  beslagen: [],
})
eq("the fields of an object are read", [obj?.address, obj?.postalCode, obj?.kadastraleOmschrijving === akte, obj?.feiten?.aanduiding], ["Dorpsstraat 1, Voorbeeldstad", "1234 AB", true, "Voorbeeldstad B 1234"])
eq("owners that are no text are dropped", obj?.feiten?.eigenaren, ["J. Jansen (eigendom, 1/2)", "P. Pietersen (eigendom, 1/2)"])
eq("a mortgage without a name and without an amount is dropped", obj?.feiten?.hypotheken, [{ hypotheekhouder: "Voorbeeldbank N.V.", bedrag: 350000, datum: "12-03-2019" }])
eq("no beslag is only said when the hypotheekinformatie was read", [obj?.feiten?.geenBeslagen, obj?.feiten?.geenHypotheken], [true, false])
const zonder = leesObject({ address: "Dorpsstraat 1, Voorbeeldstad", bestaandeHypotheken: [], beslagen: [] })
eq("without that document nothing is claimed about mortgages", zonder?.feiten, null)
const leeg = leesObject({ address: "Dorpsstraat 3, Voorbeeldstad", hypotheekinformatieGelezen: true, bestaandeHypotheken: [], beslagen: [] })
eq("with that document and no mortgage, it says there is none", [leeg?.feiten?.geenHypotheken, leeg?.feiten?.geenBeslagen], [true, true])
eq("something that is no object is nothing", [leesObject(null), leesObject("x")], [null, null])

/* ---------- which onderpand an object belongs to ---------- */
eq("the same street and number, however the rest is written", koppelObjecten(["Dorpsstraat 1, 1234 AB Voorbeeldstad", "Kerkweg 12, 1234 CD Voorbeeldstad"], ["Kerkweg 12, Voorbeeldstad", "Dorpsstraat 1 te Voorbeeldstad"]), [1, 0])
eq("a house number with a letter", koppelObjecten(["Dorpsstraat 3c, 1234 AB Voorbeeldstad"], ["Dorpsstraat 3 C, Voorbeeldstad"]), [0])
eq("number 1 is not number 12", koppelObjecten(["Dorpsstraat 12, Voorbeeldstad", "Dorpsstraat 1, Voorbeeldstad"], ["Dorpsstraat 1, Voorbeeldstad"]), [1])
eq("one left on each side belongs together", koppelObjecten(["Dorpsstr. 1, Voorbeeldstad"], ["Dorpsstraat 1, Voorbeeldstad"]), [0])
eq("two unknown ones are not guessed at", koppelObjecten(["Dorpsstr. 1", "Kerkwg 2"], ["Dorpsstraat 1", "Kerkweg 2"]), [null, null])
eq("an object the form does not have is new", koppelObjecten(["Dorpsstraat 1, Voorbeeldstad"], ["Dorpsstraat 1, Voorbeeldstad", "Molenpad 9, Voorbeeldstad"]), [0, null])
eq("an object without an address is paired only when it is the only one left", koppelObjecten(["Dorpsstraat 1, Voorbeeldstad"], [""]), [0])

console.log(fails ? `\n${fails} FAILED` : "\nall passed")
process.exit(fails ? 1 : 0)
