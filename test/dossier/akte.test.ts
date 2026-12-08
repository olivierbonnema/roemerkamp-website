// The kadastrale omschrijving out of a notarial deed, by rule and without a
// model (lib/akte-omschrijving.ts). The deeds here are made up; their shapes
// are the shapes of the real deeds the rule was built on: one registergoed
// after "het volgende registergoed:", several items with the parcels listed
// under "nummers:", and items numbered I and II.
//
// Run from the repo root:
//   npx tsx test/dossier/akte.test.ts
import { akteOmschrijvingen, hoortBij, isAkteVanLevering, isNotarieleAkte, plaatsOmschrijvingen, plat } from "../../lib/akte-omschrijving"

let fails = 0
const ok = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${extra ? ": " + extra : ""}`); if (!cond) fails++
}
const eq = (label: string, got: unknown, want: unknown) => ok(label, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)

const KOP = `AKTE VAN LEVERING\nHeden, twaalf maart tweeduizend negentien, verschenen voor mij, mr. Anna Adelaar, notaris te Voorbeeldstad:\n1. de heer Piet Pietersen, hierna te noemen: verkoper;\n2. mevrouw Vera Voorbeeld, hierna te noemen: koper.\nDe comparanten verklaarden het volgende:\n`

/* ---------- one registergoed, as the Kadaster's own copy has it ---------- */
const A = "bedrijfsgebouw met ondergrond en erf, plaatselijk bekend 1234 AB Voorbeeldstad, Dorpsstraat 3c, kadastraal bekend gemeente Voorbeeldstad, sectie A nummer 1234, groot twee en vijftig are en zeven en dertig centiare (52.37 a)"
const akteA = `${KOP}C. DE LEVERING EN AANVAARDING\nTer uitvoering van de koopovereenkomst levert verkoper aan koper, die aanvaardt, het\nvolgende registergoed:\nbedrijfsgebouw met ondergrond en erf, plaatselijk bekend 1234 AB Voorbeeldstad, Dorpsstraat 3c,\nkadastraal bekend gemeente Voorbeeldstad, sectie A nummer 1234, groot twee en vijftig\nare en zeven en dertig centiare (52.37 a);\nverder ook te noemen: 'het gekochte'.\nD. BESCHIKKINGSBEVOEGDHEID VERKOPER\nHet verkochte is verkoper in eigendom aangekomen door de inschrijving in Register Hypotheken 4 in deel 11111 nummer 22.`
let o = akteOmschrijvingen(akteA)
eq("one registergoed: the description word for word, from the kind of property to the size between brackets", o, [{ tekst: A, aanduiding: "Voorbeeldstad A 1234", zeker: true }])
ok("the line breaks of the pdf are gone and nothing else changed", !o[0].tekst.includes("\n") && o[0].tekst.split(" ").join("") === A.split(" ").join(""))
ok("the name the deed gives it afterwards is not part of it", !/gekochte|te noemen/.test(o[0].tekst))

/* ---------- several items, the parcels listed under "nummers:" ---------- */
const akteB = `${KOP}aan koper is verkocht op grond waarvan verkoper verklaarde in eigendom over te dragen aan koper het registergoed:\nKADASTRALE GEMEENTE VOORBEELDSTAD:\nhet hotelpand met bovenwoning, verdere aanhorigheden, ondergrond en erf,\ngelegen te 1234 CD Voorbeeldstad, Kerkweg 84, kadastraal bekend\ngemeente Voorbeeldstad, sectie B, nummers:\n2001 ter grootte van zes are en zevenenzeventig centiare (6 a 77 ca);\n2002 ter grootte van zevenennegentig centiare (97 ca);\nde elf (11) parkeerplaatsen, gelegen te Voorbeeldstad, aan de Kerkweg,\nkadastraal bekend gemeente Voorbeeldstad, sectie B, nummers:\n3001 ter grootte van zevenenveertig centiare (47 ca);\n3002 ter grootte van negenentachtig centiare (89 ca);\nhierna tezamen ook te noemen het registergoed.\nBlijkens het kadaster bestaat een besluit.`
o = akteOmschrijvingen(akteB)
eq("two items, each with all its parcels", o.map((x) => [x.aanduiding, x.zeker]), [["Voorbeeldstad B 2001, 2002", true], ["Voorbeeldstad B 3001, 3002", true]])
eq("the first starts after the heading and ends after its last parcel", [o[0].tekst.startsWith("het hotelpand met bovenwoning"), o[0].tekst.endsWith("2002 ter grootte van zevenennegentig centiare (97 ca)")], [true, true])
eq("the second starts at its own beginning and stops before the name", [o[1].tekst.startsWith("de elf (11) parkeerplaatsen"), o[1].tekst.endsWith("(89 ca)")], [true, true])

// The same deed as the portal's own pdf reader gives it: with the dash of the
// notary's list in front of every item and every parcel. Found by running the
// rule on a real deed with that reader; the first version stopped after the
// first parcel and called itself certain.
const metStreepjes = akteB.replace("\nhet hotelpand", "\n- het hotelpand").replace("\nde elf", "\n- de elf").replace(/\n(\d{4} ter grootte)/g, "\n- $1")
ok("the test deed really has the dashes", (metStreepjes.match(/\n- /g) || []).length === 6)
eq("with the dashes of a list it gives the same two items, without the dashes", akteOmschrijvingen(metStreepjes), akteOmschrijvingen(akteB))
ok("and every parcel is in them", akteOmschrijvingen(metStreepjes)[0].tekst.endsWith("nummers: 2001 ter grootte van zes are en zevenenzeventig centiare (6 a 77 ca); 2002 ter grootte van zevenennegentig centiare (97 ca)"))
o = akteOmschrijvingen(akteB.replace("\n2002 ter grootte van zevenennegentig centiare (97 ca);", "\nen het perceel 2002;"))
ok("'nummers' with only one number found is not called certain", o[0].aanduiding === "Voorbeeldstad B 2001" && o[0].zeker === false)

/* ---------- items numbered I and II ---------- */
const akteC = `${KOP}LEVERING, REGISTERGOED, GEBRUIK\nVerkoper heeft aan koper verkocht en levert op grond daarvan aan koper, die van\nverkoper heeft gekocht en bij deze aanvaardt:\nI.\nhet woonhuis met bedrijfsloods, verder aanhoren, ondergrond en erf, staande en\ngelegen aan de Molenpad 7 te 1234 EF Voorbeeldstad, kadastraal bekend\ngemeente Voorbeelddorp sectie C nummer 7001, groot drie are en vijftig centiare;\nII. een perceel bedrijfsterrein met de daarop staande opstallen gelegen aan de\nMolenpad te Voorbeeldstad, kadastraal bekend gemeente Voorbeelddorp sectie\nC nummer 7002, groot vier are en zeventig centiare;\nde sub I en II vermelde registergoederen hierna tezamen ook te noemen het verkochte.`
o = akteOmschrijvingen(akteC)
eq("two items, without the I and II the notary put in front", o.map((x) => [x.tekst.slice(0, 22), x.aanduiding, x.zeker]), [["het woonhuis met bedri", "Voorbeelddorp C 7001", true], ["een perceel bedrijfste", "Voorbeelddorp C 7002", true]])
ok("the word 'verder' inside a description does not end it", o[0].tekst.includes("verder aanhoren, ondergrond en erf") && o[0].tekst.endsWith("groot drie are en vijftig centiare"))

/* ---------- an apartment right names the parcel it was split from ---------- */
const APP = "het appartementsrecht, rechtgevende op het uitsluitend gebruik van de woning op de tweede verdieping, plaatselijk bekend 1234 GH Voorbeeldstad, Stationsplein 5-II, kadastraal bekend gemeente Voorbeeldstad, sectie D, complexaanduiding 4001-A, appartementsindex 6, uitmakende het onverdeeld een/twaalfde aandeel in de gemeenschap, bestaande uit het gebouw met ondergrond, ten tijde van de splitsing kadastraal bekend gemeente Voorbeeldstad, sectie D nummer 3999, groot vier are"
o = akteOmschrijvingen(`${KOP}levert verkoper aan koper, die aanvaardt:\n${APP};\nhierna te noemen: het verkochte.`)
eq("it is one registergoed, with the complex and the index", o, [{ tekst: APP, aanduiding: "Voorbeeldstad D 4001 A 6", zeker: true }])

/* ---------- what a pdf does to the text ---------- */
o = akteOmschrijvingen(`${KOP}levert verkoper aan koper het volgende registergoed:\nhet woonhuis met ondergrond en tuin, plaatselijk bekend: Dorpsstraat 1 te\n1234 AB Voorbeeldstad, kadas-\ntraal bekend gemeente Voorbeeldstad, sectie B\n\n2\n\nnummer 1234, groot drie are en twaalf centiare (3.12 a), hierna te noemen: het verkochte.`)
eq("a colon inside the description, a word split at the end of a line and a page number between two pages", o, [{ tekst: "het woonhuis met ondergrond en tuin, plaatselijk bekend: Dorpsstraat 1 te 1234 AB Voorbeeldstad, kadastraal bekend gemeente Voorbeeldstad, sectie B nummer 1234, groot drie are en twaalf centiare (3.12 a)", aanduiding: "Voorbeeldstad B 1234", zeker: true }])
eq("a parcel number alone on a line inside a sentence is not taken for a page number", plat("sectie B nummers 1234,\n1235\nen 1236, groot"), "sectie B nummers 1234, 1235 en 1236, groot")
eq("'publiek- of privaatrechtelijk' keeps its hyphen", plat("op publiek-\nof privaatrechtelijke gronden"), "op publiek- of privaatrechtelijke gronden")
o = akteOmschrijvingen(`${KOP}levert het volgende registergoed:\nhet woonhuis, plaatselijk bekend Dorpsstraat 1 te Voorbeeldstad, kadastraal bekend gemeente Voorbeeldstad, sectie B nummer 1234, groot drie are. De koopprijs bedraagt een bedrag.`)
ok("a full stop ends it too", o.length === 1 && o[0].tekst.endsWith("groot drie are") && o[0].zeker)
o = akteOmschrijvingen(`${KOP}${akteA.slice(akteA.indexOf("C. DE"))}\nTot zekerheid wordt hypotheek verleend op:\n${A};\nhierna te noemen: het onderpand.`)
eq("the same registergoed described twice is one", o.length, 1)

/* ---------- when the rule is not sure ---------- */
o = akteOmschrijvingen(`${KOP}Verkoper levert aan koper het woonhuis met ondergrond, plaatselijk bekend Dorpsstraat 1 te Voorbeeldstad, kadastraal bekend gemeente Voorbeeldstad, sectie B nummer 1234, groot drie are; hierna het verkochte.`)
ok("no colon or semicolon before it: the start is a guess and it says so", o.length === 1 && o[0].zeker === false)
o = akteOmschrijvingen(`${KOP}levert het volgende registergoed:\nhet woonhuis, kadastraal bekend gemeente Voorbeeldstad zonder verdere gegevens;\nhierna te noemen het verkochte.`)
ok("without a sectie and a number it is not certain", o.length === 1 && o[0].zeker === false)
eq("a text without a registergoed gives nothing", [akteOmschrijvingen("Een brief over iets anders."), akteOmschrijvingen("")], [[], []])

/* ---------- which documents the rule is used on ---------- */
eq("a deed of transfer", [isNotarieleAkte(akteA), isAkteVanLevering(akteA), isAkteVanLevering(akteB), isAkteVanLevering(akteC)], [true, true, true, true])
const hypotheek = `AKTE VAN HYPOTHEEK\nHeden verschenen voor mij, mr. Anna Adelaar, notaris te Voorbeeldstad: de comparanten. De hypotheekgever verleent hierbij het recht van hypotheek op:\n${A};\nhierna te noemen: het onderpand.`
eq("a mortgage deed is notarial and no transfer", [isNotarieleAkte(hypotheek), isAkteVanLevering(hypotheek), akteOmschrijvingen(hypotheek).length], [true, false, 1])
const koop = `KOOPOVEREENKOMST\nVerkoper en koper komen overeen: het woonhuis, plaatselijk bekend: Dorpsstraat 1 te Voorbeeldstad, kadastraal bekend gemeente Voorbeeldstad, sectie B, nummer 1234, groot 3 are. De levering vindt plaats bij notaris Adelaar.`
eq("a purchase agreement and a valuation are not", [isNotarieleAkte(koop), isAkteVanLevering(koop), isNotarieleAkte("TAXATIERAPPORT Het object is kadastraal bekend gemeente Voorbeeldstad, sectie B, nummer 1234.")], [false, false, false])

/* ---------- which onderpand a description belongs to ---------- */
eq("the street with the same house number", [hoortBij(A, "Dorpsstraat 3c, 1234 AB Voorbeeldstad"), hoortBij(A, "Dorpsstraat 3C"), hoortBij(A, "dorpsstraat 3 c te Voorbeeldstad")], [true, true, true])
eq("another number, another letter or no letter is another address", [hoortBij(A, "Dorpsstraat 3, Voorbeeldstad"), hoortBij(A, "Dorpsstraat 3b"), hoortBij(A, "Dorpsstraat 33"), hoortBij(A, "Kerkweg 3c")], [false, false, false, false])
const een = "het woonhuis, plaatselijk bekend Dorpsstraat 1 te Voorbeeldstad, kadastraal bekend gemeente Voorbeeldstad, sectie B nummer 1"
eq("number 1 is not 12, 1a or 1-3", [hoortBij(een, "Dorpsstraat 1"), hoortBij(een.replace("Dorpsstraat 1 te", "Dorpsstraat 12 te"), "Dorpsstraat 1"), hoortBij(een.replace("Dorpsstraat 1 te", "Dorpsstraat 1a te"), "Dorpsstraat 1"), hoortBij(een.replace("Dorpsstraat 1 te", "Dorpsstraat 1-3 te"), "Dorpsstraat 1")], [true, false, false, false])
eq("an address without a number, or nothing, matches nothing", [hoortBij(A, "Dorpsstraat"), hoortBij(A, ""), hoortBij(A, "3c")], [false, false, false])
eq("a street name of several words, and one with a dot", [hoortBij("gelegen aan de Oude Molenweg 12 te Voorbeeldstad, kadastraal", "Oude Molenweg 12, 1234 AB Voorbeeldstad"), hoortBij("plaatselijk bekend St. Annastraat 4, kadastraal", "St. Annastraat 4")], [true, true])

/* ---------- placing ---------- */
const bron = (naam: string, tekst: string, levering = true) => ({ naam, levering, items: akteOmschrijvingen(tekst) })
let p = plaatsOmschrijvingen(["Dorpsstraat 3c, 1234 AB Voorbeeldstad"], [bron("akte A.pdf", akteA)])
eq("one onderpand, one deed", p, { perObject: [{ tekst: A, delen: [A], uit: "akte A.pdf", zeker: true, aantal: 1 }], nietGeplaatst: [] })
p = plaatsOmschrijvingen(["Molenpad 7, 1234 EF Voorbeeldstad"], [bron("akte C.pdf", akteC)])
ok("one onderpand and a deed with two registergoederen: both go into the omschrijving, and that is counted", p.perObject[0]?.aantal === 2 && p.perObject[0].tekst.includes("het woonhuis met bedrijfsloods") && p.perObject[0].tekst.includes("; een perceel bedrijfsterrein") && p.nietGeplaatst.length === 0)
p = plaatsOmschrijvingen(["Kerkweg 84, Voorbeeldstad", "Dorpsstraat 3c, Voorbeeldstad"], [bron("akte A.pdf", akteA), bron("akte B.pdf", akteB)])
eq("two onderpanden: each gets what carries its address", p.perObject.map((x) => [x?.uit, x?.aantal]), [["akte B.pdf", 1], ["akte A.pdf", 1]])
eq("what a used deed also describes is handed back, not dropped and not guessed at", p.nietGeplaatst.map((x) => [x.uit, x.tekst.slice(0, 27)]), [["akte B.pdf", "de elf (11) parkeerplaatsen"]])
p = plaatsOmschrijvingen(["Dorpsstraat 3c, Voorbeeldstad"], [bron("hypotheekakte.pdf", hypotheek, false), bron("akte A.pdf", akteA)])
eq("a deed of transfer goes before another deed", p.perObject[0]?.uit, "akte A.pdf")
p = plaatsOmschrijvingen(["Dorpsstr. 3-c, Voorbeeldstad"], [bron("akte A.pdf", akteA)])
eq("one onderpand, one deed, the address written another way: used, and marked as a guess", [p.perObject[0]?.uit, p.perObject[0]?.zeker], ["akte A.pdf", false])
p = plaatsOmschrijvingen(["Kerkweg 1, Voorbeeldstad", "Molenpad 99, Voorbeeldstad"], [bron("akte A.pdf", akteA)])
eq("several onderpanden and no address matches: nothing is placed", [p.perObject, p.nietGeplaatst], [[null, null], []])
eq("no deeds, no onderpanden", [plaatsOmschrijvingen(["Dorpsstraat 1"], []).perObject, plaatsOmschrijvingen([], [bron("akte A.pdf", akteA)]).perObject], [[null], []])

console.log(fails ? `\n${fails} FAILED` : "\nall passed")
process.exit(fails ? 1 : 0)
