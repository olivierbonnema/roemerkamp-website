// What stands open at the Kadaster for an onderpand (lib/kadaster-overzicht.ts):
// the counting behind the overview and the line "Nog op te vragen" of the
// Kadaster window with several onderpanden. Nothing here orders anything.
//
// Run from the repo root:
//   npx tsx --tsconfig test/concepten/harness/tsconfig.json test/kadaster/overzicht.test.ts
//
// Everything in here is made up.
import type { KadasterPerceel } from "../../lib/kadaster"
import type { KikGekocht, KikProduct } from "../../lib/kik-producten"
import { bestelbaar, NODIG, nogOpTeVragen, opsomming, standTekst, standVan } from "../../lib/kadaster-overzicht"

let fails = 0
let count = 0
const ok = (name: string, cond: boolean, extra = "") => { count++; if (!cond) { fails++; console.log("  FAIL", name, extra) } }

const perceel = (sectie: string, nr: number | null, index: number | null = null): KadasterPerceel => ({
  identificatie: `TST04-${sectie}-${nr}${index ? `-A-${index}` : ""}`, aanduiding: `Teststad ${sectie} ${nr}${index ? ` A ${index}` : ""}`, aanduidingCode: `TST04 ${sectie} ${nr}`,
  gemeente: "Teststad", gemeentecode: "TST04", sectie, perceelnummer: nr, appartementsindex: index, grootte: index ? null : 300, soort: index ? "appartementsrecht" : "perceel",
})
const gekocht = (product: KikProduct, aanduiding: string, o: Partial<KikGekocht> = {}): KikGekocht => ({
  id: `${product}-${aanduiding}`, product, aanduiding, omgeving: "productie", gekochtOp: Date.parse("2026-12-05T10:00:00Z"), doorNaam: "Bea Beheer", ordernummer: "1", bewaard: true, bestandsnaam: "x.pdf", aantal: 1, meldingen: [], ...o,
})

const een = [perceel("F", 6417)]
const twee = [perceel("G", 100), perceel("G", 101)]

// What is needed.
ok("needed are the eigendomsinformatie and the hypotheekinformatie, not the kaart", NODIG.join(",") === "eigendomsinformatie,hypotheekinformatie")

// The parcels the portal can order for.
ok("a parcel is named as the Kadaster names it", bestelbaar(een).join("|") === "Teststad F 6417")
ok("an apartment right carries its index", bestelbaar([perceel("P", 1708, 58)]).join("|") === "Teststad P 1708 A 58")
ok("a parcel without a number cannot be ordered for", bestelbaar([perceel("F", null)]).length === 0)
ok("the same parcel twice counts once", bestelbaar([perceel("F", 6417), perceel("F", 6417)]).length === 1)

// One product for one onderpand.
ok("nothing ordered: none of one", JSON.stringify(standVan(een, [], "eigendomsinformatie")) === JSON.stringify({ van: 1, opgevraagd: 0, laatst: 0 }))
ok("ordered: one of one, with the day", JSON.stringify(standVan(een, [gekocht("eigendomsinformatie", "Teststad F 6417")], "eigendomsinformatie")) === JSON.stringify({ van: 1, opgevraagd: 1, laatst: Date.parse("2026-12-05T10:00:00Z") }))
ok("another product does not count", standVan(een, [gekocht("hypotheekinformatie", "Teststad F 6417")], "eigendomsinformatie").opgevraagd === 0)
ok("another parcel does not count", standVan(een, [gekocht("eigendomsinformatie", "Teststad F 6418")], "eigendomsinformatie").opgevraagd === 0)
ok("an order in the test environment of the Kadaster does not count", standVan(een, [gekocht("eigendomsinformatie", "Teststad F 6417", { omgeving: "eto" })], "eigendomsinformatie").opgevraagd === 0)
ok("two parcels, one ordered: one of two", standVan(twee, [gekocht("hypotheekinformatie", "Teststad G 100")], "hypotheekinformatie").opgevraagd === 1 && standVan(twee, [], "hypotheekinformatie").van === 2)
ok("the day is that of the last order", standVan(twee, [gekocht("hypotheekinformatie", "Teststad G 100"), gekocht("hypotheekinformatie", "Teststad G 101", { gekochtOp: Date.parse("2026-12-07T10:00:00Z") })], "hypotheekinformatie").laatst === Date.parse("2026-12-07T10:00:00Z"))

// What is still to order.
ok("nothing ordered: both documents stand open", nogOpTeVragen(een, []).join(",") === "eigendomsinformatie,hypotheekinformatie")
ok("the eigendomsinformatie is there: only the hypotheekinformatie stands open", nogOpTeVragen(een, [gekocht("eigendomsinformatie", "Teststad F 6417")]).join(",") === "hypotheekinformatie")
ok("both there: nothing stands open", nogOpTeVragen(een, [gekocht("eigendomsinformatie", "Teststad F 6417"), gekocht("hypotheekinformatie", "Teststad F 6417")]).length === 0)
ok("a missing kaart never stands open", !nogOpTeVragen(een, []).includes("kadastralekaart"))
ok("one of two parcels misses a document: it stands open", nogOpTeVragen(twee, [gekocht("eigendomsinformatie", "Teststad G 100"), gekocht("eigendomsinformatie", "Teststad G 101"), gekocht("hypotheekinformatie", "Teststad G 100")]).join(",") === "hypotheekinformatie")
ok("an onderpand without a parcel to order for has nothing open", nogOpTeVragen([], []).length === 0 && nogOpTeVragen([perceel("F", null)], []).length === 0)

// The words of the overview.
ok("nothing: Nog op te vragen, and it is open", JSON.stringify(standTekst({ van: 1, opgevraagd: 0, laatst: 0 })) === JSON.stringify({ tekst: "Nog op te vragen", open: true }))
ok("all: the day, and it is not open", JSON.stringify(standTekst({ van: 1, opgevraagd: 1, laatst: Date.parse("2026-12-05T10:00:00Z") })) === JSON.stringify({ tekst: "Opgevraagd op 5 december 2026", open: false }))
ok("all without a day: Opgevraagd", standTekst({ van: 2, opgevraagd: 2, laatst: 0 }).tekst === "Opgevraagd")
ok("part: how many of how many, and it is open", JSON.stringify(standTekst({ van: 2, opgevraagd: 1, laatst: 5 })) === JSON.stringify({ tekst: "1 van 2 percelen opgevraagd", open: true }))
ok("no parcel to order for: said so, and not open", JSON.stringify(standTekst({ van: 0, opgevraagd: 0, laatst: 0 })) === JSON.stringify({ tekst: "Niet op te vragen in het portaal", open: false }))

// A list in a sentence.
ok("one, two and three parts", opsomming(["a"]) === "a" && opsomming(["a", "b"]) === "a en b" && opsomming(["a", "b", "c"]) === "a, b en c" && opsomming([]) === "")

console.log(`${count} checks`)
console.log(fails === 0 ? "\nALL PASS" : `\n${fails} FAILED`)
process.exit(fails === 0 ? 0 : 1)
