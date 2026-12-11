// Recognising a document by rules on its text (lib/stuk-herkennen.ts). Plain
// logic, no network. Every document here is made up: the texts hold the words
// such documents usually carry, with invented names and numbers.
//
// Run from the repo root:
//   npx tsx test/dossier/herkennen.test.ts
//
// What is guarded here:
//   1. The three kinds the assessment starts with are recognised: a
//      jaarrekening, an IB return and a valuation report.
//   2. A wrong kind is worse than no kind: a document that names another kind
//      in passing does not become that kind, two kinds that are close give
//      "not recognised", and a letter is nothing.
//   3. A scan or a photo is only recognised by its file name, and says so.
//   4. Spelling of dashes and spaces does not matter.
//   5. Every rule names a kind the portal knows.
import { STUKSOORT } from "../../lib/stuksoorten"
import { DREMPEL, HERKENDE_SOORTEN, MARGE, herkenOpNaam, herkenStuk, normaliseer, scores } from "../../lib/stuk-herkennen"

let fails = 0
const ok = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${extra ? ": " + extra : ""}`); if (!cond) fails++
}
const is = (tekst: string, naam: string, soort: string | null, wijze?: "regel" | "naam") => {
  const uit = herkenStuk(tekst, naam)
  return soort === null ? uit === null : uit?.soort === soort && (!wijze || uit.wijze === wijze)
}
const toon = (tekst: string, naam = "") => JSON.stringify({ uit: herkenStuk(tekst, naam), top: scores(tekst, naam).slice(0, 3).map((s) => `${s.soort}:${s.score}`) })

const JAARREKENING = `Rapport inzake de jaarrekening 2025\nVoorbeeld Vastgoed B.V. te Voorbeeldstad\n\nInhoudsopgave\nSamenstellingsverklaring van de accountant\nBalans per 31 december 2025\nWinst-en-verliesrekening over 2025\nGrondslagen voor waardering en resultaatbepaling\nToelichting op de balans\n\nACTIVA\nVaste activa\nMateriële vaste activa 1.250.000\nVlottende activa\nPASSIVA\nEigen vermogen 400.000\nKortlopende schulden 80.000\nNetto-omzet 310.000\nResultaat na belastingen 55.000`
const IB = `Aangifte inkomstenbelasting 2024\nJ. Jansen\nBurgerservicenummer [BSN]\n\nBelastbaar inkomen uit werk en woning 68.000\nBox 1\nEigen woning\nBox 3 Voordeel uit sparen en beleggen\nVerzamelinkomen 71.500\nHeffingskortingen\nPremie volksverzekeringen\nBelastingdienst`
const TAXATIE = `TAXATIERAPPORT\nKerklaan 5, 1234 CD Voorbeeldstad\nOpdrachtgever: de heer J. Jansen\nTaxateur: A. Adelaar RT, ingeschreven in het NRVT\nWaardepeildatum 1 november 2026\nMarktwaarde € 1.000.000\nMarktwaarde bij gedwongen verkoop € 850.000\nInspectie ter plaatse\nReferentieobjecten\nHet object is verhuurd op basis van een huurovereenkomst. De koopovereenkomst is ingezien. Energielabel C. WOZ-waarde € 910.000.\nOnderhoudstoestand goed. Gevalideerd door het NWWI.`
const VPB = `Aangifte vennootschapsbelasting 2024\nVoorbeeld Vastgoed B.V. RSIN 123456789\nBoekjaar 2024\nFiscale balans\nVaste activa 1.250.000\nVlottende activa 40.000\nEigen vermogen 400.000\nKortlopende schulden 80.000\nBelastbare winst 61.000\nBelastbaar bedrag 61.000\nVerrekenbare verliezen 0\nBelastingdienst`
const KVK = `Uittreksel Handelsregister Kamer van Koophandel\nKvK-nummer 12345678\nRechtspersoon\nRSIN 123456789\nRechtsvorm Besloten Vennootschap\nStatutaire naam Voorbeeld Vastgoed B.V.\nDatum akte van oprichting 01-02-2015\nDatum laatste statutenwijziging 03-04-2020\nGeplaatst kapitaal EUR 100\nDeponering jaarstuk: de jaarrekening over boekjaar 2024 is gedeponeerd op 01-06-2025\nBestuurders\nBevoegdheid Alleen/zelfstandig bevoegd\nDit uittreksel is gewaarmerkt met een digitale handtekening`
const BRIEF = `Geachte heer Jansen,\n\nHierbij ontvangt u de gevraagde stukken. Mocht u nog vragen hebben, dan horen wij dat graag.\n\nMet vriendelijke groet,\nHet kantoor`

/* ---------- the three kinds to start with ---------- */
ok("a jaarrekening is recognised by its text", is(JAARREKENING, "document.pdf", "annual_accounts", "regel"), toon(JAARREKENING))
ok("an IB return is recognised by its text", is(IB, "scan0001.pdf", "tax_document", "regel"), toon(IB))
ok("a valuation report is recognised by its text", is(TAXATIE, "rapport.pdf", "property_appraisal", "regel"), toon(TAXATIE))
ok("what it was recognised by is given as fixed phrases", (herkenStuk(JAARREKENING)?.treffers || []).some((t) => t.startsWith("balans per")) && (herkenStuk(JAARREKENING)?.treffers || []).every((t) => !/voorbeeld vastgoed|jansen/.test(t)), JSON.stringify(herkenStuk(JAARREKENING)?.treffers))
ok("an annual report in English is a jaarrekening too", is("Annual report 2025 Example Holding B.V.\nTable of contents\nConsolidated balance sheet as at 31 December 2025\nConsolidated income statement for the year ended 31 December 2025\nNotes to the consolidated financial statements\nCurrent liabilities", "x.pdf", "annual_accounts", "regel"))
ok("an assessment of income tax is the same kind as a return", is("Belastingdienst\nVoorlopige aanslag inkomstenbelasting 2025\nPremie volksverzekeringen\nVerzamelinkomen\nHeffingskortingen", "x.pdf", "tax_document"))

/* ---------- a wrong kind is worse than no kind ---------- */
ok("a VPB return with a balance sheet in it is not a jaarrekening", is(VPB, "x.pdf", "corporate_tax_return", "regel"), toon(VPB))
ok("a valuation that names the rental and the purchase agreement stays a valuation", is(TAXATIE, "x.pdf", "property_appraisal") && (scores(TAXATIE).find((s) => s.soort === "rental_agreement")?.score ?? 0) <= 3 && (scores(TAXATIE).find((s) => s.soort === "purchase_agreement")?.score ?? 0) <= 3, toon(TAXATIE))
ok("a report that works out an entrepreneur's income for a lender is no jaarrekening", herkenStuk("Betreft: rapport inkomensbepaling\nWij hebben in dit rapport uw inkomen vastgesteld op basis van de door u verstrekte gegevens. In dit rapport worden de normen van de geldverstrekker gehanteerd.\nJaarcijfers Jaarcijfers Jaarcijfers Kengetallen\nBalans per 31 december 2025\nEigen vermogen\nKortlopende schulden\nVaste activa\nVlottende activa\nWinst-en-verliesrekening", "rapport.pdf") === null)
ok("an extract of the KvK that names the jaarrekening that was filed is an extract", is(KVK, "x.pdf", "kvk_extract", "regel") && (scores(KVK).find((s) => s.soort === "annual_accounts")?.score ?? 0) <= 2 && (scores(KVK).find((s) => s.soort === "articles_of_association")?.score ?? 0) < DREMPEL, toon(KVK))
ok("a letter is no kind", is(BRIEF, "brief.pdf", null), toon(BRIEF, "brief.pdf"))
ok("a naming phrase alone is not enough", is("Jaarrekening 2025\nZie bijlage.", "x.pdf", null) && is("Taxatierapport volgt later deze week.", "x.pdf", null))
ok("the statement of a mortgage is not the statement of a salary", is("Jaaropgave 2025 hypothecaire lening\nLeningnummer 123\nRestschuld per 31 december 2025\nBetaalde rente 9.000\nHoofdsom 300.000\nRentepercentage 4,1%", "jaaropgave.pdf", "debt_overview"), toon("Jaaropgave 2025 hypothecaire lening\nLeningnummer 123\nRestschuld per 31 december 2025\nBetaalde rente 9.000\nHoofdsom 300.000\nRentepercentage 4,1%", "jaaropgave.pdf"))
ok("the statement of a salary is", is("Jaaropgaaf 2025\nWerkgever Voorbeeld B.V.\nLoon voor de loonheffingen 54.000\nIngehouden loonheffing 14.000\nArbeidskorting 5.000", "x.pdf", "annual_income_statement"))
{
  // Two kinds that come out close: neither is chosen.
  const beide = "Huurovereenkomst en koopovereenkomst\nVerhuurder en verkoper: A. Huurder en koper: B.\nHuurprijs 1.000 per maand. Koopsom 300.000. Het gehuurde. Ontbindende voorwaarden. Notaris."
  const top = scores(beide)
  ok("two kinds that come out close give 'not recognised'", herkenStuk(beide, "x.pdf") === null && top.length >= 2 && Math.abs(top[0].score - top[1].score) < MARGE, toon(beide))
}
ok("interim figures are not a jaarrekening", is("Tussentijdse cijfers tot en met 30 september 2026\nVoorbeeld Vastgoed B.V.\nBalans per 30 september 2026\nWinst-en-verliesrekening\nEigen vermogen\nOmzet\nResultaat\nLiquide middelen", "x.pdf", "interim_figures"), toon("Tussentijdse cijfers tot en met 30 september 2026\nBalans per 30 september 2026\nWinst-en-verliesrekening\nEigen vermogen\nOmzet\nResultaat\nLiquide middelen"))

/* ---------- what the second try on real dossiers showed (2026-12-10) ---------- */
{
  const TERMSHEET = "Termsheet\nGeldgever: Voorbeeld Financiering\nGeldnemer: Voorbeeld Vastgoed B.V.\nHoofdsom EUR 400.000\nRente 8% per jaar\nLooptijd 24 maanden\nAflossing aan het einde van de looptijd\nZekerheden: recht van hypotheek, eerste in rang\nOnderpand: Kerklaan 5\nAfsluitprovisie 2%\nOnder voorbehoud van akkoord"
  ok("a termsheet is a termsheet, not a loan agreement", is(TERMSHEET, "document.pdf", "termsheet", "regel"), toon(TERMSHEET))
  const NOTA = "Nota van afrekening\nDossiernummer 2026.0001\nDe heer J. Jansen\nAfrekening betreft de hypotheek op Kerklaan 5\nHoofdsom 400.000\nRente\nHonorarium akte\nKadastraal recht\nBTW\nTe ontvangen van geldgever\nTe betalen aan u\nUBO-onderzoek en WWFT 45,00\nNotariskantoor Voorbeeld, derdengeldenrekening"
  ok("the settlement statement of a notary is not a loan agreement and not a UBO statement", is(NOTA, "document.pdf", "settlement_statement", "regel"), toon(NOTA))
  const OPRICHTING = "Afschrift\n\nOPRICHTING BESLOTEN VENNOOTSCHAP\nHeden, negen oktober, verscheen voor mij, mr. A. Adelaar, notaris te Voorbeeldstad: de heer J. Jansen, hierna te noemen: de oprichter. De comparant verklaarde bij deze akte een besloten vennootschap op te richten met de volgende statuten.\nNaam en zetel. Geplaatst kapitaal. Aandelen op naam, nominaal een euro, volgestort. Het bestuur houdt een register van aandeelhouders. Blokkeringsregeling. Algemene vergadering. Vertegenwoordiging. Boekjaar en jaarrekening: balans en winst-en-verliesrekening, eigen vermogen."
  ok("a deed of incorporation is the articles, not a register of shareholders and not a jaarrekening", is(OPRICHTING, "afschrift akte.pdf", "articles_of_association", "regel"), toon(OPRICHTING, "afschrift akte.pdf"))
  const HYPOTHEEK = "HYPOTHEEK\nHeden, zestien april, verschenen voor mij, mr. A. Adelaar, notaris te Voorbeeldstad: 1. de hypotheekgever en schuldenaar; 2. de hypotheekhouder en schuldeiser.\nOvereenkomst van geldlening. Hoofdsom vierhonderdduizend euro. Rente. Aflossing. Recht van hypotheek op het registergoed. Opeisbaarheid."
  ok("a mortgage deed is a loan agreement", is(HYPOTHEEK, "afschrift.pdf", "loan_agreement", "regel"), toon(HYPOTHEEK, "afschrift.pdf"))
  ok("the copy of a deed is not a bank statement by its name", herkenOpNaam("afschrift akte van hypotheek.pdf")?.soort === "loan_agreement" && herkenOpNaam("afschrift.pdf") === null && herkenOpNaam("laatste maandafsch.pdf")?.soort === "bank_statement")
  const LEVERING = "CONCEPT\nLEVERING\nHeden verscheen voor mij, mr. A. Adelaar, notaris te Voorbeeldstad: verkoper en koper. Koopovereenkomst. De koopprijs bedraagt 300.000 euro. Kwijting. Het verkochte, kadastraal bekend gemeente Voorbeeldstad sectie B nummer 1234, wordt geleverd."
  ok("a draft akte van levering is that, not a purchase agreement", is(LEVERING, "concept.pdf", "akte_levering", "regel"), toon(LEVERING))
  const VOORWAARDEN = "Algemene voorwaarden voor professionele opdrachtgevers\nDeze voorwaarden zijn vastgesteld door de vereniging van makelaars. " + "De opdrachtgever en de makelaar. ".repeat(120) + "Bij een koopovereenkomst tussen verkoper en koper over de koopsom, met ontbindende voorwaarden, een bankgarantie en de notaris, lid van de NVM, kosten koper."
  ok("general terms that speak of buyers and sellers are not a purchase agreement", is(VOORWAARDEN, "voorwaarden.pdf", null), toon(VOORWAARDEN))
  const BIJLAGE = "Bijlage: berekening marktwaarde\nTaxateur A. Adelaar\nObjectgegevens\nHuurwaarde per jaar 60.000\nBruto huur volgens huurovereenkomst: de huurder betaalt een huurprijs van 5.000 per maand, servicekosten 200, indexering jaarlijks. Het gehuurde."
  ok("the appendix of a valuation that names the huurovereenkomst is not one", !is(BIJLAGE, "bijlage.pdf", "rental_agreement"), toon(BIJLAGE))
  ok("words of an agreement without its name in the first part are not enough", is("Partijen komen overeen. " + "Lorem ipsum dolor. ".repeat(250) + "Hypotheekakte. De hypotheekgever en de hypotheekhouder, schuldeiser en schuldenaar, hoofdsom, rente, aflossing, recht van hypotheek, opeisbaar.", "x.pdf", null))
  ok("IB and a year in the file name, in either order", ["IB 2023 Jansen.pdf", "ib cijfers 2023.pdf", "Jansen 2023 IB aangifte.pdf"].every((n) => herkenOpNaam(n)?.soort === "tax_document") && herkenOpNaam("bibliotheek 2023.pdf") === null)
}

/* ---------- scans, photos and file names ---------- */
ok("a scan is recognised by its file name alone, and says so", is("", "Taxatierapport Kerklaan 5.pdf", "property_appraisal", "naam") && is("   \n ", "IB 2024 J Jansen.pdf", "tax_document", "naam") && is(null as unknown as string, "Paspoort.jpg", "passport", "naam"))
ok("a file name that fits no kind, or two, gives nothing", herkenOpNaam("scan0001.pdf") === null && herkenOpNaam("akte van oprichting en ubo.pdf") === null && herkenOpNaam("") === null)
ok("a text the rules are not sure of falls back on the file name", is(BRIEF, "Huurovereenkomst Kerklaan.pdf", "rental_agreement", "naam"))
ok("the file name helps a text along, it does not decide against it", is(JAARREKENING, "taxatie.pdf", "annual_accounts", "regel"), toon(JAARREKENING, "taxatie.pdf"))

/* ---------- spelling ---------- */
// The odd characters are built from their numbers, so none of them stands in this file.
const EN_STREEP = String.fromCharCode(0x2013), ZACHT = String.fromCharCode(0xad), VAST_STREEPJE = String.fromCharCode(0x2011)
ok("dashes and spaces are made the same", normaliseer(`Winst${EN_STREEP} en  verlies${ZACHT}rekening\n\nBALANS`) === "winst- en verliesrekening balans")
ok("every way of writing winst-en-verliesrekening counts", ["Winst-en-verliesrekening", "Winst- en verliesrekening", "Winst en verliesrekening", `WINST${VAST_STREEPJE}EN${VAST_STREEPJE}VERLIESREKENING`].every((w) => scores(`Jaarrekening 2025\n${w}`).find((s) => s.soort === "annual_accounts")!.treffers.length === 2))

/* ---------- the rules themselves ---------- */
ok("every rule names a kind the portal knows", HERKENDE_SOORTEN.every((s) => !!STUKSOORT[s]), HERKENDE_SOORTEN.filter((s) => !STUKSOORT[s]).join(","))
ok("no kind has two rules", new Set(HERKENDE_SOORTEN).size === HERKENDE_SOORTEN.length)
ok("the three kinds to start with have a rule", ["annual_accounts", "tax_document", "property_appraisal"].every((s) => HERKENDE_SOORTEN.includes(s)))
ok("a very long text does not slow it down", (() => { const t0 = Date.now(); herkenStuk(JAARREKENING + " lorem ipsum".repeat(200000), "x.pdf"); return Date.now() - t0 < 1500 })())

console.log(fails === 0 ? "\nAll tests passed." : `\n${fails} test(s) failed.`)
process.exit(fails === 0 ? 0 : 1)
