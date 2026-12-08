// The window "Gegevens uit de stukken" with several onderpanden: which
// document stands under which onderpand (lib/stukken-weergave.ts perOnderpand).
//
// Run from the repo root:
//   npx tsx --tsconfig test/dossier/tsconfig.json test/dossier/groepen.test.ts
//
// Everything in here is made up.
import type { StukRecord } from "../../lib/dossier-uitlezen"
import { aanduidingen, aanduidingSleutel, onderpandenVanStuk, overzicht, perOnderpand } from "../../lib/stukken-weergave"

let fails = 0
let count = 0
const ok = (name: string, cond: boolean, extra = "") => { count++; if (!cond) { fails++; console.log("  FAIL", name, extra) } }
const eq = (name: string, a: unknown, b: unknown) => ok(name, JSON.stringify(a) === JSON.stringify(b), `\n    got  ${JSON.stringify(a)}\n    want ${JSON.stringify(b)}`)

const stuk = (id: string, soort: string, velden: Record<string, unknown>, over: Partial<StukRecord> = {}): StukRecord =>
  ({ itemId: id, naam: `${id}.pdf`, grootte: 1000, versie: 2, status: "gelezen", soort, zekerheid: 1, wijze: "tekst", velden: velden as StukRecord["velden"], gelezenOp: 1, ...over })

const ONDERPANDEN = ["Dorpsstraat 1, 1234 AB Voorbeeldstad", "Kerkweg 12, 1234 CD Voorbeeldstad", "Molenpad 9, 9999 ZZ Elders"]
const OMS1 = "het woonhuis met ondergrond, plaatselijk bekend 1234 AB Voorbeeldstad, Dorpsstraat 1, kadastraal bekend gemeente Voorbeeldstad, sectie B nummer 1234"
const OMS2 = "het bedrijfsgebouw met ondergrond, plaatselijk bekend 1234 CD Voorbeeldstad, Kerkweg 12, kadastraal bekend gemeente Voorbeeldstad, sectie C nummer 987"

const paspoort = stuk("p", "passport", { full_name: "Jan Jansen" })
const hyp1 = stuk("h1", "kadaster_hypotheek", { cadastral_designation: "Voorbeeldstad B 1234", property_address: "Dorpsstraat 1, 1234 AB Voorbeeldstad", mortgages: [] })
const hyp2 = stuk("h2", "kadaster_hypotheek", { cadastral_designation: "Voorbeeldstad C 987", property_address: "Kerkweg 12, 1234 CD Voorbeeldstad", mortgages: [] })
// Names the parcel only: the akte ties that parcel to the first onderpand.
const eig1 = stuk("e1", "kadaster_eigendom", { cadastral_designation: "Voorbeeldstad B 1234", property_address: null })
const akte = stuk("a", "akte_levering", { property_descriptions: [{ description: OMS1, cadastral_designation: "gemeente Voorbeeldstad, sectie B, nummer 1234" }, { description: OMS2, cadastral_designation: "gemeente Voorbeeldstad, sectie C, nummer 987" }] }, { wijze: "regel" })
const taxatie = stuk("t", "property_appraisal", { property_address: "Kerkweg 12 te Voorbeeldstad", market_value: 500000 })
const vreemd = stuk("v", "property_appraisal", { property_address: "Dorpsstraat 12, Voorbeeldstad", market_value: 1 })
const onbekend = stuk("o", "kadaster_eigendom", { cadastral_designation: "Elders Z 5", property_address: null })
const nietGelezen = stuk("n", "", {}, { status: "niet_gelezen", reden: "fout" })
const ALLE = [paspoort, eig1, hyp1, hyp2, akte, taxatie, vreemd, onbekend, nietGelezen]

// A kadastrale aanduiding, however it is written.
eq("the words of a deed and the short form are the same aanduiding", [aanduidingSleutel("gemeente Voorbeeldstad, sectie B, nummer 1234"), aanduidingSleutel("Voorbeeldstad B 1234"), aanduidingSleutel("kadastraal bekend gemeente Voorbeeldstad sectie B nummers 1234")], ["voorbeeldstad b 1234", "voorbeeldstad b 1234", "voorbeeldstad b 1234"])
eq("no aanduiding is no key", [aanduidingSleutel(null), aanduidingSleutel(undefined), aanduidingSleutel(12)], ["", "", ""])

// Which parcel the documents tie to which onderpand.
const kaart = aanduidingen(ALLE, ONDERPANDEN)
eq("the akte and the overviews tie each parcel to its onderpand", [kaart.get("voorbeeldstad b 1234"), kaart.get("voorbeeldstad c 987"), kaart.get("elders z 5")], [[0], [1], undefined])
eq("a document that was not read ties nothing", aanduidingen([{ ...hyp1, status: "niet_gelezen" }], ONDERPANDEN).size, 0)

// One document.
eq("an address names the onderpand", onderpandenVanStuk(hyp2, ONDERPANDEN), [1])
eq("number 1 is not number 12", onderpandenVanStuk(vreemd, ONDERPANDEN), [])
eq("a parcel alone needs another document that ties it", [onderpandenVanStuk(eig1, ONDERPANDEN), onderpandenVanStuk(eig1, ONDERPANDEN, kaart)], [[], [0]])
eq("an akte about two onderpanden names both, the first first", onderpandenVanStuk(akte, ONDERPANDEN, kaart), [0, 1])
eq("a document about no onderpand names none", [onderpandenVanStuk(paspoort, ONDERPANDEN, kaart), onderpandenVanStuk(onbekend, ONDERPANDEN, kaart)], [[], []])
eq("an address wins from a parcel another document ties elsewhere", onderpandenVanStuk(stuk("x", "kadaster_hypotheek", { cadastral_designation: "Voorbeeldstad B 1234", property_address: "Molenpad 9, Elders" }), ONDERPANDEN, kaart), [2])

// The groups of the window.
const o = overzicht(ALLE)
eq("one onderpand or none: no groups, the window stays as it was", [perOnderpand(ALLE, o, [ONDERPANDEN[0]]), perOnderpand(ALLE, o, [])], [null, null])
const g = perOnderpand(ALLE, o, ONDERPANDEN)!
eq("a group per onderpand in the order of the aanvraag, then the rest", g.map((x) => [x.onderpand, x.titel, x.adres]), [[0, "Onderpand 1", ONDERPANDEN[0]], [1, "Onderpand 2", ONDERPANDEN[1]], [2, "Onderpand 3", ONDERPANDEN[2]], [null, "Overige stukken", ""]])
eq("each document stands under its onderpand, in the order of the overview", g.map((x) => x.blokken.map((b) => b.id)), [["e1", "h1", "a"], ["h2", "t"], [], ["p", "v", "o"]])
eq("every block stands in exactly one group", g.flatMap((x) => x.blokken.map((b) => b.id)).sort(), o.blokken.map((b) => b.id).sort())
const akteBlok = g[0].blokken.find((b) => b.id === "a")!
ok("the akte says it is also about the second onderpand", akteBlok.opmerkingen.includes("Dit stuk gaat ook over onderpand 2."), JSON.stringify(akteBlok.opmerkingen))
ok("the block in the plain overview is left as it was", !o.blokken.find((b) => b.id === "a")!.opmerkingen.some((x) => /ook over onderpand/.test(x)))
ok("a document about one onderpand has no such note", !g[1].blokken.some((b) => b.opmerkingen.some((x) => /ook over onderpand/.test(x))))
const drie = stuk("d", "akte_levering", { property_descriptions: [{ description: OMS1 }, { description: OMS2 }, { description: "het perceel grond, plaatselijk bekend Molenpad 9 te Elders" }] })
ok("three onderpanden in one document are named in a sentence", perOnderpand([drie], overzicht([drie]), ONDERPANDEN)![0].blokken[0].opmerkingen.includes("Dit stuk gaat ook over onderpand 2 en 3."))
eq("without a document about no onderpand there is no group for the rest", perOnderpand([hyp1, hyp2], overzicht([hyp1, hyp2]), ONDERPANDEN.slice(0, 2))!.map((x) => x.titel), ["Onderpand 1", "Onderpand 2"])

console.log(`${count} checks`)
console.log(fails === 0 ? "\nALL PASS" : `\n${fails} FAILED`)
process.exit(fails === 0 ? 0 : 1)
