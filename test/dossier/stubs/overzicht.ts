// A made-up hypotheekinformatie of the Kadaster, in the lines the portal's own
// pdf reader gives for a real one (lib/kadaster-hypotheek.ts).
export interface TestHypotheek { stuk: string; dag: string; bedrag: string; houder: string; ookOp?: string }

export function overzicht(o: { aanduiding: string; locatie: string; plaats: string; hypotheken: TestHypotheek[]; extra?: string }): string {
  const kop = `BETREFT\n${o.aanduiding}\nUW REFERENTIE\nLP-voorbeeld\nGELEVERD OP\n07-12-2026 - 17:43\nPRODUCTIEORDERNUMMER\nS00000000001\nBESLAGEN\nVOLLEDIG GESIGNALEERD T/M\n07-12-2026 - 14:59\nHYPOTHEKEN\nVOLLEDIG GESIGNALEERD T/M\n07-12-2026 - 14:59\nHYPOTHEKEN\nVOLLEDIG BIJGEWERKT T/M\n07-12-2026 - 14:59\nBLAD\n1 van 1\n`
  const algemeen = `Hypotheekinformatie\nALGEMEEN\nKadastrale aanduiding ${o.aanduiding}\nKadastrale objectidentificatie: 000000123470000\nLocatie ${o.locatie}\n${o.plaats}\nLocatiegegevens zijn ontleend aan de Basisregistratie Adressen en Gebouwen\nBAG identificatie 0000010000000001\n`
  const delen = o.hypotheken.map((h) => `HYPOTHEEK\nBetrokken recht Eigendom\nAfkomstig uit stuk ${h.stuk}\nHypotheek\nIngeschreven op ${h.dag} om 13:42\nOndertekend op ${h.dag} om 11:05\nIngeschreven bedrag ${h.bedrag}\n${h.ookOp ? `Overig betrokken object ${h.ookOp}\n` : ""}Hypotheekhouder ${h.houder}\nAdres Bankplein 10\n1234 ZZ VOORBEELDSTAD\nStatutaire zetel VOORBEELDSTAD\nKvK-nummer 00000001 (Bron: Handelsregister)\nVoor de meest actuele naam, zetel en adres, raadpleeg het Handelsregister\nGekozen woonplaats Partijen kiezen woonplaats ten kantore van de bewaarder van deze akte.\n`).join("")
  return `${kop}${algemeen}${delen}${o.extra ?? ""}De bewaarder van het Kadaster verklaart dat deze informatie hetzelfde is als de informatie uit de Basisregistratie Kadaster.\nVoor het gebruik van deze gegevens gelden regels die staan in de Databankenwet (artikel 2, lid 1).\nHebt u hier vragen over? Neem contact op met onze klantenservice.\n`
}
