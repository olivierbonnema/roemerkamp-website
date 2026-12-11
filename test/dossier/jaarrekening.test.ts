// A jaarrekening read by rule (lib/jaarrekening-lezen.ts).
//
// Every jaarrekening here is made up: the companies do not exist and the
// figures were chosen so the sums come out. What is real is the SHAPE of the
// lines: each text below follows one of the layouts that were seen on 43 real
// jaarrekeningen (2026-12-10), as the portal's own pdf reader gives them.
//
// Run from the repo root:
//   npx tsx test/dossier/jaarrekening.test.ts
import { alsGetal, jaarrekeningVelden, leesJaarrekening, type Jaarrekening } from "../../lib/jaarrekening-lezen"

let fails = 0
const ok = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${extra ? ": " + extra : ""}`); if (!cond) fails++
}
const eq = (label: string, got: unknown, want: unknown) => ok(label, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)
const lees = (t: string): Jaarrekening => {
  const j = leesJaarrekening(t)
  if (!j) throw new Error("not read")
  return j
}
const alles = (j: Jaarrekening) => j.controles.every((c) => c.klopt)

/* ---------- amounts ---------- */
eq("amounts the Dutch way, with a minus, with brackets, with cents", ["1.234", "1.234.567", "-1.234", "(1.234)", "1.234-", "1.234,50", "€12.000", "950", "0"].map((t) => alsGetal(t)?.waarde), [1234, 1234567, -1234, -1234, -1234, 1234.5, 12000, 950, 0])
eq("thousands with a comma, the English way", ["1,234", "12,345,678", "(1,234)"].map((t) => alsGetal(t)?.waarde), [1234, 12345678, -1234])
eq("a dash is nothing in that column", [alsGetal("-")?.leeg, alsGetal("-")?.waarde], [true, 0])
eq("what is no amount", ["12,5%", "31-12-2025", "b.v.", "1.23", "abc"].map((t) => alsGetal(t)), [null, null, null, null, null])

/* ---------- A. a small one: no line "eigen vermogen", one column in the profit and loss account ---------- */
const KLEIN = `Voorbeeld Vastgoed B.V.
Jaarrekening 2025
Balans per 31 december 2025
31 december 2025 31 december 2024
Activa
Materiële vaste activa € 450.000 € 460.000
Vorderingen € 12.500 € 9.000
Liquide middelen € 37.500 € 31.000
Totaal activa € 500.000 € 500.000
Passiva
Aandelenkapitaal € 18.000 € 18.000
Overige reserves € 102.000 € 82.000
Resultaat boekjaar € 30.000 € 20.000
Langlopende schulden € 300.000 € 330.000
Kortlopende schulden € 50.000 € 50.000
Totaal passiva € 500.000 € 500.000
Winst-en-verliesrekening over 2025
Netto-omzet € 96.000
Overige bedrijfskosten € -41.000
Bedrijfsresultaat € 55.000
Rentelasten en soortgelijke kosten € -18.000
Resultaat vóór belastingen € 37.000
Vennootschapsbelasting € -7.000
Resultaat na belastingen € 30.000
Voorbeeld Vastgoed B.V. is ingeschreven bij de Kamer van Koophandel onder nummer 00000011.
`
{
  const j = lees(KLEIN)
  eq("A: year, name and number", [j.boekjaar, j.vorigBoekjaar, j.bedrijfsnaam, j.kvk], ["2025", "2024", "Voorbeeld Vastgoed B.V.", "00000011"])
  eq("A: the balance sheet", [j.nu.balanstotaal, j.vorig.balanstotaal, j.nu.langlopend, j.nu.kortlopend, j.nu.liquide, j.vorig.liquide], [500000, 500000, 300000, 50000, 37500, 31000])
  eq("A: equity is worked out when it is no line of its own, and that is said", [j.nu.eigenVermogen, j.vorig.eigenVermogen, j.zeker, j.waarom.length, /berekend/.test(j.waarom[0] || "")], [150000, 120000, false, 1, true])
  eq("A: the profit and loss account", [j.nu.omzet, j.nu.bedrijfsresultaat, j.nu.rentelasten, j.nu.resultaatVoorBelasting, j.nu.resultaatNaBelasting, j.vorig.omzet], [96000, 55000, 18000, 37000, 30000, null])
  ok("A: the sums come out", alles(j) && j.controles.length === 2, JSON.stringify(j.controles))
}

/* ---------- B. the classic report: contents, a letter, note numbers, totals without a name ---------- */
const KLASSIEK = `Jaarrapport 2025
Bakkerij Voorbeeld B.V.
Teststad
Inhoudsopgave
Accountantsverslag
Samenstellingsverklaring 2
Fiscale positie 3
Jaarrekening
Balans per 31 december 2025 4
Winst-en-verliesrekening over 2025 6
Toelichting op de jaarrekening 7
Aan de directie van Bakkerij Voorbeeld B.V.
SAMENSTELLINGSVERKLARING VAN DE ACCOUNTANT
De jaarrekening van Bakkerij Voorbeeld B.V. te Teststad is door ons samengesteld op basis van de van u gekregen informatie.
De vennootschap is geregistreerd bij de Kamer van Koophandel onder nummer 00000012.
Proef & Partners Accountants
Proef & Partners Accountants | KvK 00000099 | BTW NL000000000B01 | IBAN [IBAN-MASKED]
Fiscale positie
Resultaat voor belastingen 60.000
Belastbaar bedrag 2025 60.000
Balans per 31 december 2025
(na resultaatbestemming)
Activa Toelichting 31-12-2025 31-12-2024
Vaste activa
Materiële vaste activa 1 210.000 190.000
Financiële vaste activa 2 15.000 15.000
225.000 205.000
Vlottende activa
Voorraden 3 20.000 18.000
Vorderingen 4 35.000 40.000
Liquide middelen 5 45.000 12.000
100.000 70.000
Totaal activa 325.000 275.000
Bakkerij Voorbeeld B.V. te Teststad Pagina 4 van 20
Balans per 31 december 2025
Passiva Toelichting 31-12-2025 31-12-2024
Eigen vermogen 6
Geplaatst kapitaal 18.000 18.000
Overige reserves 132.000 87.000
150.000 105.000
Voorzieningen 7 10.000 8.000
Langlopende schulden 8
Schulden aan kredietinstellingen 90.000 100.000
Kortlopende schulden 9
Schulden aan leveranciers en
handelskredieten 30.000 25.000
Belastingen en premies sociale verzekeringen 25.000 22.000
Overlopende passiva 20.000 15.000
75.000 62.000
Totaal passiva 325.000 275.000
Bakkerij Voorbeeld B.V. te Teststad Pagina 5 van 20
Winst-en-verliesrekening over 2025
Toelichting 2025 2024
Netto omzet 10 640.000 590.000
Inkoopwaarde omzet 11 250.000 240.000
Bruto marge 390.000 350.000
Personeelskosten 12 200.000 190.000
Afschrijvingen 13 30.000 28.000
Overige bedrijfskosten 14 95.000 92.000
Som der kosten 325.000 310.000
Bedrijfsresultaat 65.000 40.000
Rentelasten en soortgelijke kosten 15 -5.000 -6.000
Resultaat uit gewone bedrijfsuitoefening 60.000 34.000
voor belasting
Vennootschapsbelasting 16 15.000 8.000
Netto resultaat 45.000 26.000
Bakkerij Voorbeeld B.V. te Teststad Pagina 6 van 20
Grondslagen voor waardering en resultaatbepaling
De jaarrekening is opgesteld volgens de bepalingen van Titel 9 Boek 2 BW.
Toelichting op de balans
Liquide middelen
Rekening-courant bank 45.000 12.000
Eigen vermogen
Stand per 1 januari 105.000 79.000
Resultaat boekjaar 45.000 26.000
Stand per 31 december 150.000 105.000
`
{
  const j = lees(KLASSIEK)
  eq("B: year, name, number, accountant and statement", [j.boekjaar, j.vorigBoekjaar, j.bedrijfsnaam, j.kvk, j.accountant, j.verklaring], ["2025", "2024", "Bakkerij Voorbeeld B.V.", "00000012", "Proef & Partners Accountants", "Samenstellingsverklaring"])
  eq("B: the balance sheet, this year", [j.nu.balanstotaal, j.nu.eigenVermogen, j.nu.voorzieningen, j.nu.langlopend, j.nu.kortlopend, j.nu.liquide], [325000, 150000, 10000, 90000, 75000, 45000])
  eq("B: the balance sheet, last year", [j.vorig.balanstotaal, j.vorig.eigenVermogen, j.vorig.voorzieningen, j.vorig.langlopend, j.vorig.kortlopend, j.vorig.liquide], [275000, 105000, 8000, 100000, 62000, 12000])
  eq("B: the profit and loss account, this year", [j.nu.omzet, j.nu.brutomarge, j.nu.bedrijfsresultaat, j.nu.rentelasten, j.nu.resultaatVoorBelasting, j.nu.resultaatNaBelasting], [640000, 390000, 65000, 5000, 60000, 45000])
  eq("B: the profit and loss account, last year", [j.vorig.omzet, j.vorig.brutomarge, j.vorig.bedrijfsresultaat, j.vorig.rentelasten, j.vorig.resultaatVoorBelasting, j.vorig.resultaatNaBelasting], [590000, 350000, 40000, 6000, 34000, 26000])
  eq("B: sure, all three sums come out, the note numbers were seen", [j.zeker, j.waarom, j.controles.length, alles(j), j.spoor.nootKolom, j.alleenBalans], [true, [], 3, true, true, false])
  const v = jaarrekeningVelden(j)
  eq("B: as fields; vreemd vermogen is the balance total less equity", [v.company_name, v.fiscal_year, v.revenue, v.net_profit, v.total_equity, v.total_liabilities, v.balance_total, v.net_profit_previous, v.statement_type, v.consolidated], ["Bakkerij Voorbeeld B.V.", "2025", 640000, 45000, 150000, 175000, 325000, 26000, "Samenstellingsverklaring", null])
}

/* ---------- C. notes in brackets, "ti" and "tt" lost by the pdf, a first year ---------- */
const X = String.fromCharCode(0x1d)
const BESCHADIGD = `Rapport inzake de jaarrekening 2025
Voorbeeld Zorg B.V.
1 Opdracht 2
2 Samenstellingsverklaring van de accountant 3
3 Balans per 31 december 2025 5
4 Winst-en-verliesrekening over 2025 6
5 Toelich${X}ng op de balans per 31 december 2025 8
7 Mededeling omtrent het ontbreken van een controleverklaring 12
2 Samenstellingsverklaring van de accountant
De jaarrekening van Voorbeeld Zorg B.V. is door ons samengesteld.
3 Balans per 31 december 2025
(na resultaatbestemming)
31 december 2025
€
31 december 2024
€
Ac${X}va
Vaste ac${X}va
Immateriële vaste ac${X}va (1)
Goodwill 40.000 -
Materiële vaste ac${X}va (2)
Inventaris 60.000 -
Vlo/ende ac${X}va
Vorderingen (3)
Handelsdebiteuren 25.000 -
Overige vorderingen 5.000 120
30.000 120
Liquide middelen (4) 20.000 -
150.000 120
- 5 - Samenstellingsverklaring afgegeven
31 december 2025
€
31 december 2024
€
Passiva
Eigen vermogen (5)
Geplaatst kapitaal 120 120
Overige reserves 29.880 -
30.000 120
Langlopende schulden (6)
Hypothecaire leningen 80.000 -
Kortlopende schulden (7)
Schulden aan leveranciers en
handelskredieten 15.000 -
Belas${X}ngen en premies sociale
verzekeringen 10.000 -
Overlopende passiva 15.000 -
40.000 -
150.000 120
- 6 - Samenstellingsverklaring afgegeven
4 Winst-en-verliesrekening over 2025
2025
€
Ne/o-omzet (8) 310.000
Personeelskosten (9) 180.000
Afschrijvingen (10) 12.000
Overige bedrijfskosten (11) 75.000
267.000
Bedrijfsresultaat 43.000
Rentelasten en soortgelijke kosten (12) (5.600)
Resultaat voor belas${X}ngen 37.400
Belas0ngen (7.520)
Resultaat na belasBngen 29.880
- 7 - Samenstellingsverklaring afgegeven
5 Grondslagen voor waardering en resultaatbepaling
`
{
  const j = lees(BESCHADIGD)
  eq("C: the balance sheet", [j.nu.balanstotaal, j.vorig.balanstotaal, j.nu.eigenVermogen, j.vorig.eigenVermogen, j.nu.langlopend, j.nu.kortlopend, j.vorig.kortlopend, j.nu.liquide], [150000, 120, 30000, 120, 80000, 40000, 0, 20000])
  eq("C: the names are found with their letters lost, whatever sign came in their place", [j.nu.omzet, j.nu.bedrijfsresultaat, j.nu.rentelasten, j.nu.resultaatVoorBelasting, j.nu.resultaatNaBelasting], [310000, 43000, 5600, 37400, 29880])
  eq("C: a note in brackets is no negative amount; one year in the profit and loss account", [j.zeker, alles(j), j.controles.length, j.spoor.nootKolom, j.vorig.omzet, j.boekjaar], [true, true, 3, true, null, "2025"])
  eq("C: 'ontbreken van een controleverklaring' is no audit", j.verklaring, "Samenstellingsverklaring")
}

/* ---------- D. the form of the KvK: amounts on lines of their own ---------- */
const lijn = "----------------"
const tot = (naam: string, a: string, b: string) => `${naam}\n${lijn}\n€ ${a}\n${lijn}\n€ ${b}`
const SBR_BALANS = `Naam van de rechtspersoon Voorbeeld Holding B.V.
Zetel van de rechtspersoon Teststad
Datum deponering 14 maart 2026
Inhoud
Balans 3
Toelichting op de jaarrekening 4
Informatie over de rechtspersoon
Naam van de rechtspersoon Voorbeeld Holding B.V.
Registratienummer bij de Kamer van Koophandel 00000034
Classificatie van de rechtspersoon op basis van de wettelijke groottecriteria Klein
Einddatum van de periode waarop de jaarrekening betrekking heeft 31 december 2025
Jaarrekening
Balans
${lijn}
31 december 2025 31 december 2024
Balans voor of na resultaatbestemming Na resultaatbestemming
Activa
Vaste activa
Financiële vaste activa € 400.000 € 380.000
${tot("Totaal van vaste activa", "400.000", "380.000")}
Vlottende activa
Vorderingen € 30.000 € 25.000
Liquide middelen € 70.000 € 45.000
${tot("Totaal van vlottende activa", "100.000", "70.000")}
${tot("Totaal van activa", "500.000", "450.000")}
Passiva
Eigen vermogen
Gestort en opgevraagd aandelenkapitaal € 18.000 € 18.000
Overige reserves € 402.000 € 362.000
${tot("Totaal van eigen vermogen", "420.000", "380.000")}
Voorzieningen € 20.000 € 20.000
Langlopende schulden € 40.000 € 35.000
Kortlopende schulden € 20.000 € 15.000
${tot("Totaal van passiva", "500.000", "450.000")}
`
const SBR_SLOT = `Toelichting op de jaarrekening
Algemene toelichting
De activiteiten bestaan voornamelijk uit het beheren van vennootschappen.
`
{
  const j = lees(SBR_BALANS + SBR_SLOT)
  eq("D: the filed version: name and number from their fields", [j.bedrijfsnaam, j.kvk, j.boekjaar, j.vorigBoekjaar], ["Voorbeeld Holding B.V.", "00000034", "2025", "2024"])
  eq("D: totals whose amounts stand on the lines under the name", [j.nu.balanstotaal, j.vorig.balanstotaal, j.nu.eigenVermogen, j.vorig.eigenVermogen, j.nu.voorzieningen, j.nu.langlopend, j.nu.kortlopend, j.nu.liquide], [500000, 450000, 420000, 380000, 20000, 40000, 20000, 70000])
  eq("D: only a balance sheet is said, and is no doubt about the reading", [j.alleenBalans, j.zeker, j.opmerkingen.length, alles(j), j.nu.omzet, j.nu.resultaatNaBelasting], [true, true, 1, true, null, null])
}
const SBR_WV = `Winst-en-verliesrekening
${lijn}
2025 2024
Bruto-bedrijfsresultaat € 300.000 € 280.000
Lonen en salarissen € -150.000 € -140.000
Afschrijvingen op immateriële en materiële vaste activa € -20.000 € -20.000
Overige bedrijfskosten € -60.000 € -55.000
${tot("Totaal van som der kosten", "-230.000", "-215.000")}
${tot("Totaal van bedrijfsresultaat", "70.000", "65.000")}
Financiële baten en lasten € -10.000 € -9.000
${tot("Totaal van resultaat voor belastingen", "60.000", "56.000")}
Belastingen over de winst of het verlies € -12.000 € -11.000
Aandeel in resultaat van ondernemingen waarin wordt deelgenomen € 2.000 € 1.000
${tot("Totaal van resultaat na belastingen", "50.000", "46.000")}
Kasstroomoverzicht
Bedrijfsresultaat € 70.000 € 65.000
`
{
  const j = lees(SBR_BALANS + SBR_WV + SBR_SLOT)
  eq("D: the same form with a profit and loss account", [j.nu.brutomarge, j.nu.bedrijfsresultaat, j.nu.resultaatVoorBelasting, j.nu.resultaatNaBelasting, j.vorig.resultaatNaBelasting, j.nu.omzet], [300000, 70000, 60000, 50000, 46000, null])
  eq("D: tax and the result of participations between before and after tax", [j.zeker, alles(j), j.controles.length, j.alleenBalans], [true, true, 3, false])
}

/* ---------- E. a holding: notes as [1], the years under the figures, a name over two lines ---------- */
const HOLDING = `Voorbeeld Beheer B.V. te Teststad Pagina 5 van 14
2.1 Balans per 31 december 2025
(na resultaatbestemming)
Activa € € € €
Vaste activa
Financiële vaste activa
Deelnemingen in groepsmaatschappijen [1] 250.000 220.000
Overige effecten [2] 50.000 50.000
300.000 270.000
Vlottende activa
Vorderingen
Vorderingen op groepsmaatschappijen [3] 40.000 35.000
Overige vorderingen [4] 5.000 900
45.000 35.900
Liquide middelen [5] 15.000 4.100
Totaal activazijde 360.000 310.000
31 december 2025 31 december 2024
Voorbeeld Beheer B.V. te Teststad Pagina 6 van 14
2.1 Balans per 31 december 2025
(na resultaatbestemming)
Passiva € € € €
Eigen vermogen
Geplaatst aandelenkapitaal [6] 18.000 18.000
Overige reserves [7] 322.000 277.000
340.000 295.000
Kortlopende schulden
Overige schulden [8] 950 5.000
Overlopende passiva [9] 19.050 10.000
20.000 15.000
Totaal passivazijde 360.000 310.000
31 december 2025 31 december 2024
Voorbeeld Beheer B.V. te Teststad Pagina 7 van 14
2.2 Winst-en-verliesrekening over 2025
Overige bedrijfskosten 4.000 3.500
Som der kosten 4.000 3.500
Bedrijfsresultaat (4.000) (3.500)
Opbrengst van vorderingen die tot de
vaste activa behoren en van effecten [10] 6.000 1.900
Rentebaten en soortgelijke opbrengsten [11] 3.000 2.600
Som der financiële baten en lasten 9.000 4.500
Resultaat voor belastingen 5.000 1.000
Belastingen [12] (1.000) (200)
Aandeel in het resultaat van
deelnemingen [13] 41.000 (10.800)
Resultaat na belastingen 45.000 (10.000)
2025 2024
Voorbeeld Beheer B.V. te Teststad Pagina 8 van 14
2.3 Toelichting op de jaarrekening
`
{
  const j = lees(HOLDING)
  eq("E: the name from the top of the pages, the years from under the figures", [j.bedrijfsnaam, j.boekjaar, j.vorigBoekjaar], ["Voorbeeld Beheer B.V.", "2025", "2024"])
  eq("E: the balance sheet", [j.nu.balanstotaal, j.vorig.balanstotaal, j.nu.eigenVermogen, j.vorig.eigenVermogen, j.nu.kortlopend, j.vorig.kortlopend, j.nu.langlopend, j.nu.liquide], [360000, 310000, 340000, 295000, 20000, 15000, null, 15000])
  eq("E: no omzet in a holding; a loss last year", [j.nu.omzet, j.nu.bedrijfsresultaat, j.nu.resultaatVoorBelasting, j.nu.resultaatNaBelasting, j.vorig.resultaatNaBelasting], [null, -4000, 5000, 45000, -10000])
  eq("E: sure", [j.zeker, alles(j), j.controles.length], [true, true, 3])
}

/* ---------- F. the accountant's table in front of the real account ---------- */
const BALANS_F = `Balans per 31 december 2025
Activa
Vlottende activa
Voorraden 90.000 80.000
Vorderingen
Handelsdebiteuren [1] 60.000 50.000
Overige vorderingen en overlopende activa [2] 10.000 12.000
70.000 62.000
Liquide middelen [3] 40.000 -2.000
200.000 140.000
31 december 2025 31 december 2024
Passiva
Eigen vermogen [4]
Geplaatst kapitaal 18.000 18.000
Overige reserves 42.000 -3.000
60.000 15.000
Langlopende schulden
Overige schulden [5] 80.000 90.000
Kortlopende schulden
Leveranciers en handelskredieten [6] 45.000 30.000
Overige nog te betalen posten [7] 15.000 5.000
60.000 35.000
200.000 140.000
31 december 2025 31 december 2024
`
const WV_F = `Winst en verliesrekening over 2025
2025 2024
Netto-omzet
Netto-omzet [8] 800.000 700.000
Kostprijs van de omzet [9] 500.000 450.000
Bruto marge 300.000 250.000
Personeelskosten 150.000 170.000
Overige bedrijfskosten [10] 90.000 90.000
Som der kosten 240.000 260.000
Bedrijfsresultaat 60.000 -10.000
Rentelasten en soortgelijke kosten [11] 4.000 5.000
Financiële baten en lasten -4.000 -5.000
Resultaat uit gewone bedrijfsuitoefening 56.000 -15.000
Vennootschapsbelasting [12] 11.000 0
Resultaat 45.000 -15.000
Toelichting op de jaarrekening
`
const TABEL_F = `Winst-en-verliesrekening in vergelijking
2025 % 2024 % Verschil
Netto-omzet 800.000 100,0 700.000 100,0 100.000
Bruto-marge 300.000 37,5 250.000 35,7 50.000
Bedrijfsresultaat 60.000 7,5 -10.000 -1,4 70.000
Resultaat 56.000 7,0 -15.000 -2,1 71.000
Belastingen 11.000 1,4 0 0,0 11.000
Resultaat na belastingen 45.000 5,6 -15.000 -2,1 60.000
`
const KOP_F = `Voorbeeld Handel B.V.
Rapportages
1 Opdracht 2
2 Resultaten 3
Balans per 31 december 5
Winst en verliesrekening 6
Toelichting 7
`
{
  const j = lees(KOP_F + TABEL_F + BALANS_F + WV_F)
  eq("F: the real account is read, not the table of the accountant's report", [j.nu.omzet, j.vorig.omzet, j.nu.brutomarge, j.nu.bedrijfsresultaat, j.vorig.bedrijfsresultaat, j.nu.rentelasten, j.nu.resultaatVoorBelasting, j.nu.resultaatNaBelasting, j.vorig.resultaatNaBelasting], [800000, 700000, 300000, 60000, -10000, 4000, 56000, 45000, -15000])
  eq("F: totals without a name, a group with one line, a negative bank balance", [j.nu.balanstotaal, j.vorig.balanstotaal, j.nu.eigenVermogen, j.vorig.eigenVermogen, j.nu.langlopend, j.nu.kortlopend, j.vorig.liquide], [200000, 140000, 60000, 15000, 80000, 60000, -2000])
  eq("F: sure", [j.zeker, alles(j), j.controles.length], [true, true, 3])
  const alleen = lees(KOP_F + TABEL_F + BALANS_F)
  eq("F: with nothing but the wide table it is used, and the doubt is said", [alleen.nu.omzet, alleen.zeker, alleen.waarom.some((w) => /meer dan twee kolommen/.test(w))], [800000, false, true])
}

/* ---------- G. an annual report in English, consolidated ---------- */
const ENGELS = `Example Holding B.V.
Annual report 2025
Consolidated balance sheet as at 31 December 2025
(before appropriation of result)
Assets 31 December 2025 31 December 2024
Fixed assets
Tangible fixed assets 1 1,200,000 1,100,000
Financial fixed assets 2 300,000 300,000
Current assets
Receivables 3 400,000 350,000
Cash and cash equivalents 4 100,000 250,000
2,000,000 2,000,000
Equity and liabilities 31 December 2025 31 December 2024
Group equity 5 700,000 600,000
Provisions 6 100,000 100,000
Non-current liabilities 7 800,000 900,000
Current liabilities 8 400,000 400,000
2,000,000 2,000,000
Consolidated income statement for the year ended 31 December 2025
2025 2024
Net turnover 9 3,000,000 2,800,000
Cost of sales 10 1,900,000 1,800,000
Gross margin 1,100,000 1,000,000
Total operating expenses 900,000 850,000
Operating result 200,000 150,000
Interest expenses and similar charges 11 (60,000) (65,000)
Result before taxation 140,000 85,000
Corporate income tax 12 (40,000) (25,000)
Result after taxation 100,000 60,000
Notes to the consolidated financial statements
Company balance sheet as at 31 December 2025
Assets 31 December 2025 31 December 2024
Financial fixed assets 700,000 600,000
`
{
  const j = lees(ENGELS)
  eq("G: English names and thousands with a comma", [j.nu.balanstotaal, j.nu.eigenVermogen, j.nu.voorzieningen, j.nu.langlopend, j.nu.kortlopend, j.nu.liquide, j.nu.omzet, j.nu.brutomarge, j.nu.bedrijfsresultaat, j.nu.rentelasten, j.nu.resultaatVoorBelasting, j.nu.resultaatNaBelasting, j.vorig.resultaatNaBelasting], [2000000, 700000, 100000, 800000, 400000, 100000, 3000000, 1100000, 200000, 60000, 140000, 100000, 60000])
  eq("G: consolidated, sure, the year", [j.geconsolideerd, j.zeker, alles(j), j.boekjaar, jaarrekeningVelden(j).consolidated], [true, true, true, "2025", true])
}

/* ---------- H. last year in the first column ---------- */
{
  const om = KLASSIEK.replace(/31-12-2025 31-12-2024/g, "31-12-2024 31-12-2025").replace("Toelichting 2025 2024", "Toelichting 2024 2025")
  const j = lees(om)
  eq("H: the columns are told apart by their years, not by their place", [j.boekjaar, j.vorigBoekjaar, j.spoor.omgekeerd, j.nu.balanstotaal, j.vorig.balanstotaal, j.nu.omzet, j.vorig.omzet], ["2025", "2024", true, 275000, 325000, 590000, 640000])
}

/* ---------- I. what does not add up is said ---------- */
{
  const j1 = lees(KLASSIEK.replace("Totaal passiva 325.000 275.000", "Totaal passiva 335.000 275.000"))
  eq("I: activa and passiva differ", [j1.zeker, j1.waarom.some((w) => /niet gelijk aan het totaal van de passiva/.test(w))], [false, true])
  const j2 = lees(KLASSIEK.replace("Voorzieningen 7 10.000 8.000", "Egalisatiepost 7 10.000 8.000"))
  eq("I: a part of the passiva the rules do not know: the sum fails and that is said", [j2.zeker, j2.nu.voorzieningen, j2.waarom.some((w) => /tellen niet op/.test(w))], [false, null, true])
  const j3 = lees(KLASSIEK.replace("Netto resultaat 45.000 26.000", "Netto resultaat 54.000 26.000"))
  eq("I: before tax, tax and after tax do not fit", [j3.zeker, j3.waarom.some((w) => /geven samen niet/.test(w)), j3.controles.filter((c) => !c.klopt).length], [false, true, 1])
  const j4 = lees(KLASSIEK.slice(0, KLASSIEK.indexOf("Winst-en-verliesrekening over 2025\nToelichting 2025")))
  eq("I: no profit and loss account, and not the filed version", [j4.zeker, j4.alleenBalans, j4.waarom.some((w) => /winst-en-verliesrekening is niet gevonden/.test(w))], [false, false, true])
}

/* ---------- J. amounts in thousands ---------- */
{
  const j = lees(`Jaarrekening 2025 Voorbeeld Groep B.V.
Balans per 31 december 2025
(bedragen x € 1.000)
Activa 2025 2024
Vaste activa 1.250 1.100
Vlottende activa 750 900
Totaal activa 2.000 2.000
Passiva 2025 2024
Eigen vermogen 800 700
Langlopende schulden 900 1.000
Kortlopende schulden 300 300
Totaal passiva 2.000 2.000
Winst-en-verliesrekening over 2025
(bedragen x € 1.000)
Netto-omzet 5.000 4.500
Bedrijfsresultaat 180 150
Resultaat voor belastingen 130 100
Belastingen 30 24
Resultaat na belastingen 100 76
Toelichting op de jaarrekening
`)
  eq("J: thousands become euros, and that is said", [j.nu.balanstotaal, j.nu.eigenVermogen, j.nu.omzet, j.nu.resultaatNaBelasting, j.vorig.resultaatNaBelasting, j.spoor.duizenden, j.zeker, j.opmerkingen.some((o) => /duizenden/.test(o))], [2000000, 800000, 5000000, 100000, 76000, true, true, true])
}

/* ---------- K. a firm without a legal form: ondernemingsvermogen, the result as the bottom line ---------- */
{
  const j = lees(`Jaarstukken 2025
Voorbeeld Schilderwerken
Balans per 31 december 2025
Activa 31-12-2025 31-12-2024
Materiële vaste activa 30.000 34.000
Vorderingen 12.000 9.000
Liquide middelen 8.000 7.000
Totaal activa 50.000 50.000
Passiva 31-12-2025 31-12-2024
Ondernemingsvermogen 35.000 30.000
Kortlopende schulden 15.000 20.000
Totaal passiva 50.000 50.000
Winst-en-verliesrekening over 2025
2025 2024
Netto-omzet 140.000 120.000
Kosten van schulden, andere rentelasten en
soortgelijke kosten -1.200 -1.500
Som der kosten 78.800 70.000
Resultaat 60.000 48.500
Toelichting op de balans
`)
  eq("K: equity under its other name, the result, interest over two lines, no company name", [j.nu.eigenVermogen, j.nu.resultaatNaBelasting, j.vorig.resultaatNaBelasting, j.nu.rentelasten, j.nu.resultaatVoorBelasting, j.bedrijfsnaam, j.zeker], [35000, 60000, 48500, 1200, null, "", true])
}

/* ---------- L. a package that prints percentages: its overview in front, "Activa" and "Passiva" as the totals ---------- */
const PROCENT = `Winst-en-verliesrekening overzicht
Verslag jaar Vorig jaar Verschil
2025 Omzet 2024 Omzet Verschil
Omzet 200.000 100,0% 180.000 100,0% 20.000 11,1%
Totaal kosten 150.000 75,0% 140.000 77,8% 10.000 7,1%
Bedrijfsresultaat 50.000 25,0% 40.000 22,2% 10.000 25,0%
Resultaat voor belasting 48.000 24,0% 39.000 21,7% 9.000 23,1%
Vennootschapsbelasting 9.000 4,5% 7.000 3,9% 2.000 28,6%
Resultaat na belasting 39.000 19,5% 32.000 17,8% 7.000 21,9%
Pagina 3 van 12 Proef Beheer BV
Financiële positie
Verslag jaar Vorig jaar
31-12-2025 Balans 31-12-2024 Balans
Eigen vermogen 139.000 46,3% 100.000 40,0%
Passiva 300.000 100,0% 250.000 100,0%
Fiscale positie
Resultaat voor belastingen 48.000
Vennootschapsbelasting 9.000
Balans
Na resultaatbestemming
Balans activa
31-12-2025 31-12-2024
Vaste activa
Materiële vaste activa 220.000 200.000
Vlottende activa
Vorderingen 30.000 20.000
Liquide middelen 50.000 30.000
80.000 50.000
Activa 300.000 250.000
Balans passiva
31-12-2025 31-12-2024
Eigen vermogen
Aandelenkapitaal 100 100
Overige reserves 138.900 99.900
139.000 100.000
Voorzieningen 11.000 10.000
Kortlopende schulden 150.000 140.000
Passiva 300.000 250.000
Pagina 5 van 12 Proef Beheer BV
Winst-en-verliesrekening
Winst-en-verliesrekening
2025 2024
Omzet 200.000 180.000
Personeelskosten 90.000 85.000
Algemene kosten 60.000 55.000
Totaal kosten 150.000 140.000
Bedrijfsresultaat 50.000 40.000
Financiële baten en lasten -2.000 -1.000
Resultaat voor belasting 48.000 39.000
Vennootschapsbelasting 9.000 7.000
Resultaat na belasting 39.000 32.000
Pagina 6 van 12 Proef Beheer BV
Toelichting op de jaarrekening
`
{
  const j = lees(PROCENT)
  eq("L: the overview with percentages and the fiscal position are passed over", [j.nu.omzet, j.vorig.omzet, j.nu.bedrijfsresultaat, j.nu.resultaatVoorBelasting, j.nu.resultaatNaBelasting, j.vorig.resultaatNaBelasting], [200000, 180000, 50000, 48000, 39000, 32000])
  eq("L: 'Activa' and 'Passiva' with amounts are the totals; 'Balans passiva' starts the passiva", [j.nu.balanstotaal, j.vorig.balanstotaal, j.nu.eigenVermogen, j.vorig.eigenVermogen, j.nu.voorzieningen, j.nu.kortlopend, j.nu.liquide], [300000, 250000, 139000, 100000, 11000, 150000, 50000])
  eq("L: sure", [j.zeker, alles(j), j.controles.length, j.waarom], [true, true, 3, []])
}

/* ---------- M. smaller things seen on the examples ---------- */
{
  // "Actief" and "Passief" as the headings.
  const j = lees(BESCHADIGD.replace(`Ac${X}va\nVaste`, "ACTIEF\nVaste").replace("Passiva\nEigen vermogen (5)", "PASSIEF\nEigen vermogen (5)"))
  eq("M: 'Actief' and 'Passief'", [j.nu.balanstotaal, j.nu.eigenVermogen, j.zeker], [150000, 30000, true])
  // No heading for the passiva at all: they start at the equity.
  const zonder = lees(BESCHADIGD.replace("Passiva\nEigen vermogen (5)", "Eigen vermogen (5)"))
  eq("M: no heading 'Passiva'", [zonder.nu.balanstotaal, zonder.nu.eigenVermogen, zonder.nu.kortlopend, zonder.zeker], [150000, 30000, 40000, true])
}
{
  // The last group has no total of its own: the line of amounts under it is the total of the balance sheet.
  const j = lees(ENGELS
    .replace("Group equity 5 700,000 600,000", "Group equity\nShare of legal entity in group equity 5 720,000 610,000\nNon-controlling interest 5 (20,000) (10,000)\n700,000 600,000")
    .replace("Current liabilities 8 400,000 400,000", "Current liabilities\nTrade and other payables 8 300,000 310,000\nTaxes and social security premiums 8 100,000 90,000")
    .replace("Shareholders", "Shareholders")
    .replace("Equity and liabilities 31", `Shareholders${String.fromCharCode(0x2019)} equity and liabilities 31`)
    .replace("Result after taxation 100,000 60,000", "Result after tax 100,000 60,000\nResult non-controlling interest 20,000 10,000\nNet result after tax 120,000 70,000"))
  eq("M: the total of the balance sheet is not taken for the total of the last group", [j.nu.kortlopend, j.vorig.kortlopend, j.nu.eigenVermogen, j.nu.balanstotaal], [400000, 400000, 700000, 2000000])
  eq("M: the share of others in a group, in the equity and in the result", [j.zeker, alles(j), j.nu.resultaatNaBelasting, j.vorig.resultaatNaBelasting], [true, true, 120000, 70000])
}
{
  // The micro form of the KvK: equity and "schulden", nothing else.
  const micro = `Naam van de rechtspersoon Proef Micro B.V.
Datum deponering 1 juli 2026
Balans
${lijn}
31 december 2025 31 december 2024
Activa
Vaste activa
Overige vaste activa € 900 € 900
${tot("Totaal van vaste activa", "900", "900")}
Vlottende activa
Overige vlottende activa € 59.100 € 39.100
${tot("Totaal van vlottende activa", "59.100", "39.100")}
${tot("Totaal van activa", "60.000", "40.000")}
Passiva
Eigen vermogen € 45.000 € 30.000
Schulden
Schulden met een looptijd van ten hoogste één jaar € 15.000 € 10.000
${tot("Totaal van schulden", "15.000", "10.000")}
${tot("Totaal van passiva", "60.000", "40.000")}
Toelichting op de jaarrekening
`
  const j = lees(micro)
  eq("M: the micro form", [j.nu.balanstotaal, j.nu.eigenVermogen, j.nu.kortlopend, j.vorig.kortlopend, j.zeker, j.alleenBalans], [60000, 45000, 15000, 10000, true, true])
}
{
  // A firm of partners: the result is "saldo winstberekening", costs as negative totals.
  const j = lees(`2.1 Balans per 31-12-2025 na resultaatbestemming
Activa 31-12-2025 31-12-2024
Materiële vaste activa 20.000 10.000
Liquide middelen 30.000 20.000
Totaal activa 50.000 30.000
Passiva 31-12-2025 31-12-2024
Firmavermogen 4
Kapitaal eerste vennoot 20.000 12.000
Kapitaal tweede vennoot 20.000 12.000
40.000 24.000
Kortlopende schulden
Overige kortlopende schulden 10.000 6.000
Totaal passiva 50.000 30.000
2.2 Winst-en-verliesrekening 2025
2025 2024
€ € € €
Opbrengsten
Netto-omzet 150.000 120.000
150.000 120.000
Personeelskosten
Lonen en salarissen 40.000 35.000
-40.000 -35.000
Financiële baten en lasten
Kosten van schulden, andere rentelasten en
soortgelijke kosten -1.000 -900
-1.000 -900
Saldo winstberekening 109.000 84.100
Pagina 6
2.3 Grondslagen van de jaarrekening
`)
  eq("M: a firm of partners", [j.nu.eigenVermogen, j.vorig.eigenVermogen, j.nu.kortlopend, j.nu.omzet, j.nu.rentelasten, j.nu.resultaatNaBelasting, j.vorig.resultaatNaBelasting, j.zeker], [40000, 24000, 10000, 150000, 1000, 109000, 84100, true])
}
{
  // Names that run over two lines, with the note and the amounts on lines of their own under them.
  // "passiva" and "activa" as the second half of such a name are no heading and no total.
  const j = lees(`2.1 Balans per 31 december 2025
Activa
31 december 2025 31 december 2024
€ € € €
Vaste activa
Materiële vaste activa 3
Vervoermiddelen 21.000 26.000
21.000 26.000
Vlottende activa
Vorderingen
Overige vorderingen en overlopende
activa
4
2.000 1.500
2.000 1.500
Liquide middelen
Kas 400 300
Bank 6.600 2.200
7.000 2.500
Totaal activazijde 30.000 30.000
5
Passiva
31 december 2025 31 december 2024
€ € € €
Firmavermogen 6
Kapitaal eerste vennoot 5.000 -2.000
Kapitaal tweede vennoot -8.000 -9.000
-3.000 -11.000
Langlopende schulden
Schulden aan banken 20.000 25.000
Kortlopende schulden
Schulden ter zake van belastingen en
premies sociale verzekeringen
7
4.000 6.000
Overige schulden en overlopende
passiva
8
9.000 10.000
13.000 16.000
Totaal passivazijde 30.000 30.000
6
2.2 Winst-en-verliesrekening over 2025
2025 2024
Netto-omzet 9 90.000 80.000
Afschrijvingen op immateriële en
materiële vaste activa 5.000 5.000
Totaal van som der kosten 60.000 55.000
Totaal van bedrijfsresultaat 30.000 25.000
Rentelasten en soortgelijke kosten 10 -1.000 -1.200
Totaal van resultaat 29.000 23.800
2.3 Toelichting op de jaarrekening
`)
  eq("M: names over two lines with their amounts under them", [j.nu.balanstotaal, j.nu.eigenVermogen, j.vorig.eigenVermogen, j.nu.langlopend, j.nu.kortlopend, j.vorig.kortlopend, j.nu.liquide, j.nu.omzet, j.nu.rentelasten, j.nu.resultaatNaBelasting], [30000, -3000, -11000, 20000, 13000, 16000, 7000, 90000, 1000, 29000])
  eq("M: and the sums come out", [j.zeker, alles(j), j.waarom], [true, true, []])
}
eq("percentages are no amounts and do not stop the reading of a line", lees(PROCENT.replace("Omzet 200.000 180.000", "Omzet 200.000 100,0% 180.000 100,0%")).nu.omzet, 200000)

/* ---------- names ---------- */
{
  const naam = (t: string) => lees(`${t}\n${KLEIN.split("\n").slice(2).join("\n").replace(/Voorbeeld Vastgoed B\.V\./g, "De vennootschap")}`).bedrijfsnaam
  eq("the words that lead up to the name go", naam("Aan de directie van Proef Techniek B.V.\nJaarrekening 2025 Proef Techniek B.V.\nProef Techniek B.V., Teststad"), "Proef Techniek B.V.")
  eq("a name that starts with Van or De keeps it", naam("Aan de aandeelhouders van Van Proef Holding B.V.\nRapport inzake jaarrekening 2025 Van Proef Holding B.V."), "Van Proef Holding B.V.")
  eq("the accountant's own B.V. is not the company", naam("Test Accountants B.V.\nTest Accountants B.V.\nTest Accountants B.V.\nProef Bouw B.V.\nJaarrekening van Proef Bouw B.V."), "Proef Bouw B.V.")
  eq("one mention is too little to go on", naam("Proef Bouw B.V."), "")
  eq("'b.v.' in a sentence is no legal form", naam("Kosten, zoals b.v. de huur\nandere kosten zoals b.v. energie"), "")
}
{
  const kvk = (t: string) => lees(KLEIN.replace(/Voorbeeld Vastgoed B\.V\. is ingeschreven.*\n/, t + "\n")).kvk
  eq("the number of the letterhead is not taken", kvk("Test Accountants | KvK 00000099 | BTW NL000000000B01"), "")
  eq("one bare mention is taken", kvk("KvK-nummer 00000055"), "00000055")
  eq("two different bare numbers: none", kvk("KvK-nummer 00000055\nHandelsregister 00000066"), "")
  eq("a sentence about the company wins from a bare number", kvk("KvK 00000077\nDe vennootschap is ingeschreven in het handelsregister onder nummer 00000088."), "00000088")
}

/* ---------- what is no jaarrekening ---------- */
eq("only a table of contents, a letter, nothing", [leesJaarrekening("Inhoud\nBalans per 31 december 2025 4\nWinst-en-verliesrekening over 2025 6\nToelichting 7"), leesJaarrekening("Geachte heer Voorbeeld,\nHierbij ontvangt u de balans.\nMet vriendelijke groet"), leesJaarrekening("")], [null, null, null])
eq("an extract of the KvK that names a jaarrekening", leesJaarrekening("Uittreksel Handelsregister Kamer van Koophandel\nKvK-nummer 00000012\nJaarrekening over 2024 gedeponeerd op 01-07-2025\nBalans\nGeplaatst kapitaal EUR 18.000"), null)

console.log(fails === 0 ? "\nAll passed." : `\n${fails} FAILED.`)
process.exit(fails === 0 ? 0 : 1)
