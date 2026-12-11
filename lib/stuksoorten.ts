// The kinds of document a dossier holds and the fields that are read from each.
//
// Taken over on 2026-12-08 from the Python service that used to do this
// (lfa-backend on Railway: agents/classifier.py, tools/schemas/*.json,
// dossier/labels.py), which has been switched off since June 2026. The field
// sets are the ones Olivier trimmed on 2026-06-04. New here: the three
// documents of the Kadaster that the portal orders itself (eigendomsinformatie,
// hypotheekinformatie, akte van levering) and the kadastrale kaart, which is
// recognised and not read.
//
// `uitleg` is what the model is told (English, the model reads Dutch
// documents); `naam` is what the screen and the pdf show (Dutch).
//
// To add a kind: add it to STUKSOORTEN. Nothing else has to change. When
// fields change in a way that makes earlier readings stale, raise STUK_VERSIE
// (lib/stuk-lezen.ts) so every document is read again.

export type Veldsoort = "tekst" | "bedrag" | "getal" | "procent" | "ja_nee" | "letterlijk" | "lijst"

export interface Veld {
  sleutel: string
  naam: string
  soort: Veldsoort
  uitleg: string
  // Only for a list: the fields of one entry.
  velden?: Veld[]
}

export interface Stuksoort {
  sleutel: string
  naam: string
  // The place in the overview: identity first, then the company, the figures,
  // the onderpand, debts, and what supports the rest.
  volgorde: number
  uitleg: string
  // Empty: the document is recognised and nothing is read from it.
  velden: Veld[]
}

export const STUKSOORTEN: Stuksoort[] = [
  {
    sleutel: "passport", naam: "Identiteitsbewijs", volgorde: 10,
    uitleg: "Passport, ID card or driver's license (identiteitsbewijs)",
    velden: [
      { sleutel: "document_type", naam: "Type document", soort: "tekst", uitleg: "Type: passport, id_card, drivers_license" },
      { sleutel: "full_name", naam: "Naam", soort: "tekst", uitleg: "Full name as on document" },
      { sleutel: "date_of_birth", naam: "Geboortedatum", soort: "tekst", uitleg: "Date of birth (ISO 8601)" },
      { sleutel: "document_number", naam: "Documentnummer", soort: "tekst", uitleg: "Document number" },
      { sleutel: "date_of_expiry", naam: "Geldig tot", soort: "tekst", uitleg: "Expiry date (ISO 8601)" },
    ],
  },
  {
    sleutel: "brp_extract", naam: "Uittreksel BRP", volgorde: 11,
    uitleg: "Municipal personal records extract (uittreksel BRP / GBA)",
    velden: [
      { sleutel: "full_name", naam: "Naam", soort: "tekst", uitleg: "Full name" },
      { sleutel: "date_of_birth", naam: "Geboortedatum", soort: "tekst", uitleg: "Date of birth (ISO 8601)" },
      { sleutel: "place_of_birth", naam: "Geboorteplaats", soort: "tekst", uitleg: "Place of birth" },
      { sleutel: "address", naam: "Adres", soort: "tekst", uitleg: "Registered address (street + number)" },
      { sleutel: "postal_code", naam: "Postcode", soort: "tekst", uitleg: "Postal code" },
      { sleutel: "city", naam: "Plaats", soort: "tekst", uitleg: "City / municipality" },
      { sleutel: "nationality", naam: "Nationaliteit", soort: "tekst", uitleg: "Nationality" },
      { sleutel: "marital_status", naam: "Burgerlijke staat", soort: "tekst", uitleg: "Marital status (burgerlijke staat)" },
    ],
  },
  {
    sleutel: "prenuptial_agreement", naam: "Huwelijkse voorwaarden", volgorde: 63,
    uitleg: "Prenuptial agreement (huwelijkse voorwaarden)",
    velden: [
      { sleutel: "partners", naam: "Maten/vennoten", soort: "tekst", uitleg: "Names of the partners" },
      { sleutel: "date_executed", naam: "Datum akte", soort: "tekst", uitleg: "Date the deed was executed (ISO 8601)" },
      { sleutel: "regime", naam: "Huwelijksregime", soort: "tekst", uitleg: "Matrimonial regime (e.g. koude uitsluiting, periodiek/finaal verrekenbeding)" },
      { sleutel: "settlement_clause", naam: "Verrekenbeding", soort: "tekst", uitleg: "Settlement clause details (verrekenbeding)" },
      { sleutel: "notary", naam: "Notaris", soort: "tekst", uitleg: "Civil-law notary (notaris)" },
    ],
  },
  {
    sleutel: "divorce_settlement", naam: "Echtscheidingsconvenant", volgorde: 64,
    uitleg: "Divorce settlement (echtscheidingsconvenant)",
    velden: [
      { sleutel: "parties", naam: "Partijen", soort: "tekst", uitleg: "Names of the parties" },
      { sleutel: "date", naam: "Datum", soort: "tekst", uitleg: "Date of the settlement (ISO 8601)" },
      { sleutel: "partner_alimony_monthly", naam: "Partneralimentatie (p/m)", soort: "bedrag", uitleg: "Monthly partner alimony (partneralimentatie) in EUR" },
      { sleutel: "child_alimony_monthly", naam: "Kinderalimentatie (p/m)", soort: "bedrag", uitleg: "Monthly child support (kinderalimentatie) in EUR" },
      { sleutel: "alimony_end_date", naam: "Einddatum alimentatie", soort: "tekst", uitleg: "End date of alimony obligation (ISO 8601)" },
      { sleutel: "asset_division_notes", naam: "Verdeling vermogen", soort: "tekst", uitleg: "Key points on division of assets/debts (verdeling)" },
    ],
  },
  {
    sleutel: "payslip", naam: "Loonstrook", volgorde: 26,
    uitleg: "Payslip (loonstrook / salarisspecificatie)",
    velden: [
      { sleutel: "employer_name", naam: "Werkgever", soort: "tekst", uitleg: "Employer name (werkgever)" },
      { sleutel: "employee_name", naam: "Werknemer", soort: "tekst", uitleg: "Employee name (werknemer)" },
      { sleutel: "period", naam: "Periode", soort: "tekst", uitleg: "Pay period, e.g. '2024-05' or 'mei 2024'" },
      { sleutel: "gross_monthly_salary", naam: "Bruto maandsalaris", soort: "bedrag", uitleg: "Gross salary for the period (bruto) in EUR" },
      { sleutel: "net_monthly_salary", naam: "Netto maandsalaris", soort: "bedrag", uitleg: "Net salary paid out (netto) in EUR" },
    ],
  },
  {
    sleutel: "annual_income_statement", naam: "Jaaropgave", volgorde: 27,
    uitleg: "Employer's annual SALARY statement (jaaropgave van werkgever / loon), showing yearly wages and payroll tax. NOT a loan, mortgage or bank statement.",
    velden: [
      { sleutel: "employer_name", naam: "Werkgever", soort: "tekst", uitleg: "Employer name (werkgever)" },
      { sleutel: "employee_name", naam: "Werknemer", soort: "tekst", uitleg: "Employee name (werknemer)" },
      { sleutel: "year", naam: "Jaar", soort: "tekst", uitleg: "Calendar year (e.g. 2024)" },
      { sleutel: "gross_annual_salary", naam: "Bruto jaarsalaris", soort: "bedrag", uitleg: "Gross annual salary (loon voor loonheffing / fiscaal loon) in EUR" },
    ],
  },
  {
    sleutel: "employer_statement", naam: "Werkgeversverklaring", volgorde: 28,
    uitleg: "Employer's statement (werkgeversverklaring)",
    velden: [
      { sleutel: "employer_name", naam: "Werkgever", soort: "tekst", uitleg: "Employer name (werkgever)" },
      { sleutel: "employee_name", naam: "Werknemer", soort: "tekst", uitleg: "Employee name (werknemer)" },
      { sleutel: "position", naam: "Functie", soort: "tekst", uitleg: "Job title / position (functie)" },
      { sleutel: "contract_type", naam: "Type contract", soort: "tekst", uitleg: "Contract type: 'vast' (permanent) or 'tijdelijk' (temporary)" },
      { sleutel: "gross_annual_salary", naam: "Bruto jaarsalaris", soort: "bedrag", uitleg: "Gross annual salary (bruto jaarsalaris) in EUR" },
      { sleutel: "intention_to_continue", naam: "Intentie voortzetting", soort: "ja_nee", uitleg: "Whether the employer intends to continue the contract (verklaring voortzetting dienstverband)" },
    ],
  },
  {
    sleutel: "employment_contract", naam: "Arbeidsovereenkomst", volgorde: 29,
    uitleg: "Employment contract (arbeidsovereenkomst)",
    velden: [
      { sleutel: "employer_name", naam: "Werkgever", soort: "tekst", uitleg: "Employer name (werkgever)" },
      { sleutel: "employee_name", naam: "Werknemer", soort: "tekst", uitleg: "Employee name (werknemer)" },
      { sleutel: "contract_type", naam: "Type contract", soort: "tekst", uitleg: "Contract type: 'bepaalde tijd' or 'onbepaalde tijd'" },
      { sleutel: "start_date", naam: "Startdatum", soort: "tekst", uitleg: "Contract start date (ISO 8601)" },
      { sleutel: "gross_salary", naam: "Bruto salaris", soort: "bedrag", uitleg: "Gross salary in EUR (state period in salary_period)" },
      { sleutel: "salary_period", naam: "Salarisperiode", soort: "tekst", uitleg: "Period the salary refers to (per maand / per jaar)" },
    ],
  },
  {
    sleutel: "tax_document", naam: "Belastingaangifte (IB)", volgorde: 23,
    uitleg: "Income tax return or assessment (aangifte/aanslag inkomstenbelasting, IB)",
    velden: [
      { sleutel: "document_type", naam: "Type document", soort: "tekst", uitleg: "Type: aangifte_ib, aanslag_ib, aangifte_vpb, aanslag_vpb" },
      { sleutel: "tax_year", naam: "Belastingjaar", soort: "tekst", uitleg: "Tax year" },
      { sleutel: "taxpayer_name", naam: "Belastingplichtige", soort: "tekst", uitleg: "Name of taxpayer (person or company)" },
      { sleutel: "taxable_income", naam: "Belastbaar inkomen", soort: "bedrag", uitleg: "Total taxable income in EUR" },
      { sleutel: "income_from_employment", naam: "Inkomen uit dienstbetrekking (box 1)", soort: "bedrag", uitleg: "Income from employment (box 1) in EUR" },
      { sleutel: "income_from_business", naam: "Inkomen uit onderneming (box 1)", soort: "bedrag", uitleg: "Income from own business (box 1) in EUR" },
      { sleutel: "income_from_shares", naam: "Inkomen uit aanmerkelijk belang (box 2)", soort: "bedrag", uitleg: "Income from substantial interest (box 2) in EUR" },
      { sleutel: "income_from_savings", naam: "Inkomen uit sparen/beleggen (box 3)", soort: "bedrag", uitleg: "Income from savings/investments (box 3) in EUR" },
      { sleutel: "deductions", naam: "Aftrekposten", soort: "bedrag", uitleg: "Total deductions in EUR" },
      { sleutel: "mortgage_interest_deduction", naam: "Hypotheekrenteaftrek", soort: "bedrag", uitleg: "Mortgage interest deduction in EUR" },
      { sleutel: "tax_due", naam: "Verschuldigde belasting", soort: "bedrag", uitleg: "Total tax due in EUR" },
      { sleutel: "corporate_profit", naam: "Winst (VPB)", soort: "procent", uitleg: "Corporate profit for VPB (if applicable) in EUR" },
      { sleutel: "net_income_after_tax", naam: "Inkomen na belasting", soort: "bedrag", uitleg: "Inkomen na belasting (verzamelinkomen minus verschuldigde belasting) in EUR: indien vermeld of af te leiden" },
      { sleutel: "home_mortgage_debt", naam: "Eigenwoningschuld", soort: "bedrag", uitleg: "Eigenwoningschuld / hypotheek eigen woning (box 1) in EUR: indien vermeld" },
      { sleutel: "other_debts", naam: "Overige schulden", soort: "bedrag", uitleg: "Overige schulden (box 3 schulden) in EUR: indien vermeld" },
    ],
  },
  {
    sleutel: "vat_return", naam: "Btw-aangifte", volgorde: 25,
    uitleg: "VAT return (btw-aangifte / aangifte omzetbelasting)",
    velden: [
      { sleutel: "company_name", naam: "Bedrijfsnaam", soort: "tekst", uitleg: "Company name" },
      { sleutel: "vat_number", naam: "Btw-nummer", soort: "tekst", uitleg: "VAT number (btw-nummer / omzetbelastingnummer)" },
      { sleutel: "period", naam: "Periode", soort: "tekst", uitleg: "Reporting period (e.g. 'Q4 2024' or '2024-12')" },
      { sleutel: "taxable_turnover", naam: "Belastbare omzet", soort: "bedrag", uitleg: "Total taxable turnover (belaste omzet) in EUR" },
      { sleutel: "vat_charged", naam: "Btw in rekening gebracht", soort: "bedrag", uitleg: "VAT charged on sales (verschuldigde btw) in EUR" },
      { sleutel: "vat_deductible", naam: "Aftrekbare btw", soort: "bedrag", uitleg: "Deductible input VAT (voorbelasting) in EUR" },
      { sleutel: "vat_payable", naam: "Te betalen btw", soort: "bedrag", uitleg: "Net VAT payable or reclaimable (te betalen/te ontvangen) in EUR" },
    ],
  },
  {
    sleutel: "corporate_tax_return", naam: "Aangifte vennootschapsbelasting", volgorde: 24,
    uitleg: "Corporate income tax return (aangifte vennootschapsbelasting, Vpb)",
    velden: [
      { sleutel: "company_name", naam: "Bedrijfsnaam", soort: "tekst", uitleg: "Company name" },
      { sleutel: "rsin_or_kvk", naam: "RSIN/KvK-nummer", soort: "tekst", uitleg: "RSIN or KvK number" },
      { sleutel: "fiscal_year", naam: "Boekjaar", soort: "tekst", uitleg: "Fiscal year (e.g. 2024)" },
      { sleutel: "fiscal_year_end", naam: "Einde boekjaar", soort: "tekst", uitleg: "Fiscal year end date (ISO 8601)" },
      { sleutel: "taxable_profit", naam: "Belastbare winst", soort: "bedrag", uitleg: "Taxable profit (belastbare winst) in EUR" },
      { sleutel: "corporate_tax_due", naam: "Verschuldigde VPB", soort: "procent", uitleg: "Corporate income tax due (verschuldigde vennootschapsbelasting) in EUR" },
      { sleutel: "loss_carryforward", naam: "Verrekenbare verliezen", soort: "bedrag", uitleg: "Loss available for carry-forward (verrekenbaar verlies) in EUR" },
    ],
  },
  {
    sleutel: "annual_accounts", naam: "Jaarrekening", volgorde: 20,
    uitleg: "Annual accounts (jaarrekening)",
    // Read by rule when the document has text (lib/jaarrekening-lezen.ts, 2026-12-11), by the model otherwise.
    // The names of the first nine keys are the ones the checklist (lib/checks/regels.ts) and earlier readings use.
    velden: [
      { sleutel: "company_name", naam: "Bedrijfsnaam", soort: "tekst", uitleg: "Name of the company" },
      { sleutel: "kvk_number", naam: "KvK-nummer", soort: "tekst", uitleg: "Chamber of Commerce number" },
      { sleutel: "fiscal_year", naam: "Boekjaar", soort: "tekst", uitleg: "Fiscal year (e.g., 2024)" },
      { sleutel: "accountant", naam: "Accountant of administratiekantoor", soort: "tekst", uitleg: "Name of the accountant's or bookkeeper's office that prepared the accounts" },
      { sleutel: "statement_type", naam: "Verklaring van de accountant", soort: "tekst", uitleg: "Kind of accountant's statement: Samenstellingsverklaring, Beoordelingsverklaring or Controleverklaring" },
      { sleutel: "consolidated", naam: "Geconsolideerd", soort: "ja_nee", uitleg: "true when the figures are consolidated (group) figures" },
      { sleutel: "revenue", naam: "Omzet", soort: "bedrag", uitleg: "Total revenue (omzet) in EUR" },
      { sleutel: "gross_margin", naam: "Brutomarge", soort: "bedrag", uitleg: "Gross margin (brutomarge) in EUR" },
      { sleutel: "operating_profit", naam: "Bedrijfsresultaat (EBIT)", soort: "bedrag", uitleg: "Operating profit (EBIT) in EUR" },
      { sleutel: "interest_expenses", naam: "Rentelasten", soort: "bedrag", uitleg: "Interest expenses in EUR, as a positive amount" },
      { sleutel: "result_before_tax", naam: "Resultaat voor belastingen", soort: "bedrag", uitleg: "Result before tax in EUR" },
      { sleutel: "net_profit", naam: "Resultaat na belastingen", soort: "bedrag", uitleg: "Net profit after tax in EUR" },
      { sleutel: "balance_total", naam: "Balanstotaal", soort: "bedrag", uitleg: "Balance sheet total in EUR" },
      { sleutel: "total_equity", naam: "Eigen vermogen", soort: "bedrag", uitleg: "Total equity (eigen vermogen) in EUR" },
      { sleutel: "provisions", naam: "Voorzieningen", soort: "bedrag", uitleg: "Provisions (voorzieningen) in EUR" },
      { sleutel: "long_term_debt", naam: "Langlopende schulden", soort: "bedrag", uitleg: "Long-term liabilities in EUR" },
      { sleutel: "short_term_debt", naam: "Kortlopende schulden", soort: "bedrag", uitleg: "Current liabilities in EUR" },
      { sleutel: "total_liabilities", naam: "Vreemd vermogen", soort: "bedrag", uitleg: "Total liabilities (vreemd vermogen): balance sheet total less equity, in EUR" },
      { sleutel: "cash", naam: "Liquide middelen", soort: "bedrag", uitleg: "Cash and cash equivalents in EUR" },
      // The comparison column of the same document.
      { sleutel: "previous_fiscal_year", naam: "Vorig boekjaar", soort: "tekst", uitleg: "The previous fiscal year shown for comparison (e.g., 2023)" },
      { sleutel: "revenue_previous", naam: "Omzet vorig boekjaar", soort: "bedrag", uitleg: "Revenue of the previous fiscal year in EUR" },
      { sleutel: "operating_profit_previous", naam: "Bedrijfsresultaat vorig boekjaar", soort: "bedrag", uitleg: "Operating profit of the previous fiscal year in EUR" },
      { sleutel: "net_profit_previous", naam: "Resultaat na belastingen vorig boekjaar", soort: "bedrag", uitleg: "Net profit after tax of the previous fiscal year in EUR" },
      { sleutel: "total_equity_previous", naam: "Eigen vermogen vorig boekjaar", soort: "bedrag", uitleg: "Equity at the end of the previous fiscal year in EUR" },
      { sleutel: "balance_total_previous", naam: "Balanstotaal vorig boekjaar", soort: "bedrag", uitleg: "Balance sheet total at the end of the previous fiscal year in EUR" },
    ],
  },
  {
    sleutel: "profit_loss", naam: "Winst- en verliesrekening", volgorde: 21,
    uitleg: "Profit & loss statement (winst- en verliesrekening)",
    velden: [
      { sleutel: "company_name", naam: "Bedrijfsnaam", soort: "tekst", uitleg: "Company name" },
      { sleutel: "period_start", naam: "Periode van", soort: "tekst", uitleg: "Period start date (ISO 8601)" },
      { sleutel: "period_end", naam: "Periode tot", soort: "tekst", uitleg: "Period end date (ISO 8601)" },
      { sleutel: "revenue", naam: "Omzet", soort: "bedrag", uitleg: "Total revenue (omzet) in EUR" },
      { sleutel: "operating_profit", naam: "Bedrijfsresultaat (EBIT)", soort: "bedrag", uitleg: "Operating profit (EBIT) in EUR" },
      { sleutel: "ebitda", naam: "EBITDA", soort: "bedrag", uitleg: "EBITDA in EUR (if stated)" },
      { sleutel: "interest_expenses", naam: "Rentelasten", soort: "bedrag", uitleg: "Interest expenses in EUR" },
      { sleutel: "net_profit", naam: "Nettowinst", soort: "bedrag", uitleg: "Net profit after tax in EUR" },
    ],
  },
  {
    sleutel: "interim_figures", naam: "Tussentijdse cijfers", volgorde: 22,
    uitleg: "Interim figures (tussentijdse cijfers)",
    velden: [
      { sleutel: "company_name", naam: "Bedrijfsnaam", soort: "tekst", uitleg: "Company name" },
      { sleutel: "period", naam: "Periode", soort: "tekst", uitleg: "Reporting period (e.g. 'Q3 2024' or 'jan-sep 2024')" },
      { sleutel: "period_end_date", naam: "Einddatum periode", soort: "tekst", uitleg: "Period end date (ISO 8601)" },
      { sleutel: "revenue", naam: "Omzet", soort: "bedrag", uitleg: "Revenue year-to-date (omzet) in EUR" },
      { sleutel: "operating_profit", naam: "Bedrijfsresultaat (EBIT)", soort: "bedrag", uitleg: "Operating result (bedrijfsresultaat) in EUR" },
      { sleutel: "net_result", naam: "Nettoresultaat", soort: "bedrag", uitleg: "Net result for the period in EUR" },
      { sleutel: "total_equity", naam: "Eigen vermogen", soort: "bedrag", uitleg: "Equity at period end (eigen vermogen) in EUR" },
      { sleutel: "cash_and_equivalents", naam: "Liquide middelen", soort: "bedrag", uitleg: "Cash at period end (liquide middelen) in EUR" },
    ],
  },
  {
    sleutel: "financial_forecast", naam: "Prognose / begroting", volgorde: 30,
    uitleg: "Forecast or budget (prognose / exploitatie- of liquiditeitsbegroting)",
    velden: [
      { sleutel: "company_name", naam: "Bedrijfsnaam", soort: "tekst", uitleg: "Company name" },
      { sleutel: "forecast_period", naam: "Prognoseperiode", soort: "tekst", uitleg: "Period covered by the forecast (e.g. '2025-2027')" },
      { sleutel: "projected_revenue", naam: "Geprognosticeerde omzet", soort: "bedrag", uitleg: "Projected annual revenue (geprognosticeerde omzet) in EUR" },
      { sleutel: "projected_result", naam: "Geprognosticeerd resultaat", soort: "bedrag", uitleg: "Projected annual result in EUR" },
      { sleutel: "projected_cashflow", naam: "Geprognosticeerde kasstroom", soort: "bedrag", uitleg: "Projected annual operating cashflow in EUR" },
      { sleutel: "key_assumptions", naam: "Belangrijkste aannames", soort: "tekst", uitleg: "Key assumptions underpinning the forecast (uitgangspunten)" },
    ],
  },
  {
    sleutel: "accountant_statement", naam: "Accountantsverklaring", volgorde: 32,
    uitleg: "Accountant's report (samenstellings-/beoordelings-/controleverklaring)",
    velden: [
      { sleutel: "company_name", naam: "Bedrijfsnaam", soort: "tekst", uitleg: "Company the report concerns" },
      { sleutel: "accountant_firm", naam: "Accountantskantoor", soort: "tekst", uitleg: "Accountancy firm / accountant name" },
      { sleutel: "statement_type", naam: "Type opgave", soort: "tekst", uitleg: "Type: samenstellingsverklaring, beoordelingsverklaring or controleverklaring" },
      { sleutel: "fiscal_year", naam: "Boekjaar", soort: "tekst", uitleg: "Fiscal year covered" },
      { sleutel: "date_issued", naam: "Afgiftedatum", soort: "tekst", uitleg: "Date of the report (ISO 8601)" },
      { sleutel: "conclusion", naam: "Conclusie", soort: "tekst", uitleg: "Opinion/conclusion (strekking/oordeel), e.g. goedkeurend / met beperking" },
    ],
  },
  {
    sleutel: "general_ledger", naam: "Grootboek / kolommenbalans", volgorde: 33,
    uitleg: "General ledger or trial balance (grootboek / kolommenbalans)",
    velden: [
      { sleutel: "company_name", naam: "Bedrijfsnaam", soort: "tekst", uitleg: "Company name" },
      { sleutel: "period", naam: "Periode", soort: "tekst", uitleg: "Period covered" },
      { sleutel: "total_debit", naam: "Totaal af", soort: "bedrag", uitleg: "Total debit (totaal debet) in EUR" },
      { sleutel: "total_credit", naam: "Totaal bij", soort: "bedrag", uitleg: "Total credit (totaal credit) in EUR" },
      { sleutel: "result", naam: "Resultaat", soort: "bedrag", uitleg: "Result shown (resultaat) in EUR" },
      { sleutel: "notable_accounts", naam: "Opvallende posten", soort: "tekst", uitleg: "Notable ledger accounts and balances worth flagging" },
    ],
  },
  {
    sleutel: "bank_statement", naam: "Bankafschrift", volgorde: 34,
    uitleg: "Bank statement (bankafschrift)",
    velden: [
      { sleutel: "account_holder", naam: "Rekeninghouder", soort: "tekst", uitleg: "Name of account holder" },
      { sleutel: "bank_name", naam: "Bank", soort: "tekst", uitleg: "Name of the bank" },
      { sleutel: "period_start", naam: "Periode van", soort: "tekst", uitleg: "Statement period start (ISO 8601)" },
      { sleutel: "period_end", naam: "Periode tot", soort: "tekst", uitleg: "Statement period end (ISO 8601)" },
      { sleutel: "opening_balance", naam: "Beginsaldo", soort: "bedrag", uitleg: "Opening balance in EUR" },
      { sleutel: "closing_balance", naam: "Eindsaldo", soort: "bedrag", uitleg: "Closing balance in EUR" },
      { sleutel: "average_monthly_income", naam: "Gem. maandinkomen", soort: "bedrag", uitleg: "Average monthly income in EUR" },
      { sleutel: "average_monthly_expenses", naam: "Gem. maandlasten", soort: "bedrag", uitleg: "Average monthly expenses in EUR" },
      { sleutel: "notable_transactions", naam: "Opvallende transacties", soort: "tekst", uitleg: "Any large or unusual transactions" },
    ],
  },
  {
    sleutel: "bkr_overview", naam: "BKR-overzicht", volgorde: 51,
    uitleg: "Credit registry overview (BKR-overzicht)",
    velden: [
      { sleutel: "person_name", naam: "Naam", soort: "tekst", uitleg: "Registered person's name" },
      { sleutel: "total_registered_credit", naam: "Totaal geregistreerd krediet", soort: "bedrag", uitleg: "Total registered credit limit/amount in EUR" },
      { sleutel: "total_outstanding", naam: "Totaal uitstaand", soort: "bedrag", uitleg: "Total outstanding balance across registrations in EUR" },
      { sleutel: "number_of_registrations", naam: "Aantal registraties", soort: "getal", uitleg: "Number of credit registrations" },
      { sleutel: "has_arrears", naam: "Achterstanden aanwezig", soort: "ja_nee", uitleg: "Whether any arrears/negative codes (achterstandscoderingen) are present" },
      { sleutel: "arrears_codes", naam: "Achterstandscoderingen", soort: "tekst", uitleg: "Any A/H/1-5 codes present (achterstandscodering)" },
      { sleutel: "notes", naam: "Opmerkingen", soort: "tekst", uitleg: "Other notable registrations (e.g. credit cards, BKR-toetsing remarks)" },
    ],
  },
  {
    sleutel: "debt_overview", naam: "Overzicht lopende leningen", volgorde: 50,
    uitleg: "Overview of existing loans/leases (overzicht lopende leningen/leases)",
    velden: [
      { sleutel: "lender_name", naam: "Geldverstrekker", soort: "tekst", uitleg: "Lender / creditor name (verstrekker)" },
      { sleutel: "loan_type", naam: "Type lening", soort: "tekst", uitleg: "Type (hypotheek, lease, zakelijk krediet, persoonlijke lening, etc.)" },
      { sleutel: "original_amount", naam: "Oorspronkelijke hoofdsom", soort: "bedrag", uitleg: "Original principal (oorspronkelijke hoofdsom) in EUR" },
      { sleutel: "outstanding_balance", naam: "Restschuld", soort: "bedrag", uitleg: "Current outstanding balance (restschuld) in EUR" },
      { sleutel: "monthly_payment", naam: "Maandlast", soort: "bedrag", uitleg: "Monthly payment (maandlast) in EUR" },
      { sleutel: "interest_rate", naam: "Rentepercentage", soort: "procent", uitleg: "Interest rate (rentepercentage) in percent" },
      { sleutel: "remaining_term_months", naam: "Resterende looptijd (mnd)", soort: "getal", uitleg: "Remaining term in months (resterende looptijd)" },
      { sleutel: "collateral", naam: "Onderpand", soort: "tekst", uitleg: "Collateral securing the debt (onderpand), if any" },
    ],
  },
  {
    sleutel: "tax_debt_arrangement", naam: "Belastingschuld / betalingsregeling", volgorde: 52,
    uitleg: "Tax debt or payment arrangement (belastingschuld / betalingsregeling)",
    velden: [
      { sleutel: "debtor_name", naam: "Schuldenaar", soort: "tekst", uitleg: "Debtor (person or company)" },
      { sleutel: "tax_authority", naam: "Belastingautoriteit", soort: "tekst", uitleg: "Authority (usually Belastingdienst)" },
      { sleutel: "tax_types", naam: "Soort belasting", soort: "tekst", uitleg: "Tax types involved (IB, Vpb, btw, loonheffing)" },
      { sleutel: "total_debt", naam: "Totale schuld", soort: "bedrag", uitleg: "Total outstanding tax debt in EUR" },
      { sleutel: "arrangement_monthly", naam: "Maandtermijn regeling", soort: "bedrag", uitleg: "Monthly amount under the payment arrangement (betalingsregeling) in EUR" },
      { sleutel: "arrangement_end_date", naam: "Einddatum regeling", soort: "tekst", uitleg: "End date of the arrangement (ISO 8601)" },
      { sleutel: "status", naam: "Status", soort: "tekst", uitleg: "Status (lopend, in verzuim, afgelost)" },
    ],
  },
  {
    sleutel: "kadaster_eigendom", naam: "Eigendomsinformatie Kadaster", volgorde: 36,
    uitleg: "Eigendomsinformatie issued by the Dutch Kadaster itself (\"Kadastraal bericht eigendom\", \"Eigendomsinformatie\"): the owners of one kadastraal object, its kadastrale aanduiding and koopsom",
    velden: [
      { sleutel: "cadastral_designation", naam: "Kadastrale aanduiding", soort: "tekst", uitleg: "Kadastrale aanduiding as printed (gemeente, sectie, nummer, and the index of an apartment right)" },
      { sleutel: "property_address", naam: "Adres object", soort: "tekst", uitleg: "Address of the object as printed (locatie)" },
      { sleutel: "surface_area", naam: "Oppervlakte", soort: "getal", uitleg: "Size of the parcel in m2 (grootte)" },
      { sleutel: "property_use", naam: "Gebruik", soort: "tekst", uitleg: "What the Kadaster says the object is used for (omschrijving, for example Wonen)" },
      { sleutel: "purchase_price", naam: "Koopsom", soort: "bedrag", uitleg: "Koopsom in euros" },
      { sleutel: "purchase_year", naam: "Jaar koopsom", soort: "getal", uitleg: "Year of the koopsom" },
      { sleutel: "owners", naam: "Eigenaren", soort: "lijst", uitleg: "Every gerechtigde of the object", velden: [
        { sleutel: "name", naam: "Naam", soort: "tekst", uitleg: "Name of the person or company, as printed" },
        { sleutel: "right", naam: "Recht", soort: "tekst", uitleg: "The right (eigendom, erfpacht, opstal, vruchtgebruik)" },
        { sleutel: "share", naam: "Aandeel", soort: "tekst", uitleg: "Share when stated, for example 1/2" },
    ] },
      { sleutel: "acquisition_deeds", naam: "Verkregen bij akte", soort: "lijst", uitleg: "The deed(s) the right was acquired by (\"afkomstig uit stuk\")", velden: [
        { sleutel: "register", naam: "Register", soort: "tekst", uitleg: "Hyp4 or Hyp3" },
        { sleutel: "deel_nummer", naam: "Deel en nummer", soort: "tekst", uitleg: "Deel and nummer as printed, for example 12345/67" },
        { sleutel: "date", naam: "Datum", soort: "tekst", uitleg: "Date of the deed (ISO 8601)" },
    ] },
      { sleutel: "encumbrances", naam: "Lasten/beperkingen", soort: "tekst", uitleg: "Aantekeningen and beperkingen on the object: publiekrechtelijke beperkingen, erfdienstbaarheden, erfpacht. Null when the document names none." },
      { sleutel: "reference_date", naam: "Peildatum", soort: "tekst", uitleg: "Date of the document (ISO 8601)" },
    ],
  },
  {
    sleutel: "kadaster_hypotheek", naam: "Hypotheekinformatie Kadaster", volgorde: 37,
    uitleg: "Hypotheekinformatie issued by the Dutch Kadaster itself (\"Hypothecair bericht object\", \"Hypotheekinformatie\"): the mortgages and beslagen registered on one kadastraal object",
    velden: [
      { sleutel: "cadastral_designation", naam: "Kadastrale aanduiding", soort: "tekst", uitleg: "Kadastrale aanduiding as printed (gemeente, sectie, nummer, and the index of an apartment right)" },
      { sleutel: "property_address", naam: "Adres object", soort: "tekst", uitleg: "Address of the object as printed" },
      { sleutel: "mortgages", naam: "Hypotheken", soort: "lijst", uitleg: "Every registered mortgage. Empty list when the document says there are none.", velden: [
        { sleutel: "lender", naam: "Hypotheekhouder", soort: "tekst", uitleg: "Hypotheekhouder as printed" },
        { sleutel: "amount", naam: "Bedrag", soort: "bedrag", uitleg: "Registered amount in euros (bedrag van de inschrijving)" },
        { sleutel: "date", naam: "Datum", soort: "tekst", uitleg: "Date of registration (ISO 8601)" },
        { sleutel: "deed", naam: "Akte", soort: "tekst", uitleg: "The stuk: Hyp3 deel/nummer as printed" },
        { sleutel: "right", naam: "Rust op", soort: "tekst", uitleg: "The right the mortgage rests on (betrokken recht): Eigendom, Erfpacht" },
        { sleutel: "also_on", naam: "Ook gevestigd op", soort: "tekst", uitleg: "Other kadastrale objecten under the same mortgage (overig betrokken object), as printed" },
    ] },
      { sleutel: "attachments", naam: "Beslagen", soort: "lijst", uitleg: "Every registered beslag. Empty list when the document says there are none.", velden: [
        { sleutel: "claimant", naam: "Beslaglegger", soort: "tekst", uitleg: "Beslaglegger as printed" },
        { sleutel: "amount", naam: "Bedrag", soort: "bedrag", uitleg: "Amount in euros when stated" },
        { sleutel: "date", naam: "Datum", soort: "tekst", uitleg: "Date (ISO 8601)" },
        { sleutel: "deed", naam: "Akte", soort: "tekst", uitleg: "The stuk: Hyp3 deel/nummer as printed" },
    ] },
      { sleutel: "reference_date", naam: "Peildatum", soort: "tekst", uitleg: "Date of the document (ISO 8601)" },
    ],
  },
  {
    sleutel: "akte_levering", naam: "Akte van levering", volgorde: 38,
    uitleg: "Notarial deed of transfer of a property (akte van levering, transportakte), usually a copy from the public registers of the Kadaster (Hyp4)",
    velden: [
      { sleutel: "property_descriptions", naam: "Omschrijving registergoed", soort: "lijst", uitleg: "Every registergoed the deed transfers", velden: [
        { sleutel: "description", naam: "Omschrijving", soort: "letterlijk", uitleg: "The description of the registergoed, COPIED LITERALLY, word for word and in the same order: from the kind of property (for example \"het woonhuis met ondergrond en tuin\") through \"plaatselijk bekend ...\" and \"kadastraal bekend gemeente ..., sectie ..., nummer ...\" up to and including the size (\"groot ...\", with the size between brackets when the deed has it). Do not shorten, reorder, correct or modernise it." },
        { sleutel: "cadastral_designation", naam: "Kadastrale aanduiding", soort: "tekst", uitleg: "Gemeente, sectie and nummer of this registergoed" },
    ] },
      { sleutel: "buyer_name", naam: "Koper", soort: "tekst", uitleg: "Koper / verkrijger" },
      { sleutel: "seller_name", naam: "Verkoper", soort: "tekst", uitleg: "Verkoper / vervreemder" },
      { sleutel: "purchase_price", naam: "Koopsom", soort: "bedrag", uitleg: "Koopsom in euros" },
      { sleutel: "date_executed", naam: "Datum akte", soort: "tekst", uitleg: "Date the deed was executed (ISO 8601)" },
      { sleutel: "notary", naam: "Notaris", soort: "tekst", uitleg: "Notary and place of office" },
      { sleutel: "deed_reference", naam: "Deel en nummer", soort: "tekst", uitleg: "Deel and nummer of the registration when printed on the copy, for example Hyp4 12345/67" },
    ],
  },
  {
    sleutel: "property_appraisal", naam: "Taxatierapport", volgorde: 40,
    uitleg: "Property appraisal/valuation report (taxatierapport)",
    velden: [
      { sleutel: "property_address", naam: "Adres object", soort: "tekst", uitleg: "Full address of the property" },
      { sleutel: "property_type", naam: "Type object", soort: "tekst", uitleg: "Type: residential, commercial, mixed, land" },
      { sleutel: "market_value", naam: "Marktwaarde", soort: "bedrag", uitleg: "Market value (marktwaarde) in EUR" },
      { sleutel: "forced_sale_value", naam: "Executiewaarde", soort: "bedrag", uitleg: "Forced sale value (executiewaarde) in EUR" },
      { sleutel: "rental_value", naam: "Huurwaarde (p/j)", soort: "bedrag", uitleg: "Annual rental value in EUR" },
      { sleutel: "appraisal_date", naam: "Taxatiedatum", soort: "tekst", uitleg: "Date of appraisal (ISO 8601)" },
    ],
  },
  {
    sleutel: "purchase_agreement", naam: "Koopovereenkomst", volgorde: 42,
    uitleg: "Purchase agreement (koopovereenkomst)",
    velden: [
      { sleutel: "property_address", naam: "Adres object", soort: "tekst", uitleg: "Address of the property" },
      { sleutel: "buyer_name", naam: "Koper", soort: "tekst", uitleg: "Buyer (koper)" },
      { sleutel: "seller_name", naam: "Verkoper", soort: "tekst", uitleg: "Seller (verkoper)" },
      { sleutel: "purchase_price", naam: "Koopsom", soort: "bedrag", uitleg: "Purchase price (koopsom) in EUR" },
      { sleutel: "transfer_date", naam: "Datum levering", soort: "tekst", uitleg: "Date of legal transfer (datum levering, ISO 8601)" },
      { sleutel: "resolutive_conditions", naam: "Ontbindende voorwaarden", soort: "tekst", uitleg: "Resolutive conditions (ontbindende voorwaarden), e.g. financing reservation" },
    ],
  },
  {
    sleutel: "ownership_proof", naam: "Eigendomsbewijs / kadaster", volgorde: 44,
    uitleg: "Other proof of ownership (eigendomsbewijs) that is not issued by the Kadaster itself and is not a deed of transfer",
    velden: [
      { sleutel: "property_address", naam: "Adres object", soort: "tekst", uitleg: "Address of the property" },
      { sleutel: "cadastral_designation", naam: "Kadastrale aanduiding", soort: "tekst", uitleg: "Cadastral designation (kadastrale aanduiding: gemeente, sectie, nummer)" },
      { sleutel: "owner_name", naam: "Eigenaar", soort: "tekst", uitleg: "Registered owner (eigenaar)" },
      { sleutel: "acquisition_date", naam: "Aankoopdatum", soort: "tekst", uitleg: "Date of acquisition (ISO 8601)" },
      { sleutel: "registered_mortgages", naam: "Geregistreerde hypotheken", soort: "tekst", uitleg: "Registered mortgages (hypothecaire inschrijvingen) with rank/amount" },
      { sleutel: "encumbrances", naam: "Lasten/beperkingen", soort: "tekst", uitleg: "Attachments/easements (beslagen, erfdienstbaarheden)" },
      { sleutel: "surface_area", naam: "Oppervlakte", soort: "getal", uitleg: "Plot surface area in m2 (perceeloppervlakte)" },
    ],
  },
  {
    sleutel: "woz_assessment", naam: "WOZ-beschikking", volgorde: 45,
    uitleg: "WOZ assessment (WOZ-beschikking)",
    velden: [
      { sleutel: "property_address", naam: "Adres object", soort: "tekst", uitleg: "Address of the property" },
      { sleutel: "woz_value", naam: "WOZ-waarde", soort: "bedrag", uitleg: "WOZ value (WOZ-waarde) in EUR" },
      { sleutel: "reference_date", naam: "Peildatum", soort: "tekst", uitleg: "Valuation reference date (waardepeildatum, ISO 8601)" },
      { sleutel: "tax_year", naam: "Belastingjaar", soort: "tekst", uitleg: "Tax year the assessment applies to" },
      { sleutel: "municipality", naam: "Gemeente", soort: "tekst", uitleg: "Issuing municipality (gemeente)" },
    ],
  },
  {
    sleutel: "rental_agreement", naam: "Huurovereenkomst", volgorde: 43,
    uitleg: "Rental agreement or rent roll (huurovereenkomst / huurlijst)",
    velden: [
      { sleutel: "property_address", naam: "Adres object", soort: "tekst", uitleg: "Address of the rented object" },
      { sleutel: "landlord_name", naam: "Verhuurder", soort: "tekst", uitleg: "Landlord (verhuurder)" },
      { sleutel: "tenant_name", naam: "Huurder", soort: "tekst", uitleg: "Tenant (huurder)" },
      { sleutel: "monthly_rent", naam: "Maandhuur", soort: "bedrag", uitleg: "Monthly rent (maandhuur) in EUR" },
      { sleutel: "lease_start_date", naam: "Ingangsdatum huur", soort: "tekst", uitleg: "Lease start date (ISO 8601)" },
      { sleutel: "lease_end_date", naam: "Einddatum huur", soort: "tekst", uitleg: "Lease end date or minimum term end (ISO 8601)" },
    ],
  },
  {
    sleutel: "loan_agreement", naam: "Leningsovereenkomst / hypotheekakte", volgorde: 41,
    uitleg: "An existing loan or mortgage: the agreement/deed OR a lender's yearly statement/overview (leningsovereenkomst, hypotheekakte, hypotheekafschrift, jaaropgave/jaaroverzicht hypothecaire lening). Typically shows a loan number, original sum, outstanding balance (restschuld) and interest. A \"jaaropgave\" about a HYPOTHEEK/LENING belongs here, NOT under annual_income_statement.",
    velden: [
      { sleutel: "lender_name", naam: "Geldverstrekker", soort: "tekst", uitleg: "Lender (geldverstrekker)" },
      { sleutel: "borrower_name", naam: "Geldnemer", soort: "tekst", uitleg: "Borrower (geldnemer)" },
      { sleutel: "original_amount", naam: "Oorspronkelijke hoofdsom", soort: "bedrag", uitleg: "Original principal (hoofdsom) in EUR" },
      { sleutel: "outstanding_balance", naam: "Restschuld", soort: "bedrag", uitleg: "Current outstanding balance (restschuld) in EUR" },
      { sleutel: "interest_rate", naam: "Rentepercentage", soort: "procent", uitleg: "Interest rate (rente) in percent" },
      { sleutel: "start_date", naam: "Startdatum", soort: "tekst", uitleg: "Start date (ISO 8601)" },
      { sleutel: "end_date", naam: "Einddatum", soort: "tekst", uitleg: "Maturity/end date (ISO 8601)" },
      { sleutel: "collateral", naam: "Onderpand", soort: "tekst", uitleg: "Collateral / secured property (onderpand)" },
      { sleutel: "mortgage_rank", naam: "Hypotheekrang", soort: "tekst", uitleg: "Mortgage rank (rang van de hypotheek, e.g. 1e/2e)" },
    ],
  },
  {
    sleutel: "energy_label", naam: "Energielabel", volgorde: 48,
    uitleg: "Energy label (energielabel)",
    velden: [
      { sleutel: "property_address", naam: "Adres object", soort: "tekst", uitleg: "Address of the property" },
      { sleutel: "energy_label", naam: "Energielabel", soort: "tekst", uitleg: "Energy label class (A++++ t/m G)" },
      { sleutel: "energy_index", naam: "Energie-index", soort: "getal", uitleg: "Energy index / primary energy use if stated" },
      { sleutel: "registration_date", naam: "Registratiedatum", soort: "tekst", uitleg: "Registration date (ISO 8601)" },
      { sleutel: "valid_until", naam: "Geldig tot", soort: "tekst", uitleg: "Valid until date (geldig tot, ISO 8601)" },
    ],
  },
  {
    sleutel: "deed_of_division", naam: "Splitsingsakte", volgorde: 46,
    uitleg: "Deed of division (splitsingsakte)",
    velden: [
      { sleutel: "property_address", naam: "Adres object", soort: "tekst", uitleg: "Address of the building being divided" },
      { sleutel: "number_of_units", naam: "Aantal eenheden", soort: "getal", uitleg: "Number of apartment rights (appartementsrechten)" },
      { sleutel: "apartment_right", naam: "Appartementsrecht", soort: "tekst", uitleg: "Apartment right index number(s) (indexnummer)" },
      { sleutel: "share_in_community", naam: "Aandeel in gemeenschap", soort: "tekst", uitleg: "Share in the community (breukdeel)" },
      { sleutel: "vve_name", naam: "Naam VvE", soort: "tekst", uitleg: "Owners' association name (VvE)" },
      { sleutel: "date_executed", naam: "Datum akte", soort: "tekst", uitleg: "Date the deed was executed (ISO 8601)" },
    ],
  },
  {
    sleutel: "vve_documents", naam: "VvE-stukken", volgorde: 47,
    uitleg: "Owners' association documents (VvE-stukken / MJOP)",
    velden: [
      { sleutel: "vve_name", naam: "Naam VvE", soort: "tekst", uitleg: "Owners' association name (VvE)" },
      { sleutel: "property_address", naam: "Adres object", soort: "tekst", uitleg: "Address / building the VvE concerns" },
      { sleutel: "monthly_contribution", naam: "Maandelijkse bijdrage", soort: "bedrag", uitleg: "Monthly VvE contribution (servicekosten/VvE-bijdrage) in EUR" },
      { sleutel: "reserve_fund", naam: "Reservefonds", soort: "bedrag", uitleg: "Reserve fund balance (reservefonds) in EUR" },
      { sleutel: "mjop_present", naam: "MJOP aanwezig", soort: "ja_nee", uitleg: "Whether a long-term maintenance plan (MJOP) is present" },
      { sleutel: "number_of_units", naam: "Aantal eenheden", soort: "getal", uitleg: "Number of units in the association" },
    ],
  },
  {
    sleutel: "kvk_extract", naam: "Uittreksel KvK", volgorde: 12,
    uitleg: "Chamber of Commerce extract (KvK-uittreksel)",
    velden: [
      { sleutel: "kvk_number", naam: "KvK-nummer", soort: "tekst", uitleg: "KvK number (8 digits)" },
      { sleutel: "company_name", naam: "Bedrijfsnaam", soort: "tekst", uitleg: "Statutory company name" },
      { sleutel: "legal_form", naam: "Rechtsvorm", soort: "tekst", uitleg: "Legal form: BV, VOF, Eenmanszaak, etc." },
      { sleutel: "date_of_establishment", naam: "Oprichtingsdatum", soort: "tekst", uitleg: "Date of establishment (ISO 8601)" },
      { sleutel: "registered_address", naam: "Gevestigd adres", soort: "tekst", uitleg: "Full registered address" },
      { sleutel: "directors", naam: "Bestuurder(s)", soort: "tekst", uitleg: "Names of directors / bestuurders" },
      { sleutel: "status", naam: "Status", soort: "tekst", uitleg: "Active, dissolved, etc." },
      { sleutel: "authorized_signatories", naam: "Tekenbevoegdheid", soort: "tekst", uitleg: "Who can sign on behalf of company" },
    ],
  },
  {
    sleutel: "articles_of_association", naam: "Statuten", volgorde: 14,
    uitleg: "Articles of association (statuten)",
    velden: [
      { sleutel: "company_name", naam: "Bedrijfsnaam", soort: "tekst", uitleg: "Company name" },
      { sleutel: "legal_form", naam: "Rechtsvorm", soort: "tekst", uitleg: "Legal form (rechtsvorm, e.g. B.V., N.V.)" },
      { sleutel: "statutory_seat", naam: "Statutaire zetel", soort: "tekst", uitleg: "Statutory seat (statutaire zetel)" },
      { sleutel: "issued_share_capital", naam: "Geplaatst kapitaal", soort: "bedrag", uitleg: "Issued share capital (geplaatst kapitaal) in EUR" },
      { sleutel: "board_authority", naam: "Vertegenwoordigingsbevoegdheid", soort: "tekst", uitleg: "Board representation/authority rules (vertegenwoordigingsbevoegdheid)" },
      { sleutel: "date_executed", naam: "Datum akte", soort: "tekst", uitleg: "Date of (latest) deed (ISO 8601)" },
    ],
  },
  {
    sleutel: "shareholder_register", naam: "Aandeelhoudersregister", volgorde: 15,
    uitleg: "Shareholder register or org chart (aandeelhoudersregister / organogram)",
    velden: [
      { sleutel: "company_name", naam: "Bedrijfsnaam", soort: "tekst", uitleg: "Company name" },
      { sleutel: "shareholders", naam: "Aandeelhouders", soort: "tekst", uitleg: "Shareholders with their percentages (naam + percentage)" },
      { sleutel: "total_shares", naam: "Totaal aandelen", soort: "getal", uitleg: "Total number of shares issued" },
      { sleutel: "ultimate_parent", naam: "Uiteindelijke moeder", soort: "tekst", uitleg: "Ultimate parent / holding (uiteindelijke moedermaatschappij)" },
      { sleutel: "structure_notes", naam: "Structuur", soort: "tekst", uitleg: "Notes on group structure (holding/werkmaatschappij)" },
    ],
  },
  {
    sleutel: "ubo_statement", naam: "UBO-verklaring", volgorde: 13,
    uitleg: "UBO statement (UBO-verklaring)",
    velden: [
      { sleutel: "company_name", naam: "Bedrijfsnaam", soort: "tekst", uitleg: "Company name" },
      { sleutel: "ubo_names", naam: "UBO('s)", soort: "tekst", uitleg: "Name(s) of the ultimate beneficial owner(s)" },
      { sleutel: "ubo_ownership_pct", naam: "Belang UBO (%)", soort: "procent", uitleg: "Ownership/interest percentage of the UBO(s)" },
      { sleutel: "nature_of_interest", naam: "Aard van het belang", soort: "tekst", uitleg: "Nature of the interest (aard van het belang: eigendom/stemrecht)" },
      { sleutel: "date", naam: "Datum", soort: "tekst", uitleg: "Date of the statement (ISO 8601)" },
    ],
  },
  {
    sleutel: "business_plan", naam: "Ondernemingsplan", volgorde: 31,
    uitleg: "Business plan (ondernemingsplan)",
    velden: [
      { sleutel: "company_name", naam: "Bedrijfsnaam", soort: "tekst", uitleg: "Company / initiative name" },
      { sleutel: "summary", naam: "Samenvatting", soort: "tekst", uitleg: "Executive summary of the plan" },
      { sleutel: "financing_need", naam: "Financieringsbehoefte", soort: "bedrag", uitleg: "Financing need (financieringsbehoefte) in EUR" },
      { sleutel: "use_of_funds", naam: "Besteding", soort: "tekst", uitleg: "Intended use of the funds (besteding)" },
      { sleutel: "revenue_projection", naam: "Omzetprognose", soort: "bedrag", uitleg: "Projected annual revenue (omzetprognose) in EUR" },
    ],
  },
  {
    sleutel: "pension_overview", naam: "Pensioenoverzicht", volgorde: 61,
    uitleg: "Pension overview (pensioenoverzicht / UPO)",
    velden: [
      { sleutel: "person_name", naam: "Naam", soort: "tekst", uitleg: "Person the overview concerns" },
      { sleutel: "pension_provider", naam: "Pensioenuitvoerder", soort: "tekst", uitleg: "Pension provider (pensioenuitvoerder)" },
      { sleutel: "accrued_pension_annual", naam: "Opgebouwd pensioen (p/j)", soort: "bedrag", uitleg: "Accrued annual pension to date (opgebouwd pensioen per jaar) in EUR" },
      { sleutel: "projected_pension_annual", naam: "Verwacht pensioen (p/j)", soort: "bedrag", uitleg: "Projected annual pension at retirement (te bereiken) in EUR" },
      { sleutel: "partner_pension_annual", naam: "Partnerpensioen (p/j)", soort: "bedrag", uitleg: "Partner pension (partnerpensioen) per year in EUR" },
      { sleutel: "retirement_age", naam: "Pensioenleeftijd", soort: "getal", uitleg: "Retirement age (pensioenleeftijd / AOW-leeftijd)" },
      { sleutel: "reference_date", naam: "Peildatum", soort: "tekst", uitleg: "Reference date of the overview (ISO 8601)" },
    ],
  },
  {
    sleutel: "insurance_policy", naam: "Verzekeringspolis", volgorde: 62,
    uitleg: "Insurance policy (verzekeringspolis, ORV/AOV)",
    velden: [
      { sleutel: "policy_holder", naam: "Verzekeringnemer", soort: "tekst", uitleg: "Policy holder (verzekeringnemer)" },
      { sleutel: "insurer", naam: "Verzekeraar", soort: "tekst", uitleg: "Insurer (verzekeraar)" },
      { sleutel: "policy_type", naam: "Type polis", soort: "tekst", uitleg: "Type (overlijdensrisico/ORV, arbeidsongeschiktheid/AOV, opstal, etc.)" },
      { sleutel: "insured_amount", naam: "Verzekerd bedrag", soort: "bedrag", uitleg: "Insured sum (verzekerd bedrag) in EUR" },
      { sleutel: "premium", naam: "Premie", soort: "bedrag", uitleg: "Premium (premie) in EUR; note period in premium_period" },
      { sleutel: "premium_period", naam: "Premieperiode", soort: "tekst", uitleg: "Premium period (per maand/jaar)" },
      { sleutel: "beneficiary", naam: "Begunstigde", soort: "tekst", uitleg: "Beneficiary (begunstigde), e.g. pledged to lender" },
      { sleutel: "start_date", naam: "Startdatum", soort: "tekst", uitleg: "Start date (ISO 8601)" },
      { sleutel: "end_date", naam: "Einddatum", soort: "tekst", uitleg: "End date (ISO 8601)" },
    ],
  },
  {
    sleutel: "financing_proposal", naam: "Financieringsopzet", volgorde: 60,
    uitleg: "Financing proposal/structure (financieringsopzet / offerte)",
    velden: [
      { sleutel: "total_investment", naam: "Totale investering", soort: "bedrag", uitleg: "Total investment / cost (totale investering) in EUR" },
      { sleutel: "own_contribution", naam: "Eigen inbreng", soort: "bedrag", uitleg: "Own contribution (eigen inbreng) in EUR" },
      { sleutel: "requested_financing", naam: "Gevraagde financiering", soort: "bedrag", uitleg: "Requested financing (gevraagde financiering) in EUR" },
      { sleutel: "other_financing", naam: "Overige financiering", soort: "bedrag", uitleg: "Other/co-financing (overige financiering) in EUR" },
      { sleutel: "purpose", naam: "Doel", soort: "tekst", uitleg: "Purpose of the financing (doel)" },
      { sleutel: "object_description", naam: "Omschrijving object", soort: "tekst", uitleg: "Object being financed (object/onderpand)" },
    ],
  },
  {
    sleutel: "kadastrale_kaart", naam: "Kadastrale kaart", volgorde: 95,
    uitleg: "Kadastrale kaart: a map drawing of parcels issued by the Kadaster",
    velden: [
    ],
  },
  // Two kinds that came out of the real dossiers (2026-12-10): they are in
  // nearly every dossier and were taken for a loan agreement by the rules
  // (lib/stuk-herkennen.ts) as long as they had no kind of their own.
  {
    sleutel: "termsheet", naam: "Termsheet", volgorde: 88,
    uitleg: "Term sheet or indicative offer of a lender: the proposed terms of a loan, not the signed agreement",
    velden: [
    ],
  },
  {
    sleutel: "settlement_statement", naam: "Nota van afrekening", volgorde: 89,
    uitleg: "Nota van afrekening: the settlement statement of a civil-law notary for a transfer or a mortgage",
    velden: [
    ],
  },
  {
    sleutel: "application_summary", naam: "Aanvraagsamenvatting", volgorde: 90,
    uitleg: "Application form summary or intake form data (aanvraag-samenvatting)",
    velden: [
    ],
  },
  {
    sleutel: "privacy_policy", naam: "Privacyverklaring", volgorde: 90,
    uitleg: "Privacy policy, terms of service, or legal document",
    velden: [
    ],
  },
  {
    sleutel: "other", naam: "Overig document", volgorde: 90,
    uitleg: "None of the above",
    velden: [
    ],
  },
]

export const STUKSOORT: Record<string, Stuksoort> = Object.fromEntries(STUKSOORTEN.map((s) => [s.sleutel, s]))

/** The kind for a document nothing fits. */
export const OVERIG = "other"

// Values the model gives in a fixed English word, in Dutch for the screen.
const WAARDEN: Record<string, string> = {
  passport: "Paspoort",
  id_card: "Identiteitskaart",
  drivers_license: "Rijbewijs",
  residential: "Woning",
  commercial: "Bedrijfspand",
  mixed: "Gemengd gebruik",
  land: "Grond/perceel",
  aangifte_ib: "Aangifte inkomstenbelasting",
  aanslag_ib: "Aanslag inkomstenbelasting",
  aangifte_vpb: "Aangifte vennootschapsbelasting",
  aanslag_vpb: "Aanslag vennootschapsbelasting",
  vast: "Vast (onbepaalde tijd)",
  tijdelijk: "Tijdelijk (bepaalde tijd)",
}

export type Veldwaarde = string | number | boolean | Record<string, string | number | boolean | null>[] | null

const euro = (n: number) => `${n < 0 ? "-" : ""}\u20ac ${Math.abs(Math.round(n)).toLocaleString("nl-NL")}`
const datum = (s: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim())
  return m ? `${m[3]}-${m[2]}-${m[1]}` : s
}

/** One value as the screen and the pdf show it. An empty value is "". */
export function toonWaarde(veld: Veld, waarde: unknown): string {
  if (waarde === null || waarde === undefined || waarde === "") return ""
  if (typeof waarde === "boolean") return waarde ? "Ja" : "Nee"
  if (typeof waarde === "number") {
    if (veld.soort === "bedrag") return euro(waarde)
    if (veld.soort === "procent") return `${waarde.toLocaleString("nl-NL")} %`
    return Number.isInteger(waarde) && /year|jaar/i.test(veld.sleutel) ? String(waarde) : waarde.toLocaleString("nl-NL")
  }
  if (typeof waarde === "string") {
    const s = waarde.trim()
    return WAARDEN[s.toLowerCase()] ?? datum(s)
  }
  return ""
}

/** The entries of a list, each as one line: "Voorbeeldbank N.V., \u20ac 350.000, 12-03-2019". */
export function toonLijst(veld: Veld, waarde: unknown): string[] {
  if (!Array.isArray(waarde) || !veld.velden) return []
  const letterlijk = veld.velden.filter((v) => v.soort === "letterlijk")
  const rest = veld.velden.filter((v) => v.soort !== "letterlijk")
  return waarde
    .map((rij) => (rij && typeof rij === "object" ? (rij as Record<string, unknown>) : {}))
    .map((rij) => {
      if (letterlijk.length === 0) return veld.velden!.map((v) => toonWaarde(v, rij[v.sleutel])).filter(Boolean).join(", ")
      // Text that was copied word for word stands alone, so nothing is mistaken
      // for part of it; what else is known of the entry comes under it, named.
      const kopie = letterlijk.map((v) => toonWaarde(v, rij[v.sleutel])).filter(Boolean).join("\n")
      const erbij = rest.map((v) => [v.naam, toonWaarde(v, rij[v.sleutel])]).filter(([, w]) => w).map(([n, w]) => `${n}: ${w}`).join(", ")
      return [kopie, erbij ? `(${erbij})` : ""].filter(Boolean).join("\n")
    })
    .filter(Boolean)
}
