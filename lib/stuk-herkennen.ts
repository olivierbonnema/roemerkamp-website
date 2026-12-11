// Which kind of document is this? Decided by fixed rules on the text of the
// document and on its file name, without the model.
//
// Olivier, 2026-12-09: "Een document identificator. Als er documenten worden
// geupload waarbij de text daarin detecable is neem ik aan dat wij met een set
// regels kunnen detecteren welke documenten in welke catogorie behoren zonder
// een AI API." This is that first layer. The plan of all layers is on the wiki
// page Tech/Beoordeling Aanvraag.
//
// HOW IT DECIDES
//   Every kind has a few phrases that NAME the document ("jaarrekening",
//   "aangifte inkomstenbelasting", "taxatierapport") and a few that BELONG to
//   it ("balans per", "verzamelinkomen", "waardepeildatum").
//     a naming phrase in the first part of the text   5 points, when at
//                                                     least one phrase that
//                                                     belongs to the kind is
//                                                     there too; else 2
//     a naming phrase only further on                 2 points
//     each phrase that belongs to it                  1 point, at most 6
//     the file name says the same kind                2 points
//     the first part names ANOTHER kind               minus 4 points
//     the text opens as a notary's deed ("verscheen
//     voor mij") and the kind is never a deed         minus 4 points
//   The kind with the most points wins, when it has at least 6 points (8 when
//   no naming phrase stands in the first part) and at least 2 more than the
//   next kind. Otherwise the answer is "not recognised". An agreement, a deed
//   or another document in running text is never chosen without its naming
//   phrase in the first part.
//   A wrong kind is worse than no kind: a colleague can set the kind by hand
//   (the window "Gegevens uit de stukken"), and what the rules miss shows up
//   in the measurement (Beheer > Instellingen).
//
//   Think of the post room: an envelope goes into a pigeonhole only when what
//   is printed on it is clear. Anything else goes on the pile for a colleague.
//
// WHAT IT CANNOT DO
//   A scan or a photo has no text. For those only the file name is left, and
//   that answer is marked as such ("naam"): a weak sign, shown as a weak sign.
//
// THE RULES ARE VERSION 1 (2026-12-09)
//   Written from what these kinds of Dutch documents usually say. Tried once
//   on 104 real example pdfs (on Olivier's own computer; only counts came
//   back, see the wiki page): of the documents whose file name says what they
//   are, none got a wrong kind by its text, every jaarrekening and every
//   interim report was recognised, and a quarter of the pdfs was a scan. What
//   that try changed here: a naming phrase alone no longer counts in full (an
//   extract of the KvK names the jaarrekening that was filed), annual reports
//   and KvK extracts in English, the mortgage overview of a bank's website.
//   Five dossiers are not all dossiers: the measurement in Beheer is there to
//   find out how the rules do on the rest.
//
// VERSION 2 (2026-12-10), after a second try on 404 pdfs of twelve more
//   dossiers. That try did show wrong kinds, about one in ten of what the
//   rules recognised: a termsheet and a notary's settlement statement taken
//   for a loan agreement, a deed of incorporation for a register of
//   shareholders, a deed for a jaarrekening. What changed: those two documents
//   got a kind and a rule of their own; a kind that is never a notary's deed
//   loses points when the text opens as one; without a naming phrase in the
//   first part a kind needs 8 points, and an agreement or deed is not chosen
//   at all without it (general terms of a broker scored as a purchase
//   agreement, a power of attorney as a deed of division); the deed of
//   incorporation and the akte van levering got better phrases.
//
// 2026-12-11, while the rule reader for the jaarrekening was tried on the same
//   pdfs: a report that works out the income of an entrepreneur for a mortgage
//   lender shows "jaarcijfers" and was taken for a jaarrekening. It now is no
//   kind (three phrases under `niet`). On the 414 pdfs with text that changed
//   the answer for that one document and for no other.
//
// Plain logic, no network, no database: testable (test/dossier/herkennen.test.ts).

export interface Herkenning {
  /** The key of the kind (lib/stuksoorten.ts). */
  soort: string
  /** "regel": by the text. "naam": by the file name alone. */
  wijze: "regel" | "naam"
  score: number
  /** The phrases it was recognised by, for the screen. Fixed words of the rules, never a name or an amount. */
  treffers: string[]
}

interface Regel {
  soort: string
  /** Phrases that name the document. */
  titel: RegExp[]
  /** Phrases that belong to this kind. Each counts once. */
  kenmerken: RegExp[]
  /** Phrases that, in the first part of the text, say it is another kind. */
  niet?: RegExp[]
  /** What the file name of such a document tends to hold. */
  naam?: RegExp
  /** This kind is, or can be, a deed of a notary. Every other kind loses points when the text opens as a deed. */
  akte?: boolean
  /**
   * Only chosen when a naming phrase stands in the first part. For agreements,
   * deeds and other documents in running text: their words (koper, verkoper,
   * notaris, rente) stand in many other documents too, so the words alone say
   * too little. Not for forms and figures (a jaarrekening, a tax return, an
   * extract), whose own words are telling enough.
   */
  titelNodig?: boolean
}

/** How much of the text counts as "the first part": about the cover and the first page. */
export const KOP_TEKENS = 3000
/** No more of the text than this is looked at. */
const MAX_TEKENS = 80_000
export const DREMPEL = 6
/** Without a naming phrase in the first part a kind has to earn more. */
export const DREMPEL_ZONDER_TITEL = 8
export const MARGE = 2
const TITEL_VOORAAN = 5
const TITEL_ELDERS = 2
const MAX_KENMERKEN = 6
const NAAM_PUNTEN = 2
const NIET_PUNTEN = 4

// How a deed of a notary opens: "Heden ... verscheen voor mij, mr. ..., notaris te ...".
const AKTE_AANHEF = /\bversche(en|nen) voor mij\b/

// "winst-en-verliesrekening", "winst- en verliesrekening", "winst en verliesrekening".
const WV = "winst[- ]{1,2}en[- ]verlies"

// All patterns run on the text as `normaliseer` makes it: lower case, every
// run of white space one space, every kind of dash a plain "-".
const REGELS: Regel[] = [
  {
    soort: "annual_accounts",
    titel: [/\bjaarrekening\b/, /\bjaarstukken\b/, /\bjaarrapport\b/, /\bjaarverslag\b/, /\b(financieel|fiscaal) (jaar)?(rapport|verslag)\b/, /\bpublicatiestukken\b/, /\bjaarcijfers\b/, /\bannual (report|accounts)\b/, /\bfinancial (report|statements)\b/],
    kenmerken: [/\bbalans (per |op )?\d{1,2} [a-z]+ \d{4}\b/, new RegExp(`\\b${WV}rekening\\b`), /\b(samenstellings|controle|beoordelings)verklaring\b/, /\bgrondslagen voor (de )?(waardering|resultaatbepaling)\b/, /\bvaste activa\b/, /\bvlottende activa\b/, /\beigen vermogen\b/, /\bkortlopende schulden\b/, /\btoelichting op de (balans|jaarrekening)\b/, /\bresultaat (na|voor) belastingen\b/,
      // The same in an annual report written in English.
      /\bbalance sheet\b/, /\b(income statement|profit and loss account)\b/, /\bnotes to the (consolidated |company )?financial statements\b/, /\bcurrent liabilities\b/],
    // The last three: a report that works out the income of an entrepreneur for a mortgage
    // lender. It shows "jaarcijfers" of three years and is no jaarrekening (seen 2026-12-10).
    niet: [/\baangifte (vennootschaps|inkomsten|omzet)belasting\b/, /\b(kolommen|saldi)balans\b/, /\btussentijdse cijfers\b/, /\btaxatie[- ]?rapport\b/, /\b(prognose|begroting)\b/, /\buittreksel (uit het )?handelsregister\b/, /\binkomensverklaring\b/, /\buw inkomen vastgesteld\b/, /\bnormen van de geldverstrekker\b/],
    naam: /jaarrekening|jaarstukken|jaarrapport|jaarcijfers|jaarverslag/,
  },
  {
    soort: "tax_document",
    titel: [/\baangifte inkomstenbelasting\b/, /\baanslag inkomstenbelasting\b/, /\baangifte ib\b/, /\binkomstenbelasting ?\/? ?premie volksverzekeringen\b/],
    kenmerken: [/\bbelastbaar inkomen uit werk en woning\b/, /\bbox 1\b/, /\bbox 3\b/, /\bverzamelinkomen\b/, /\bpremie volksverzekeringen\b/, /\bheffingskorting(en)?\b/, /\b(zorgverzekeringswet|bijdrage zvw)\b/, /\beigen woning\b/, /\bfiscale? partner\b/, /\bbelastingdienst\b/],
    niet: [/\baangifte (vennootschaps|omzet)belasting\b/],
    // "IB 2023 ..." is how a return is usually named.
    naam: /aangifte.?ib|ib.?aangifte|inkomstenbelasting|aanslag.?ib|\bib\b.{0,20}\b(20)?\d\d\b|\b20\d\d\b.{0,12}\bib\b/,
  },
  {
    soort: "property_appraisal",
    titel: [/\btaxatie[- ]?rapport\b/, /\bwaarderingsrapport\b/, /\brapport van (taxatie|waardering)\b/, /\btaxatie[- ]?verslag\b/],
    kenmerken: [/\bmarktwaarde\b/, /\b(waarde)?peildatum\b/, /\bnwwi\b/, /\bnrvt\b/, /\b(register[- ]?)?taxateur\b/, /\bopdrachtgever\b/, /\b(executiewaarde|marktwaarde bij gedwongen verkoop|onderhandse verkoopwaarde)\b/, /\b(referentie|vergelijkings)object(en)?\b/, /\b(onderhoudstoestand|bouwkundige staat)\b/, /\b(inspectie|opname ter plaatse)\b/],
    niet: [/\bbouwkundig(e)? (rapport|keuring)\b/],
    naam: /taxatie|waarderingsrapport/,
  },
  {
    soort: "corporate_tax_return",
    titel: [/\baangifte vennootschapsbelasting\b/, /\baanslag vennootschapsbelasting\b/, /\baangifte vpb\b/],
    kenmerken: [/\bbelastbare winst\b/, /\bbelastbaar bedrag\b/, /\brsin\b/, /\bfiscale (balans|winstberekening)\b/, /\bverrekenbare verliezen\b/, /\bbelastingdienst\b/, /\bboekjaar\b/, /\bvennootschapsbelasting\b/],
    naam: /vpb|vennootschapsbelasting/,
  },
  {
    soort: "vat_return",
    titel: [/\baangifte omzetbelasting\b/, /\bbtw[- ]aangifte\b/],
    kenmerken: [/\bvoorbelasting\b/, /\brubriek [1-5]\b/, /\b(btw|omzetbelasting)[- ]?(identificatie)?nummer\b/, /\b(terug te vragen|te betalen)\b/, /\btijdvak\b/, /\bbelastingdienst\b/],
    naam: /btw|omzetbelasting/,
  },
  {
    soort: "kvk_extract",
    titel: [/\buittreksel (uit het )?handelsregister\b/, /\bhandelsregister kamer van koophandel\b/, /\bbusiness register extract\b/],
    kenmerken: [/\bkamer van koophandel\b/, /\bkvk[- ]nummer\b/, /\brechtsvorm\b/, /\b(statutaire naam|handelsnamen?)\b/, /\bbestuurders?\b/, /\b(vestigingsnummer|rsin)\b/, /\bdatum (akte van )?oprichting\b/, /\bbevoegdheid\b/, /\b(gewaarmerkt|waarmerk)\b/, /\bsbi[- ]code\b/,
      /\bchamber of commerce\b/, /\blegal form\b/, /\bcorporate seat\b/, /\bdeed of incorporation\b/],
    naam: /kvk|handelsregister/,
  },
  {
    soort: "woz_assessment",
    titel: [/\bwoz[- ]beschikking\b/, /\bbeschikking .{0,40}\bwoz\b/, /\bwet waardering onroerende zaken\b/],
    kenmerken: [/\bwoz[- ]waarde\b/, /\bwaardepeildatum\b/, /\b(onroerende[- ]zaakbelasting(en)?|ozb)\b/, /\bgemeente\b/, /\baanslag(biljet|nummer)\b/, /\bbezwaar\b/, /\bgemeentelijke belastingen\b/],
    naam: /woz/,
  },
  {
    soort: "payslip",
    titel: [/\bsalarisspecificatie\b/, /\bloon(strook|specificatie|staat)\b/, /\bsalarisstrook\b/],
    kenmerken: [/\bloonheffing(en)?\b/, /\b(netto[- ]?(loon|salaris)|netto te betalen)\b/, /\bbruto[- ]?(loon|salaris)\b/, /\b(sv[- ]?loon|loon sv)\b/, /\bpensioen(premie)?\b/, /\bloonheffingskorting\b/, /\b(personeels|werknemers)nummer\b/, /\b(vakantiegeld|vakantietoeslag)\b/],
    naam: /loonstrook|salarisstrook|salarisspecificatie|loonspecificatie/,
  },
  {
    soort: "annual_income_statement",
    titel: [/\bjaaropga(af|ve)\b/],
    kenmerken: [/\b(loon (voor de )?(loonbelasting|loonheffing(en)?)|fiscaal loon)\b/, /\bingehouden loon(heffing|belasting)\b/, /\barbeidskorting\b/, /\b(werkgever|inhoudingsplichtige)\b/, /\bpremie volksverzekeringen\b/, /\bzvw\b/],
    // A "jaaropgave" of a mortgage is not one of a salary.
    niet: [/\b(hypotheek|hypothecaire|lening|krediet)\b/],
    naam: /jaaropga/,
  },
  {
    soort: "debt_overview",
    titel: [/\bjaaropga(af|ve) .{0,40}\b(hypotheek|hypothecaire|lening|krediet)\b/, /\bjaaroverzicht .{0,40}\b(hypotheek|hypothecaire|lening|krediet)\b/, /\bmijn hypotheek\b/, /\bhypotheekoverzicht\b/],
    kenmerken: [/\b(restschuld|resterende schuld|schuldrest|restant hoofdsom)\b/, /\bbetaalde rente\b/, /\b((hypotheek|lening)nummer|leningde(el|len))\b/, /\bhoofdsom\b/, /\brentepercentage\b/, /\brentevaste? periode\b/, /\b(afgelost|aflossing)\b/, /\brente\b/],
    naam: /jaaropga.*(hypothe|lening)|(hypothe|lening).*jaaropga/,
  },
  {
    soort: "bank_statement",
    titel: [/\brekeningafschrift\b/, /\bdagafschrift\b/, /\btransactieoverzicht\b/, /\b(bij[- ]en afschrijvingen|af[- ]en bijschrijvingen)\b/],
    kenmerken: [/\biban\b/, /\b(vorig saldo|beginsaldo|saldo vorig afschrift)\b/, /\b(nieuw saldo|eindsaldo)\b/, /\b(boek|rente|valuta)datum\b/, /\btegenrekening\b/, /\b(incasso|ideal|overschrijving|betaalautomaat|geldautomaat)\b/, /\bbic\b/],
    // Not a bare "afschrift": that is also what the copy of a deed is called.
    naam: /(rekening|dag|bank|maand|jaar)afsch|transactie(s|overzicht)/,
  },
  {
    soort: "rental_agreement",
    titelNodig: true,
    titel: [/\bhuurovereenkomst\b/, /\bhuurcontract\b/],
    kenmerken: [/\bverhuurder\b/, /\bhuurder\b/, /\bhuurprijs\b/, /\bhet gehuurde\b/, /\broz\b/, /\b(ingangsdatum|aangegaan voor de duur|voor de duur van)\b/, /\b(waarborgsom|bankgarantie)\b/, /\bservicekosten\b/, /\bopzeg(ging|termijn)\b/, /\b(indexering|huurprijsaanpassing)\b/],
    niet: [/\btaxatie[- ]?rapport\b/, /\bjaarrekening\b/, /\bkoopovereenkomst\b/, /\btaxateur\b/, /\bmarktwaarde\b/],
    naam: /huurovereenkomst|huurcontract/,
  },
  {
    soort: "purchase_agreement",
    titelNodig: true,
    titel: [/\bkoopovereenkomst\b/, /\bkoopakte\b/, /\bkoopcontract\b/],
    kenmerken: [/\bverkoper\b/, /\bkoper\b/, /\bkoop(som|prijs)\b/, /\bontbindende voorwaarden?\b/, /\bnotaris\b/, /\b(eigendomsoverdracht|akte van levering|juridische levering)\b/, /\b(waarborgsom|bankgarantie)\b/, /\bnvm\b/, /\bkosten koper\b/, /\bfinancieringsvoorbehoud\b/],
    niet: [/\btaxatie[- ]?rapport\b/, /\bhuurovereenkomst\b/, /\bnota van afrekening\b/],
    naam: /koopovereenkomst|koopakte|koopcontract/,
  },
  {
    soort: "loan_agreement",
    titelNodig: true,
    titel: [/\bhypotheekakte\b/, /\bakte van (hypotheek|geldlening)\b/, /\b(overeenkomst van geldlening|geldleningsovereenkomst|leningsovereenkomst|kredietovereenkomst)\b/],
    kenmerken: [/\bhypotheekgever\b/, /\bhypotheekhouder\b/, /\b(geldgever|kredietgever|schuldeiser|uitlener)\b/, /\b(geldnemer|kredietnemer|schuldenaar|lener)\b/, /\bhoofdsom\b/, /\brente\b/, /\baflossing\b/, /\b(recht van hypotheek|pandrecht|zekerheid)\b/, /\bopeisbaar(heid)?\b/],
    // The proposal for a loan and the notary's bill for it are not the agreement.
    niet: [/\bterm ?sheet\b/, /\bnota van afrekening\b/, /\bafrekening betreft\b/],
    naam: /hypotheekakte|akte van hypotheek|geldlening|leningsovereenkomst|kredietovereenkomst/,
    akte: true,
  },
  {
    soort: "energy_label",
    titelNodig: true,
    titel: [/\benergielabel\b/],
    kenmerken: [/\bregistratienummer\b/, /\bgeldig tot\b/, /\b(ep[- ]online|energieprestatie)\b/, /\b(energie[- ]?index|primair fossiel energiegebruik)\b/, /\bopnamedatum\b/, /\b(energieadviseur|vakbekwaam)\b/],
    niet: [/\btaxatie[- ]?rapport\b/, /\bkoopovereenkomst\b/],
    naam: /energielabel/,
  },
  {
    soort: "bkr_overview",
    titel: [/\bstichting bkr\b/, /\bbureau krediet registratie\b/, /\boverzicht (van )?(uw )?kredietgegevens\b/, /\bbkr[- ](overzicht|inzage|gegevens)\b/],
    kenmerken: [/\b(achterstands|bijzonderheids)cod(e|ering)\b/, /\bcontractnummer\b/, /\b(limiet|kredietbedrag)\b/, /\b(soort krediet|contractsoort)\b/, /\bdatum (van )?(registratie|eerste aflossing|laatste aflossing)\b/, /\bbkr\b/],
    naam: /bkr/,
  },
  {
    soort: "brp_extract",
    titel: [/\buittreksel (uit de )?(basisregistratie personen|brp)\b/, /\buittreksel (bevolkingsregister|persoonsgegevens)\b/],
    kenmerken: [/\bburgerlijke staat\b/, /\bgeboorteplaats\b/, /\bnationaliteit\b/, /\bgemeente\b/, /\bburgerservicenummer\b/, /\bbasisregistratie personen\b/],
    naam: /brp|bevolkingsregister/,
  },
  {
    soort: "articles_of_association",
    titelNodig: true,
    titel: [/\bakte van (oprichting|statutenwijziging)\b/, /\boprichting (van (een |de )?)?(besloten|naamloze) vennootschap\b/, /\b(oprichting|statutenwijziging)\b.{0,200}\bversche(en|nen) voor mij\b/, /\bstatuten van\b/, /\bdoorlopende tekst\b/],
    kenmerken: [/\b(statutaire )?zetel\b/, /\b(maatschappelijk|geplaatst) kapitaal\b/, /\balgemene vergadering\b/, /\bbestuur\b/, /\bnotaris\b/, /\baandelen\b/, /\bboekjaar\b/, /\bvertegenwoordiging\b/, /\boprichters?\b/, /\bcomparant(e|en)?\b/, /\bblokkeringsregeling\b/],
    // Not "jaarrekening": the articles themselves have a chapter on it.
    niet: [/\buittreksel (uit het )?handelsregister\b/, /\bkvk[- ]nummer\b/, /\btaxatie[- ]?rapport\b/],
    naam: /statuten|oprichting/,
    akte: true,
  },
  {
    soort: "shareholder_register",
    titelNodig: true,
    titel: [/\baandeelhoudersregister\b/, /\bregister van aandeelhouders\b/],
    kenmerken: [/\baandelen\b/, /\bnominaal\b/, /\bvolgestort\b/, /\baandeelhouders?\b/, /\bgenummerd\b/, /\bverkrijging\b/],
    naam: /aandeelhoudersregister/,
  },
  {
    soort: "ubo_statement",
    titelNodig: true,
    titel: [/\bubo[- ](verklaring|formulier|uittreksel|opgave)\b/, /\bverklaring (uiteindelijk )?belanghebbenden?\b/],
    kenmerken: [/\buiteindelijk belanghebbenden?\b/, /\bzeggenschap\b/, /\beconomisch belang\b/, /\bubo\b/, /\bwwft\b/, /\bpseudo[- ]ubo\b/],
    niet: [/\bnota van afrekening\b/, /\b(declaratie|factuur)\b/, /\bafrekening betreft\b/],
    naam: /\bubo\b/,
  },
  {
    soort: "employer_statement",
    titelNodig: true,
    titel: [/\bwerkgeversverklaring\b/],
    kenmerken: [/\bdienstverband\b/, /\bproeftijd\b/, /\bbruto jaarsalaris\b/, /\bintentieverklaring\b/, /\bloonbeslag\b/, /\bfunctie\b/],
    naam: /werkgeversverklaring/,
  },
  {
    soort: "employment_contract",
    titelNodig: true,
    titel: [/\barbeidsovereenkomst\b/, /\barbeidscontract\b/],
    kenmerken: [/\bwerkgever\b/, /\bwerknemer\b/, /\bproeftijd\b/, /\b(salaris|loon)\b/, /\bfunctie\b/, /\bvakantiedagen\b/, /\bopzegtermijn\b/],
    niet: [/\bwerkgeversverklaring\b/, /\bsalarisspecificatie\b/],
    naam: /arbeidsovereenkomst|arbeidscontract/,
  },
  {
    soort: "interim_figures",
    titel: [/\btussentijdse cijfers\b/, /\btussentijdse? (overzicht|rapportage|balans)\b/, /\b(periode|kwartaal|halfjaar)cijfers\b/],
    kenmerken: [/\bbalans per\b/, new RegExp(`\\b${WV}rekening\\b`), /\beigen vermogen\b/, /\bomzet\b/, /\bresultaat\b/, /\bliquide middelen\b/],
    naam: /tussentijds|kwartaalcijfers|halfjaarcijfers/,
  },
  {
    soort: "general_ledger",
    titel: [/\b(kolommen|saldi)balans\b/, /\bproef[- ]en saldibalans\b/, /\bgrootboek(kaarten|rekeningen|mutaties)?\b/],
    kenmerken: [/\bdebet\b/, /\bcredit\b/, /\b(grootboekrekening|rekeningnummer)\b/, /\bsaldo\b/, /\bbeginbalans\b/, new RegExp(`\\b${WV}`)],
    naam: /kolommenbalans|saldibalans|grootboek/,
  },
  {
    soort: "financial_forecast",
    titelNodig: true,
    titel: [/\b(liquiditeits|exploitatie|omzet|resultaat)?(prognose|begroting)\b/, /\bforecast\b/],
    kenmerken: [/\b(geprognosticeerde?|verwachte? (omzet|resultaat))\b/, /\b(kasstroom|liquiditeit)\b/, /\b(uitgangspunten|aannames)\b/, /\bomzet\b/, /\bkosten\b/, /\bresultaat\b/],
    niet: [/\bjaarrekening\b/, /\btaxatie[- ]?rapport\b/, /\b(ondernemings|business|bedrijfs)plan\b/],
    naam: /prognose|begroting|forecast/,
  },
  {
    soort: "business_plan",
    titelNodig: true,
    titel: [/\b(ondernemings|business|bedrijfs)plan\b/],
    kenmerken: [/\bmarkt(analyse)?\b/, /\bconcurrent(ie|en)\b/, /\bdoelgroep\b/, /\bfinancieringsbehoefte\b/, /\bswot\b/, /\b(missie|visie)\b/, /\bprognose\b/],
    naam: /ondernemingsplan|businessplan|bedrijfsplan/,
  },
  {
    soort: "financing_proposal",
    titelNodig: true,
    titel: [/\bfinancierings(opzet|memorandum|voorstel)\b/, /\binvesteringsbegroting\b/],
    kenmerken: [/\b(eigen inbreng|eigen middelen)\b/, /\btotale investering\b/, /\b(gevraagde financiering|financieringsbehoefte)\b/, /\bkoopsom\b/, /\bverbouwing(skosten)?\b/, /\bzekerheden\b/],
    naam: /financieringsopzet|financieringsmemorandum|investeringsbegroting/,
  },
  {
    soort: "pension_overview",
    titelNodig: true,
    titel: [/\b(uniform )?pensioenoverzicht\b/, /\bmijn ?pensioenoverzicht\b/],
    kenmerken: [/\b(pensioenuitvoerders?|pensioenfonds)\b/, /\bouderdomspensioen\b/, /\bpartnerpensioen\b/, /\bpensioen(leeftijd|datum)\b/, /\bfactor a\b/, /\bsociale verzekeringsbank\b/, /\baow\b/, /\bpensioen bij\b/],
    naam: /pensioenoverz|\bupo\b/,
  },
  {
    soort: "insurance_policy",
    titelNodig: true,
    titel: [/\bpolis(blad)?\b/, /\bverzekeringspolis\b/],
    kenmerken: [/\bverzekeringnemer\b/, /\bverzeker(d|de) (bedrag|som)\b/, /\bpremie\b/, /\bdekking\b/, /\bverzekeraar\b/, /\bpolisnummer\b/, /\beigen risico\b/],
    niet: [/\btaxatie[- ]?rapport\b/, /\bjaarrekening\b/],
    naam: /polis/,
  },
  {
    soort: "deed_of_division",
    titelNodig: true,
    titel: [/\bakte van splitsing\b/, /\bsplitsingsakte\b/, /\bsplitsing in appartementsrechten\b/],
    kenmerken: [/\bappartementsrecht(en)?\b/, /\b(breukdeel|aandeel in de gemeenschap)\b/, /\bgemeenschappelijke (gedeelten|zaken)\b/, /\bnotaris\b/, /\b(splitsingsreglement|modelreglement)\b/, /\bvereniging van eigenaars\b/],
    naam: /splitsing/,
    akte: true,
  },
  {
    soort: "vve_documents",
    titelNodig: true,
    titel: [/\bvereniging van eigenaars\b/, /\bvve\b/],
    kenmerken: [/\b(mjop|meerjarenonderhoudsplan)\b/, /\breservefonds\b/, /\b(leden)?vergadering\b/, /\b(servicekosten|vve[- ]bijdrage)\b/, /\bnotulen\b/, /\bbegroting\b/, /\bappartementsrecht(en)?\b/],
    niet: [/\btaxatie[- ]?rapport\b/, /\bkoopovereenkomst\b/, /\b(akte van splitsing|splitsingsakte)\b/],
    naam: /\bvve\b|notulen|mjop/,
  },
  {
    soort: "prenuptial_agreement",
    titelNodig: true,
    titel: [/\bhuwelijkse voorwaarden\b/, /\bpartnerschapsvoorwaarden\b/],
    kenmerken: [/\bnotaris\b/, /\bechtgeno(ot|te|ten)\b/, /\bgemeenschap van goederen\b/, /\b(verrekenbeding|verrekening)\b/, /\buitsluiting\b/],
    niet: [/\btaxatie[- ]?rapport\b/, /\bjaarrekening\b/],
    naam: /huwelijkse|huwelijksvoorwaarden/,
    akte: true,
  },
  {
    soort: "divorce_settlement",
    titelNodig: true,
    titel: [/\b(echtscheidings)?convenant\b/],
    kenmerken: [/\balimentatie\b/, /\bouderschapsplan\b/, /\bverdeling\b/, /\bechtscheiding\b/, /\bpensioenverevening\b/],
    naam: /convenant|echtscheiding/,
  },
  {
    soort: "kadaster_eigendom",
    titel: [/\bkadastraal bericht\b/, /\beigendomsinformatie\b/, /\buittreksel kadastrale registratie\b/],
    kenmerken: [/\bkadaster\b/, /\bkadastra(al|le) (object|aanduiding)\b/, /\bgerechtigde\b/, /\bkoopsom\b/, /\bpubliekrechtelijke beperking(en)?\b/, /\b(ontstaan uit|ontleend aan)\b/],
    naam: /kadastraal bericht|eigendomsinformatie/,
  },
  {
    soort: "tax_debt_arrangement",
    titelNodig: true,
    titel: [/\bbetalingsregeling\b/],
    kenmerken: [/\bbelastingdienst\b/, /\btermijn(bedrag|en)\b/, /\b(belastingschuld|openstaande? (schuld|bedrag))\b/, /\buitstel van betaling\b/, /\binvordering\b/],
    naam: /betalingsregeling/,
  },
  {
    // The portal reads an akte van levering with a rule of its own first
    // (lib/akte-omschrijving.ts). This is for the ones that rule does not
    // take, a draft for instance: recognised, not read.
    soort: "akte_levering",
    titelNodig: true,
    titel: [/\bakte van levering\b/, /\blevering\b.{0,200}\bversche(en|nen) voor mij\b/],
    kenmerken: [/\bverkoper\b/, /\bkoper\b/, /\bkoop(som|prijs)\b/, /\bkadastraal bekend\b/, /\bkwijting\b/, /\bkoopovereenkomst\b/, /\bnotaris\b/, /\b(overdracht|geleverd|levert)\b/, /\bkadaster\b/],
    naam: /akte van levering|leveringsakte|\blevering\b/,
    akte: true,
  },
  {
    soort: "termsheet",
    titelNodig: true,
    titel: [/\bterm ?sheet\b/],
    kenmerken: [/\b(geldgever|kredietgever|financier)\b/, /\b(geldnemer|kredietnemer|leningnemer)\b/, /\bhoofdsom\b/, /\brente\b/, /\blooptijd\b/, /\bzekerhe(id|den)\b/, /\b(afsluit|bemiddelings)(provisie|kosten|vergoeding)\b/, /\bvoorbehoud\b/, /\bonderpand\b/],
    naam: /term ?sheet/,
  },
  {
    soort: "settlement_statement",
    titelNodig: true,
    titel: [/\bnota van afrekening\b/, /\bafrekening betreft\b/, /\bafrekening (koper|verkoper|geldlening|hypotheek)\b/],
    kenmerken: [/\bte betalen\b/, /\bte ontvangen\b/, /\bte verrekenen\b/, /\bkoopsom\b/, /\bnotaris(kantoor)?\b/, /\bkadastra(al|le) (recht|tarief)\b/, /\bhonorarium\b/, /\bderdengelden(rekening)?\b/, /\bdossiernummer\b/, /\bbtw\b/],
    naam: /nota van afrekening|afrekening notaris|\bafrekening\b/,
  },
  // An identity document is nearly always a scan or a photo: only the name is left.
  { soort: "passport", titel: [], kenmerken: [], naam: /paspoort|identiteitskaart|identiteitsbewijs|rijbewijs|legitimatie/ },
]

/** The kinds the rules know. */
export const HERKENDE_SOORTEN = REGELS.map((r) => r.soort)

// Every kind of dash a pdf can hold (U+2010 to U+2015 and the minus sign
// U+2212) and the soft hyphen (U+00AD). Built from their numbers, so that none
// of these characters stands in this file.
const teken = (code: number) => String.fromCharCode(code)
const STREEPJES = new RegExp(`[${teken(0x2010)}-${teken(0x2015)}${teken(0x2212)}]`, "g")
const ZACHT_STREEPJE = new RegExp(teken(0xad), "g")

/** Lower case, one space for every run of white space, a plain "-" for every kind of dash, no soft hyphens. */
export function normaliseer(tekst: string): string {
  return tekst
    .slice(0, MAX_TEKENS * 2)
    .normalize("NFKC")
    .toLowerCase()
    .replace(ZACHT_STREEPJE, "")
    .replace(STREEPJES, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_TEKENS)
}

// The name of a file as the name patterns want it: lower case, the extension
// off, and the marks people put between words as spaces.
const schoneNaam = (bestandsnaam: string) => bestandsnaam.toLowerCase().replace(/\.[a-z0-9]{2,5}$/, "").replace(/[_.+]+/g, " ")

interface Stand { soort: string; score: number; treffers: string[]; titelVooraan: boolean; titelNodig: boolean }

function weeg(regel: Regel, kop: string, alles: string, naam: string): Stand {
  let score = 0
  const treffers: string[] = []
  let kenmerken = 0
  for (const k of regel.kenmerken) {
    const m = k.exec(alles)
    if (!m) continue
    kenmerken++
    if (kenmerken <= MAX_KENMERKEN) treffers.push(m[0])
  }
  score += Math.min(kenmerken, MAX_KENMERKEN)
  // A document often NAMES another kind in passing: an extract of the KvK
  // says a jaarrekening was filed, a valuation names the koopovereenkomst.
  // So the name counts in full only with something of the kind itself.
  const vooraan = regel.titel.map((t) => t.exec(kop)).find(Boolean)
  const elders = vooraan ? null : regel.titel.map((t) => t.exec(alles)).find(Boolean)
  if (vooraan) { score += kenmerken > 0 ? TITEL_VOORAAN : TITEL_ELDERS; treffers.unshift(vooraan[0]) }
  else if (elders) { score += TITEL_ELDERS; treffers.unshift(elders[0]) }
  if (naam && regel.naam?.test(naam)) score += NAAM_PUNTEN
  for (const n of regel.niet ?? []) if (n.test(kop)) score -= NIET_PUNTEN
  // A jaarrekening, a register or an agreement between parties never opens as a deed of a notary.
  if (!regel.akte && AKTE_AANHEF.test(kop)) score -= NIET_PUNTEN
  return { soort: regel.soort, score, treffers: treffers.map((t) => t.slice(0, 60)), titelVooraan: !!vooraan && kenmerken > 0, titelNodig: !!regel.titelNodig }
}

/** Every kind with its points for this text, highest first. For the tests and for looking at what the rules do. */
export function scores(tekst: string, bestandsnaam = ""): Stand[] {
  const alles = normaliseer(tekst)
  const kop = alles.slice(0, KOP_TEKENS)
  const naam = schoneNaam(bestandsnaam)
  return REGELS.map((r) => weeg(r, kop, alles, naam)).filter((s) => s.score > 0).sort((a, b) => b.score - a.score)
}

/** The kind by the file name alone: only when exactly one kind fits. */
export function herkenOpNaam(bestandsnaam: string): Herkenning | null {
  const naam = schoneNaam(bestandsnaam)
  if (!naam) return null
  const passend = REGELS.filter((r) => r.naam?.test(naam))
  return passend.length === 1 ? { soort: passend[0].soort, wijze: "naam", score: 0, treffers: [] } : null
}

/**
 * The kind of a document by its text, or null when the rules are not sure.
 * `tekst`: the text of the document, empty or null for a scan or a photo; then
 * only the file name is looked at.
 */
export function herkenStuk(tekst: string | null | undefined, bestandsnaam = ""): Herkenning | null {
  if (tekst && tekst.trim()) {
    const [eerste, tweede] = scores(tekst, bestandsnaam)
    const genoeg = eerste && (eerste.titelVooraan ? eerste.score >= DREMPEL : !eerste.titelNodig && eerste.score >= DREMPEL_ZONDER_TITEL)
    if (eerste && genoeg && eerste.score - (tweede?.score ?? 0) >= MARGE) {
      return { soort: eerste.soort, wijze: "regel", score: eerste.score, treffers: eerste.treffers.slice(0, 6) }
    }
  }
  return herkenOpNaam(bestandsnaam)
}
