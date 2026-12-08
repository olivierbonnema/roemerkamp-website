// The banner above a pre-filled termsheet (components/admin/prefill-verslag.tsx),
// rendered without a browser. Every name and address is made up.
//
// Run from the repo root (the page is built first, because it is JSX):
//   npx esbuild test/dossier/verslag.test.tsx --bundle --platform=node --jsx=automatic --tsconfig=tsconfig.json --outfile=/tmp/verslag.test.cjs && node /tmp/verslag.test.cjs
import { renderToStaticMarkup } from "react-dom/server"
import { PrefillVerslag, eersteRegel, geldigVerslag } from "../../components/admin/prefill-verslag"
import type { Leesverslag } from "../../lib/dossier-lezen"

let fails = 0
const ok = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${extra ? ": " + extra : ""}`); if (!cond) fails++
}
const html = (lezen: unknown) => renderToStaticMarkup(<PrefillVerslag lezen={lezen} />)
const tekst = (lezen: unknown) => html(lezen).replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ").trim()

const leeg: Leesverslag = { gelezen: [], ingekort: [], nietGelezen: [], scans: [], ai: null, omschrijvingen: [], kadaster: [] }
const vol: Leesverslag = {
  gelezen: ["Kadaster Akte Hyp4 12345-67.pdf", "taxatie.pdf", "paspoort.pdf"],
  ingekort: ["taxatie.pdf"],
  nietGelezen: [{ naam: "ID scan.pdf", reden: "scan" }, { naam: "cijfers.xlsx", reden: "soort" }],
  scans: ["paspoort.pdf"],
  ai: { ok: true, model: "model-x" },
  omschrijvingen: [{ adres: "Dorpsstraat 1, Voorbeeldstad", letterlijkUit: "Kadaster Akte Hyp4 12345-67.pdf" }, { adres: "Kerkweg 12, Voorbeeldstad", letterlijkUit: null }],
  kadaster: [{
    adres: "Dorpsstraat 1, Voorbeeldstad", aanduiding: "Voorbeeldstad B 1234", eigenaren: ["J. Jansen (eigendom, 1/1)"],
    hypotheken: [{ hypotheekhouder: "Voorbeeldbank N.V.", bedrag: 350000, datum: "12-03-2019" }], beslagen: [{ beslaglegger: "Ontvanger", bedrag: 0, datum: "" }], geenHypotheken: false, geenBeslagen: false,
  }, {
    adres: "Kerkweg 12, Voorbeeldstad", aanduiding: "", eigenaren: [], hypotheken: [], beslagen: [], geenHypotheken: true, geenBeslagen: true,
  }],
}

/* ---------- the first line says what happened ---------- */
ok("no report (an old session): a neutral line, no claim about documents", !/stukken|documenten/.test(eersteRegel(null).tekst) && eersteRegel(null).goed)
ok("nothing read and nothing wrong: says no documents were read", /geen stukken gelezen/.test(eersteRegel(leeg).tekst) && eersteRegel(leeg).goed)
ok("nothing read because nothing could be read: that is a warning", !eersteRegel({ ...leeg, nietGelezen: [{ naam: "x.pdf", reden: "scan" }] }).goed)
ok("three documents read", /3 gelezen stukken/.test(eersteRegel(vol).tekst) && eersteRegel(vol).goed)
ok("one document read", /1 gelezen stuk\./.test(eersteRegel({ ...vol, gelezen: ["a.pdf"] }).tekst))
const kapot: Leesverslag = { ...vol, ai: { ok: false, uitleg: "Het AI-model waarmee het portaal de stukken leest wordt niet meer geleverd." } }
ok("the model failed: a warning that names the reason and what was used instead", !eersteRegel(kapot).goed && /De AI heeft de stukken niet gelezen\. Het AI-model .* niet meer geleverd\. Het formulier is alleen ingevuld met de gegevens van de aanvraag/.test(eersteRegel(kapot).tekst))
const metRegel: Leesverslag = { ...kapot, omschrijvingen: [{ adres: "Dorpsstraat 1, Voorbeeldstad", letterlijkUit: "akte.pdf", regel: true, zeker: true, aantal: 1 }] }
ok("the model failed but the omschrijving came out of the deed by rule: the first line says so", /De kadastrale omschrijving is zonder AI uit de akte gehaald; de rest is ingevuld met de gegevens van de aanvraag/.test(eersteRegel(metRegel).tekst))
ok("an omschrijving by rule names the deed and says no AI was used", tekst(metRegel).includes("De kadastrale omschrijving van Dorpsstraat 1, Voorbeeldstad is letterlijk uit akte.pdf gehaald, zonder AI.") && !tekst(metRegel).includes("registergoederen"))
const tweeGoederen = tekst({ ...vol, omschrijvingen: [{ adres: "Dorpsstraat 1, Voorbeeldstad", letterlijkUit: "akte.pdf", regel: true, zeker: true, aantal: 2 }] })
ok("a deed with two registergoederen: both are in it and the adviser is asked to take out what is no onderpand", tweeGoederen.includes("De akte beschrijft 2 registergoederen. Ze staan alle 2 in de omschrijving; haal weg wat geen onderpand is."))
const onzeker = tekst({ ...vol, omschrijvingen: [{ adres: "Dorpsstraat 1, Voorbeeldstad", letterlijkUit: "akte.pdf", regel: true, zeker: false, aantal: 1 }] })
ok("an omschrijving the rule is not sure of asks for a check by hand", onzeker.includes("Let op: de kadastrale omschrijving van Dorpsstraat 1, Voorbeeldstad is uit akte.pdf gehaald, maar het is niet zeker dat het begin en het einde kloppen. Leg hem naast de akte.") && !onzeker.includes("zonder AI"))
const over = html({ ...vol, nietGeplaatst: [{ tekst: "een perceel grond, kadastraal bekend gemeente Voorbeeldstad, sectie B nummer 1235", uit: "akte.pdf" }] }).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")
ok("a registergoed that was placed nowhere is shown in full, so it can be copied", over.includes("In akte.pdf staat nog een registergoed dat bij geen onderpand is gezet:") && over.includes("een perceel grond, kadastraal bekend gemeente Voorbeeldstad, sectie B nummer 1235"))

/* ---------- the banner ---------- */
const t = tekst(vol)
ok("a copied omschrijving names the document it came from", t.includes("De kadastrale omschrijving van Dorpsstraat 1, Voorbeeldstad is letterlijk overgenomen uit Kadaster Akte Hyp4 12345-67.pdf."))
ok("one that is no copy asks to lay it next to the akte", t.includes("Let op: de kadastrale omschrijving van Kerkweg 12, Voorbeeldstad is niet letterlijk in de gelezen stukken teruggevonden. Leg hem naast de akte."))
ok("owner, parcel and mortgage of the Kadaster are shown", t.includes("Dorpsstraat 1, Voorbeeldstad, kadastraal Voorbeeldstad B 1234") && t.includes("Eigenaar: J. Jansen (eigendom, 1/1)") && /Ingeschreven hypotheek: Voorbeeldbank N\.V\., € 350\.000, 12-03-2019/.test(t))
ok("a beslag without a name or amount is still shown", t.includes("Beslag: Ontvanger"))
const regel = tekst({ ...vol, kadaster: [{ ...vol.kadaster[0], bron: "Kadaster Hypotheekinformatie.pdf", letOp: ["er staat een beslag in"], hypotheken: [{ hypotheekhouder: "Voorbeeldbank N.V.", bedrag: 750000, datum: "2010-12-31", stuk: "Hyp3 61001/116", ookOp: ["Voorbeelddorp L 51", "Voorbeelddorp L 443"] }] }] })
ok("facts the rule read: where they came from, the day the Dutch way, the stuk and the other objects", regel.includes("(uit Kadaster Hypotheekinformatie.pdf, zonder AI)") && /Ingeschreven hypotheek: Voorbeeldbank N\.V\., € 750\.000, 31-12-2010, Hyp3 61001\/116 ?\. Ook gevestigd op Voorbeelddorp L 51 en Voorbeelddorp L 443/.test(regel), regel.slice(regel.indexOf("Ingeschreven hypotheek"), regel.indexOf("Ingeschreven hypotheek") + 160))
ok("what the rule was not sure of is said, with the overview it is about", regel.includes("Let op, Kadaster Hypotheekinformatie.pdf: er staat een beslag in. Lees het stuk zelf."))
ok("no mortgage and no beslag is said in words", t.includes("Geen hypotheken ingeschreven") && t.includes("Geen beslagen ingeschreven"))
ok("a mortgage that was not taken over is said not to be in the termsheet", t.includes("staat niet in de termsheet"))
const over2 = tekst({ ...vol, overgenomen: [{ adres: "Dorpsstraat 1, Voorbeeldstad", rang: "2e", aantal: 1, meer: false }] })
ok("a mortgage that was taken over: where it stands, which rank, and what is left to fill in", over2.includes("De ingeschreven hypotheek op Dorpsstraat 1, Voorbeeldstad staat in de termsheet als voorgaande hypotheek, met het recht van hypotheek op 2e. Vul de actuele hoofdsom in. Wordt een hypotheek met deze lening afgelost, kies dan een lager recht van hypotheek.") && !over2.includes("staat niet in de termsheet"))
ok("more than three: said", tekst({ ...vol, overgenomen: [{ adres: "Dorpsstraat 1, Voorbeeldstad", rang: "4e", aantal: 3, meer: true }] }).includes("De 3 ingeschreven hypotheken op Dorpsstraat 1, Voorbeeldstad staan in de termsheet") && tekst({ ...vol, overgenomen: [{ adres: "Dorpsstraat 1, Voorbeeldstad", rang: "4e", aantal: 3, meer: true }] }).includes("Het Kadaster noemt er meer dan drie"))
const metHet = html({ ...vol, omschrijvingen: [{ adres: "Dorpsstraat 1, Voorbeeldstad", letterlijkUit: "akte.pdf", regel: true, zeker: true, aantal: 1, lidwoord: ["het"] }] }).replace(/<[^>]+>/g, "").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, " ")
ok("an article the portal added is named, with that it is not in the deed", metHet.includes('Voor de omschrijving van Dorpsstraat 1, Voorbeeldstad is het lidwoord "het" gezet. Dat staat niet in de akte.'), metHet.slice(0, 400))
ok("an article the portal could not choose is asked of the adviser", tekst({ ...vol, omschrijvingen: [{ adres: "Dorpsstraat 1, Voorbeeldstad", letterlijkUit: "akte.pdf", regel: true, zeker: true, aantal: 1, zonderLidwoord: true }] }).includes("Let op: de omschrijving van Dorpsstraat 1, Voorbeeldstad begint zonder lidwoord. Zet er zelf de, het of een voor."))
ok("documents that were not read are named with the reason", t.includes("Niet gelezen: ID scan.pdf (het is een scan of foto en die is nog niet gelezen); cijfers.xlsx (dit soort bestand kan het portaal niet lezen)."))
ok("a document the model read from a scan is marked in the list", t.includes("paspoort.pdf (scan of foto, gelezen door de AI)"))
const uitScan = tekst({ ...vol, scans: ["Kadaster Akte Hyp4 12345-67.pdf"] })
ok("an omschrijving that comes from a scanned akte asks for a check by hand, and is not called a literal copy", uitScan.includes("Let op: de kadastrale omschrijving van Dorpsstraat 1, Voorbeeldstad komt uit Kadaster Akte Hyp4 12345-67.pdf. Dat is een scan die door de AI is gelezen. Leg hem naast de akte.") && !uitScan.includes("is letterlijk overgenomen"))
ok("the documents that were read are listed, a cut one marked", /Welke stukken zijn gelezen/.test(t) && t.includes("taxatie.pdf (alleen het eerste deel)") && !t.includes("paspoort.pdf (alleen"))
ok("the name of the model is not on the screen", !t.includes("model-x"))
ok("no dashes in any sentence", !/[\u2013\u2014]/.test(t + tekst(kapot) + tekst(leeg) + tekst(null)))
ok("without mortgages the note about them is not there", !tekst({ ...vol, kadaster: [vol.kadaster[1]] }).includes("Deze hypotheken"))
ok("an empty report shows one line and nothing else", html(leeg).match(/<p/g)?.length === 1 && !html(leeg).includes("<details"))

/* ---------- something else in the session storage ---------- */
ok("something that is no report is treated as none", geldigVerslag({ gelezen: "x" }) === null && geldigVerslag(null) === null && geldigVerslag("x") === null && geldigVerslag({ ...vol, kadaster: [{ adres: "x" }] }) === null)
ok("and the banner does not break on it", tekst({ gelezen: 5, kadaster: "x" }) === eersteRegel(null).tekst && tekst(undefined) === eersteRegel(null).tekst)
ok("a real report is one", JSON.stringify(geldigVerslag(vol)) === JSON.stringify({ ...vol, nietGeplaatst: [], overgenomen: [] }))
const oud = { ...vol } as Record<string, unknown>; delete oud.scans
ok("a report from before scans were read has none", JSON.stringify(geldigVerslag(oud)?.scans) === "[]" && tekst(oud).includes("3 gelezen stukken"))

// Reading with the model switched off (lib/ai-lezen.ts): a choice, not a failure.
const uit: Leesverslag = { ...leeg, gelezen: ["akte.pdf", "hyp.pdf", "taxatie.pdf"], ai: { ok: false, uit: true, uitleg: "Het lezen van stukken door de AI staat uit." } }
ok("switched off, nothing found by rule: says so without a warning", eersteRegel(uit).goed && eersteRegel(uit).tekst === "Het lezen van stukken door de AI staat uit. Het formulier is alleen ingevuld met de gegevens van de aanvraag. Controleer alle velden voor je opslaat.", eersteRegel(uit).tekst)
const uitAkte: Leesverslag = { ...uit, omschrijvingen: [{ adres: "Dorpsstraat 1", letterlijkUit: "akte.pdf", regel: true, zeker: true }] }
ok("switched off, the omschrijving by rule: named", /Zonder AI is uit de stukken gehaald: de kadastrale omschrijving uit de akte\. De rest is ingevuld met de gegevens van de aanvraag\./.test(eersteRegel(uitAkte).tekst), eersteRegel(uitAkte).tekst)
const uitBeide: Leesverslag = { ...uitAkte, overgenomen: [{ adres: "Dorpsstraat 1", rang: "2e", aantal: 1, meer: false }] }
ok("switched off, omschrijving and mortgages by rule: both named", /Zonder AI zijn uit de stukken gehaald: de kadastrale omschrijving uit de akte en de ingeschreven hypotheken uit de hypotheekinformatie\./.test(eersteRegel(uitBeide).tekst), eersteRegel(uitBeide).tekst)
ok("switched off: the banner does not say the model failed, and the list of documents says they were searched without the model", !/De AI heeft de stukken niet gelezen/.test(tekst(uitBeide)) && /Welke stukken zijn doorzocht zonder AI/.test(tekst(uitBeide)) && !/Welke stukken zijn gelezen/.test(tekst(uitBeide)))
ok("switched on: the list of documents is called as before", /Welke stukken zijn gelezen/.test(tekst(vol)))

console.log(fails ? `\n${fails} FAILED` : "\nall passed")
process.exit(fails ? 1 : 0)
