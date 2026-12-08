// The hypotheekinformatie of the Kadaster read by rule (lib/kadaster-hypotheek.ts).
// The overviews here are made up; their lines have the shape the portal's own
// pdf reader gives for a real overview: one line per label with its value
// behind it, and the block of the order at the top of every page.
//
// Run from the repo root:
//   npx tsx test/dossier/hypotheek.test.ts
import { isHypotheekinformatie, leesHypotheekinformatie, regelsZonderKop } from "../../lib/kadaster-hypotheek"

let fails = 0
const ok = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${extra ? ": " + extra : ""}`); if (!cond) fails++
}
const eq = (label: string, got: unknown, want: unknown) => ok(label, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)

const kop = (blad: string) => `BETREFT\nVoorbeeldstad B 1234\nUW REFERENTIE\nLP-voorbeeld\nGELEVERD OP\n07-12-2026 - 17:43\nPRODUCTIEORDERNUMMER\nS00000000001\nBESLAGEN\nVOLLEDIG GESIGNALEERD T/M\n07-12-2026 - 14:59\nHYPOTHEKEN\nVOLLEDIG GESIGNALEERD T/M\n07-12-2026 - 14:59\nHYPOTHEKEN\nVOLLEDIG BIJGEWERKT T/M\n07-12-2026 - 14:59\nBLAD\n${blad}\n`
const algemeen = `Hypotheekinformatie\nALGEMEEN\nKadastrale aanduiding Voorbeeldstad B 1234\nKadastrale objectidentificatie: 000000123470000\nLocatie Dorpsstraat 3 C\n1234 AB Voorbeeldstad\nLocatiegegevens zijn ontleend aan de Basisregistratie Adressen en Gebouwen\nBAG identificatie 0000010000000001\n`
const slot = `De bewaarder van het Kadaster verklaart dat deze informatie hetzelfde is als de informatie uit de Basisregistratie Kadaster.\nVoor het gebruik van deze gegevens gelden regels die staan in de Databankenwet (artikel 2, lid 1).\nHebt u hier vragen over? Neem contact op met onze klantenservice.\n\n\n\n`
const hyp = (o: { stuk: string; dag: string; bedrag: string; houder: string; extra?: string }) => `HYPOTHEEK\nBetrokken recht Eigendom\nAfkomstig uit stuk ${o.stuk}\nHypotheek\nIngeschreven op ${o.dag} om 13:42\nOndertekend op ${o.dag} om 11:05\n${o.extra ?? ""}Ingeschreven bedrag ${o.bedrag}\nHypotheekhouder ${o.houder}\nAdres Bankplein 10\n1234 ZZ VOORBEELDSTAD\nStatutaire zetel VOORBEELDSTAD\nKvK-nummer 00000001 (Bron: Handelsregister)\nVoor de meest actuele naam, zetel en adres, raadpleeg het Handelsregister\nGekozen woonplaats Partijen kiezen woonplaats ten kantore van de bewaarder van deze akte.\n`

/* ---------- one mortgage on one page ---------- */
const een = kop("1 van 1") + algemeen + hyp({ stuk: "Hyp3 76001/10", dag: "15-10-2019", bedrag: "€ 325.000", houder: "Voorbeeldbank N.V." }) + slot
eq("it is recognised", [isHypotheekinformatie(een), isHypotheekinformatie("AKTE VAN LEVERING ... kadastraal bekend"), isHypotheekinformatie("Hypotheekinformatie\nmaar verder niets")], [true, false, false])
eq("the object, the day of delivery and the mortgage: lender, amount, day and stuk", leesHypotheekinformatie(een), {
  aanduiding: "Voorbeeldstad B 1234", locatie: "Dorpsstraat 3 C", plaats: "1234 AB Voorbeeldstad", geleverdOp: "2026-12-07",
  hypotheken: [{ hypotheekhouder: "Voorbeeldbank N.V.", bedrag: 325000, datum: "2019-10-15", stuk: "Hyp3 76001/10", recht: "Eigendom", ookOp: [] }],
  beslagen: [], zeker: true, waarom: [],
})
eq("the block of the order is not part of the overview", regelsZonderKop(een).regels.slice(0, 3), ["Hypotheekinformatie", "ALGEMEEN", "Kadastrale aanduiding Voorbeeldstad B 1234"])
eq("something else is nothing", [leesHypotheekinformatie("Een brief."), leesHypotheekinformatie("")], [null, null])

/* ---------- two mortgages, the second on the next page ---------- */
const twee = kop("1 van 2") + algemeen + hyp({ stuk: "Hyp3 73001/114", dag: "06-04-2018", bedrag: "€ 164.750", houder: "Eerste Hypotheken B.V.", extra: "" }).replace("Ingeschreven bedrag € 164.750\n", "Ingeschreven bedrag € 164.750\nOverig betrokken object Voorbeeldstad AG 1927 A11\n")
  + "\n\n\n" + kop("2 van 2") + hyp({ stuk: "Hyp3 79001/179", dag: "14-10-2020", bedrag: "€ 100.000,50", houder: "Tweede Holding B.V." }) + slot
let h = leesHypotheekinformatie(twee)!
eq("both are read, in the order of the overview", h.hypotheken.map((x) => [x.hypotheekhouder, x.bedrag, x.datum, x.stuk]), [["Eerste Hypotheken B.V.", 164750, "2018-04-06", "Hyp3 73001/114"], ["Tweede Holding B.V.", 100000.5, "2020-10-14", "Hyp3 79001/179"]])
eq("the other object under the first mortgage is named", [h.hypotheken[0].ookOp, h.hypotheken[1].ookOp, h.zeker], [["Voorbeeldstad AG 1927 A11"], [], true])

/* ---------- a merger: an extra stuk, two names, and the page breaks in the middle of the lender ---------- */
const fusie = kop("1 van 2") + algemeen
  + "HYPOTHEEK\nBetrokken recht Eigendom\nAfkomstig uit stuk Hyp3 61001/116\nHypotheek\nIngeschreven op 31-12-2010 om 09:00\nOndertekend op 30-12-2010 om 14:50\nOverig stuk Hyp3 74001/51\nFusie\nIngeschreven op 03-12-2018 om 12:16\nOndertekend op 03-12-2018 om 00:00\nIngeschreven bedrag € 750.000\nOverige betrokken objecten Voorbeelddorp L 51\nVoorbeelddorp L 443\nHypotheekhouder COÖPERATIEVE VOORBEELDBANK U.A.\nAdres Molenstraat 8\n1234 AZ VOORBEELDDORP\nStatutaire zetel VOORBEELDDORP\nHypotheekhouder Coöperatieve Voorbeeldbank U.A.\nAdres Bankplein 18\n1234 CB VOORBEELDSTAD\n\n\n\n"
  + kop("2 van 2") + "Statutaire zetel VOORBEELDSTAD\nKvK-nummer 00000002 (Bron: Handelsregister)\nVoor de meest actuele naam, zetel en adres, raadpleeg het Handelsregister\nVermeld in stuk Hyp3 79001/176\nNaamswijziging rechtspersoon\nIngeschreven op 29-09-2020 om 11:40\nVermeld in stuk Hyp4 7777/1 Voorbeeldstad\nNaamswijziging rechtspersoon\nGekozen woonplaats M VOORBEELD NOTARIS\n" + slot
h = leesHypotheekinformatie(fusie)!
eq("it is one mortgage, registered on the day of the first stuk and not of the merger", [h.hypotheken.length, h.hypotheken[0].datum, h.hypotheken[0].stuk], [1, "2010-12-31", "Hyp3 61001/116"])
eq("the lender is named once, by its current name", h.hypotheken[0].hypotheekhouder, "Coöperatieve Voorbeeldbank U.A.")
eq("both other objects are named, and what follows them is not taken for one", h.hypotheken[0].ookOp, ["Voorbeelddorp L 51", "Voorbeelddorp L 443"])
ok("the page break in the middle changes nothing", h.zeker && h.hypotheken[0].bedrag === 750000)
h = leesHypotheekinformatie(fusie.replace("Hypotheekhouder Coöperatieve Voorbeeldbank U.A.", "Hypotheekhouder Andere Bank N.V."))!
eq("two different lenders under one mortgage are both named", h.hypotheken[0].hypotheekhouder, "COÖPERATIEVE VOORBEELDBANK U.A. en Andere Bank N.V.")

/* ---------- what the rule has not seen in a real overview ---------- */
const beslag = een.replace(slot, "BESLAG\nAfkomstig uit stuk Hyp3 80001/5\nBeslag\nIngeschreven op 02-02-2024 om 09:00\nBeslaglegger Ontvanger Voorbeeldstad\n" + slot)
h = leesHypotheekinformatie(beslag)!
ok("a beslag: taken as far as it can be recognised, and the result is not called certain", h.beslagen.length === 1 && h.beslagen[0].stuk === "Hyp3 80001/5" && h.beslagen[0].datum === "2024-02-02" && !h.zeker && h.waarom.includes("er staat een beslag in"))
ok("the mortgage next to it is still read", h.hypotheken.length === 1 && h.hypotheken[0].bedrag === 325000)
h = leesHypotheekinformatie(een.replace(slot, "ERFDIENSTBAARHEID\nIets wat het portaal niet kent\n" + slot))!
ok("a part the rule does not know: not certain, and it says which", !h.zeker && h.waarom.some((w) => /ERFDIENSTBAARHEID/.test(w)))
h = leesHypotheekinformatie(kop("1 van 1") + algemeen + slot)!
ok("no mortgage and the overview does not say so in words: not certain", h.hypotheken.length === 0 && !h.zeker)
h = leesHypotheekinformatie(kop("1 van 1") + algemeen + "Er zijn geen hypotheken en beslagen bekend.\n" + slot)!
ok("no mortgage and the overview says so: certain", h.hypotheken.length === 0 && h.zeker)
h = leesHypotheekinformatie(een.replace("Ingeschreven bedrag € 325.000\n", ""))!
ok("a mortgage without an amount: not certain", !h.zeker && h.hypotheken[0].bedrag === 0)
h = leesHypotheekinformatie(een.replace("Hypotheekhouder Voorbeeldbank N.V.\n", ""))!
ok("a mortgage without a lender: not certain", !h.zeker)
h = leesHypotheekinformatie(een.replace("BETREFT\n", "BETREFT\n").replace("BLAD\n1 van 1\n", ""))!
ok("a block of the order without its end is not cut away blindly", h !== null)

console.log(fails ? `\n${fails} FAILED` : "\nall passed")
process.exit(fails ? 1 : 0)
