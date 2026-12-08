// "de" or "het" in front of the description of a registergoed (lib/lidwoord.ts).
//
// Run from the repo root:
//   npx tsx test/dossier/lidwoord.test.ts
import { lidwoordVoor, metLidwoord } from "../../lib/lidwoord"

let fails = 0
const ok = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${extra ? ": " + extra : ""}`); if (!cond) fails++
}
const eq = (label: string, got: unknown, want: unknown) => ok(label, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)

const het = ["bedrijfsgebouw", "woonhuis", "winkelpand", "kantoorpand", "perceel", "bouwterrein", "appartementsrecht", "weiland", "hotelpand", "garagebedrijf", "tankstation", "erfpachtrecht", "recht", "bedrijfscomplex", "landhuis", "tuinhuisje", "kantoor", "woon-winkelpand"]
const de = ["woning", "bovenwoning", "bedrijfsruimte", "bedrijfshal", "loods", "boerderij", "parkeerplaats", "garagebox", "bouwgrond", "winkelruimte", "villa", "parkeergarage", "bedrijfswoning", "schuur", "kavel"]
eq("het-words, by the last part of the compound", het.map((w) => lidwoordVoor(`${w} met ondergrond`)), het.map(() => "het"))
eq("de-words", de.map((w) => lidwoordVoor(`${w} met ondergrond`)), de.map(() => "de"))
eq("more than one is always de", ["percelen grond", "parkeerplaatsen, gelegen te", "bedrijfshallen met erf", "appartementsrechten"].map(lidwoordVoor), ["de", "de", "de", "de"])
eq("a description that has its article or a number needs none", ["het woonhuis met tuin", "de elf (11) parkeerplaatsen", "een perceel bedrijfsterrein", "twee percelen grond", "3 garageboxen", "De woning"].map(lidwoordVoor), ["", "", "", "", "", ""])
eq("a first word that is no noun the list knows is not guessed at", ["vrijstaand woonhuis", "voormalig bedrijfspand", "zwembad met kleedruimte", "", "   "].map(lidwoordVoor), [null, null, null, null, null])
eq("the longest ending decides", [lidwoordVoor("winkelpand"), lidwoordVoor("winkel"), lidwoordVoor("hallenhuis"), lidwoordVoor("huiskamer")], ["het", "de", "het", "de"])

const A = "bedrijfsgebouw met ondergrond en erf, plaatselijk bekend 1234 AB Voorbeeldstad, Dorpsstraat 3c, kadastraal bekend gemeente Voorbeeldstad, sectie A nummer 1234, groot twee en vijftig are (52.00 a)"
eq("the article goes in front and nothing else changes", metLidwoord(A), { tekst: `het ${A}`, toegevoegd: "het", onbekend: false })
eq("a capital at the start becomes an ordinary letter after the article", metLidwoord("Woning met tuin, kadastraal bekend").tekst, "de woning met tuin, kadastraal bekend")
eq("a description with an article is left as it is", metLidwoord("het woonhuis met tuin"), { tekst: "het woonhuis met tuin", toegevoegd: "", onbekend: false })
eq("an unknown first word: nothing added, and that is said", metLidwoord("vrijstaand woonhuis met tuin"), { tekst: "vrijstaand woonhuis met tuin", toegevoegd: "", onbekend: true })
eq("nothing gives nothing", metLidwoord(""), { tekst: "", toegevoegd: "", onbekend: false })

console.log(fails ? `\n${fails} FAILED` : "\nall passed")
process.exit(fails ? 1 : 0)
