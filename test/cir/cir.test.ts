// Tests for the link with the Centraal Insolventieregister, against a stand-in
// for the service. Every name, date, number and court below is made up.
//
// Run from the repo root:
//   npx tsx test/cir/cir.test.ts
//
// The stand-in asks what the real WSE 3.0 service asks: WS-Addressing headers
// and a UsernameToken with nonce and timestamp. Without them it answers with
// the fault of the Rechtspraak, so a slip there fails here and not in
// production.
//
// The shape of the answers follows the service as public clients of it read
// it: a search returns a publicatieLijst with publicatieKenmerk elements, and
// getCase returns the case (inspubWebserviceInsolvente). What is guarded:
//
//   1. A hit is read as a hit: the list of marks is followed by getCase.
//   2. An answer this code does not recognise is an error with a reason. It is
//      never read as "no entry".
//   3. A company is searched on its KvK number, or on its name without one.
//   4. Running, ended and unknown are told apart, and unknown is not clean.
import { createServer } from "node:http"

const NS = "http://www.rechtspraak.nl/namespaces/cir01"
const NS_PUB = "http://www.rechtspraak.nl/namespaces/inspubber01"

const envelop = (inner: string) =>
  `<?xml version="1.0"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>${inner}</soap:Body></soap:Envelope>`

function soapFault(reden: string) {
  return envelop(`<soap:Fault><faultcode>q0:Security</faultcode><faultstring>${reden}
   at Microsoft.Web.Services3.Security.ReceiveSecurityFilter.ProcessMessage</faultstring></soap:Fault>`)
}

const lijst = (operation: string, kenmerken: string[]) =>
  envelop(`<${operation}Response xmlns="${NS}"><${operation}Result>` +
    (kenmerken.length
      ? `<publicatieLijst extractiedatum="2026-12-09T10:00:00" xmlns="${NS_PUB}">${kenmerken.map((k) => `<publicatieKenmerk>${k}</publicatieKenmerk>`).join("")}</publicatieLijst>`
      : `<publicatieLijst extractiedatum="2026-12-09T10:00:00" xmlns="${NS_PUB}" />`) +
    `</${operation}Result></${operation}Response>`)

interface Zaak { nummer: string; persoon: string; publicaties: [string, string][]; einde?: string; extra?: string }

const persoonBlok = `<persoon><rechtspersoonlijkheid>natuurlijk persoon</rechtspersoonlijkheid><voornaam>Bas</voornaam><voorletters>B.</voorletters><voorvoegsel>van der</voorvoegsel><achternaam>Meer</achternaam><geboortedatum>1975-04-12</geboortedatum><geboorteplaats>Voorbeeldstad</geboorteplaats></persoon>`
const bedrijfBlok = `<persoon><rechtspersoonlijkheid>rechtspersoon</rechtspersoonlijkheid><achternaam>Voorbeeld Vastgoed B.V.</achternaam><KvKNummer>12345678</KvKNummer><KvKPlaats>Voorbeeldstad</KvKPlaats></persoon>`

const zaakXml = (z: Zaak) =>
  envelop(`<getCaseResponse xmlns="${NS}"><getCaseResult><inspubWebserviceInsolvente xmlns="${NS_PUB}"><insolvente>
  <insolventienummer>${z.nummer}</insolventienummer>
  ${z.persoon}
  <adressen><adres><datumBegin>2020-01-01</datumBegin><straat>Dorpsstraat</straat><huisnummer>1</huisnummer><postcode>1234AB</postcode><plaats>Voorbeeldstad</plaats><adresType>WOON</adresType><geheimAdres>false</geheimAdres></adres></adressen>
  <behandelendeInstantieCode>16</behandelendeInstantieCode><behandelendeInstantieNaam>Rechtbank Voorbeeld</behandelendeInstantieNaam>
  <RC>mr. R. de Rechter</RC>
  <cbvers>
    <cbv><datumBegin>2025-01-01</datumBegin><datumEind>2025-06-01</datumEind><titulatuur>mr.</titulatuur><voorletters>O.</voorletters><achternaam>Oudcurator</achternaam><CB>C</CB></cbv>
    <cbv><datumBegin>2025-06-01</datumBegin><titulatuur>mr.</titulatuur><voorletters>P.</voorletters><achternaam>Jansen</achternaam><CB>C</CB></cbv>
  </cbvers>
  <publicatiegeschiedenis>${z.publicaties.map(([datum, tekst], i) => `<publicatie><publicatieDatum>${datum}</publicatieDatum><publicatieKenmerk>16.vbd.25.123.F.13${i}0.1.25</publicatieKenmerk><publicatieOmschrijving>${tekst}</publicatieOmschrijving><publicatieSoortCode>13${i}0</publicatieSoortCode></publicatie>`).join("")}</publicatiegeschiedenis>
  ${z.einde ? `<eindeVindbaarheid>${z.einde}</eindeVindbaarheid>` : ""}
  ${z.extra || ""}
</insolvente></inspubWebserviceInsolvente></getCaseResult></getCaseResponse>`)

async function main() {
  const seen: { actie: string; body: string }[] = []
  // What the stand-in answers to a search, and the cases it knows by their mark.
  let zoekAntwoord: (operation: string) => string = (op) => lijst(op, [])
  let zaken: Record<string, Zaak | "kapot" | "vreemd"> = {}

  const server = createServer((req, res) => {
    let body = ""
    req.on("data", (c) => (body += c))
    req.on("end", () => {
      const actie = String(req.headers.soapaction || "").replace(/"/g, "").split("/").pop() || ""
      seen.push({ actie, body })
      res.setHeader("Content-Type", "text/xml; charset=utf-8")

      // What the real service asked for when it was first called.
      if (!/<wsa:Action>/.test(body)) {
        res.writeHead(500)
        return res.end(soapFault("Header http://schemas.xmlsoap.org/ws/2004/08/addressing:Action for ultimate recipient is required but not present in the message."))
      }
      if (!/<wsse:UsernameToken/.test(body) || !/<wsse:Nonce/.test(body)) {
        res.writeHead(500)
        return res.end(soapFault("Security requirements are not satisfied because the security header is not present in the incoming message."))
      }
      if (!new RegExp(`<${actie}\\b`).test(body)) {
        res.writeHead(500); return res.end(soapFault("Wrong SOAPAction."))
      }

      if (actie === "getCase") {
        const kenmerk = /<publicationNumber>([^<]*)</.exec(body)?.[1] || ""
        const z = zaken[kenmerk]
        if (z === "kapot") { res.writeHead(500); return res.end(soapFault("Server was unable to process request.")) }
        res.writeHead(200)
        if (z === "vreemd") return res.end(envelop(`<getCaseResponse xmlns="${NS}"><getCaseResult><ietsAnders><veld>x</veld></ietsAnders></getCaseResult></getCaseResponse>`))
        return res.end(z ? zaakXml(z) : envelop(`<getCaseResponse xmlns="${NS}"><getCaseResult /></getCaseResponse>`))
      }
      res.writeHead(200)
      return res.end(zoekAntwoord(actie))
    })
  })

  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r))
  const port = (server.address() as { port: number }).port
  process.env.RECHTSPRAAK_CIR_URL = `http://127.0.0.1:${port}/cir.asmx`
  process.env.RECHTSPRAAK_CIR_USER = "gebruiker"
  process.env.RECHTSPRAAK_CIR_PASSWORD = "geheim"

  const { checkInsolventieDetailed, checkInsolventieBedrijfDetailed, cirPromptBlock, leesZoekantwoord, MAX_ZAKEN } = await import("../../lib/cir")

  let fails = 0
  const ok = (label: string, cond: boolean, extra = "") => {
    console.log(`${cond ? "PASS" : "FAIL"}  ${label}${extra ? ": " + extra : ""}`); if (!cond) fails++
  }
  const persoon = { achternaam: "Meer", voorvoegsel: "van der", geboortedatum: "12-04-1975" }

  /* ---------- the request for a person ---------- */
  const a = await checkInsolventieDetailed(persoon)
  ok("search on a person succeeds", !!a.result, a.error || "")
  const req0 = seen[0]?.body || ""
  ok("WS-Addressing headers are sent", /<wsa:Action>.*searchNaturalPerson<\/wsa:Action>/.test(req0) && /<wsa:To>/.test(req0))
  ok("UsernameToken with nonce and timestamp", /<wsse:Username>gebruiker</.test(req0) && /<wsse:Nonce/.test(req0) && /<wsu:Created>/.test(req0))
  ok("the password is not in the URL", !/geheim/.test(process.env.RECHTSPRAAK_CIR_URL!))
  ok("date as xs:dateTime", /<dateOfBirth>1975-04-12T00:00:00<\/dateOfBirth>/.test(req0), (req0.match(/<dateOfBirth>[^<]*/) || [""])[0])
  ok("prefix and surname apart", /<prefix>van der<\/prefix><surname>Meer<\/surname>/.test(req0))

  await checkInsolventieDetailed({ achternaam: "Meer", postcode: "1011 ab", huisnummer: "12A" })
  const req1 = seen[seen.length - 1].body
  ok("postcode normalised", /<postalCode>1011AB<\/postalCode>/.test(req1))
  ok("house number as a number", /<houseNumber>12<\/houseNumber>/.test(req1))
  ok("date of birth with postcode and house number",
    !!(await checkInsolventieDetailed({ geboortedatum: "1975-04-12", postcode: "1011AB", huisnummer: "12" })).result)

  /* ---------- input that is refused before anything is sent ---------- */
  let voor = seen.length
  ok("a surname alone is refused", !(await checkInsolventieDetailed({ achternaam: "Meer" })).result && seen.length === voor)
  ok("an empty request is refused", !(await checkInsolventieDetailed({})).result && seen.length === voor)
  const raar = await checkInsolventieDetailed({ achternaam: "Meer", geboortedatum: "24 juli" })
  ok("a date that cannot be read is refused", !raar.result && /niet te lezen/.test(raar.error || "") && seen.length === voor)

  /* ---------- an empty list ---------- */
  ok("an empty list is no entry", a.result?.publicaties.length === 0 && a.result?.actieveInsolventie === false)
  ok("no getCase without a mark", !seen.some((s) => s.actie === "getCase"))
  zoekAntwoord = (op) => envelop(`<${op}Response xmlns="${NS}" />`)
  const geenResultaat = await checkInsolventieDetailed(persoon)
  ok("an answer without a result element is no entry", geenResultaat.result?.publicaties.length === 0 && geenResultaat.error === null)

  /* ---------- a hit: the list is followed by getCase ---------- */
  const K1 = "16.vbd.25.123.F.1300.1.25"
  const K1b = "16.vbd.25.123.F.1308.2.25"
  zoekAntwoord = (op) => lijst(op, [K1, K1b])
  zaken = { [K1]: { nummer: "F.16/25/123", persoon: persoonBlok, publicaties: [["2025-02-01", "Uitspraak faillissement op 1 februari 2025"]] } }
  voor = seen.length
  const lop = await checkInsolventieDetailed(persoon)
  const p0 = lop.result?.publicaties[0]
  ok("a hit is read as a hit", lop.result?.publicaties.length === 1, lop.error || "")
  ok("two marks of one case are one getCase", seen.slice(voor).filter((s) => s.actie === "getCase").length === 1)
  ok("getCase gets the mark", /<publicationNumber>16\.vbd\.25\.123\.F\.1300\.1\.25<\/publicationNumber>/.test(seen[seen.length - 1].body))
  ok("kind, court and number are read", p0?.soort === "Faillissement" && p0?.rechtbank === "Rechtbank Voorbeeld" && p0?.publicatienummer === "F.16/25/123", JSON.stringify(p0))
  ok("the name is put together", p0?.naam === "B. van der Meer", p0?.naam)
  ok("the date of birth is read", p0?.geboortedatum === "1975-04-12", p0?.geboortedatum)
  ok("the curator who is still on the case is read, the earlier one is not", p0?.curatorOfBewindvoerder === "mr. P. Jansen", p0?.curatorOfBewindvoerder)
  ok("a natural person is marked as one", p0?.rechtspersoon === false)
  ok("a running bankruptcy is running", p0?.actief === true && lop.result?.actieveInsolventie === true)
  ok("the status is the last publication", /Uitspraak faillissement/.test(p0?.status || ""), p0?.status)

  /* ---------- ended, unknown, converted ---------- */
  zaken = { [K1]: { nummer: "F.16/25/123", persoon: persoonBlok, einde: "2026-01-15", publicaties: [["2025-02-01", "Uitspraak faillissement op 1 februari 2025"], ["2025-07-15", "Opheffing faillissement wegens gebrek aan baten"]] } }
  const be = await checkInsolventieDetailed(persoon)
  ok("an ended bankruptcy is ended", be.result?.publicaties[0].actief === false, JSON.stringify(be.result?.publicaties[0]))
  ok("ended does NOT count as running", be.result?.actieveInsolventie === false)
  ok("the status names until when it is in the register", /2026-01-15/.test(be.result?.publicaties[0].status || ""))

  zaken = { [K1]: { nummer: "F.16/25/123", persoon: persoonBlok, publicaties: [["2025-02-01", "Rectificatie"]] } }
  const on = await checkInsolventieDetailed(persoon)
  ok("a status that cannot be told stays unknown", on.result?.publicaties[0].actief === null)
  ok("unknown does NOT count as clean", on.result?.actieveInsolventie === true)

  zaken = { [K1]: { nummer: "F.16/25/123", persoon: persoonBlok, einde: "2026-01-15", publicaties: [["2025-02-01", "Rectificatie"]] } }
  const alleenDatum = await checkInsolventieDetailed(persoon)
  ok("a date in the register alone does not make a case ended", alleenDatum.result?.publicaties[0].actief === null)

  zaken = { [K1]: { nummer: "F.16/25/123", persoon: persoonBlok, publicaties: [["2025-02-01", "Uitspraak faillissement op 1 februari 2025"], ["2025-09-01", "Einde faillissement door omzetting in schuldsanering"]] } }
  const om = await checkInsolventieDetailed(persoon)
  ok("a conversion into another procedure is not an end", om.result?.publicaties[0].actief === null && om.result?.actieveInsolventie === true)

  const KR = "05.vbd.26.77.R.2301.1.26"
  zoekAntwoord = (op) => lijst(op, [KR])
  zaken = { [KR]: { nummer: "R.05/26/77", persoon: persoonBlok, publicaties: [["2026-03-03", "Uitspraak schuldsanering op 3 maart 2026"]] } }
  const ws = await checkInsolventieDetailed(persoon)
  ok("a schuldsanering is named as one", ws.result?.publicaties[0].soort === "Schuldsanering" && ws.result?.publicaties[0].actief === true)

  /* ---------- a case that cannot be fetched stays a hit ---------- */
  zoekAntwoord = (op) => lijst(op, [K1])
  zaken = { [K1]: "kapot" }
  const kapot = await checkInsolventieDetailed(persoon)
  ok("a case that cannot be fetched is kept as a hit", kapot.result?.publicaties.length === 1 && kapot.result?.publicaties[0].publicatienummer === K1)
  ok("and is not clean", kapot.result?.actieveInsolventie === true && kapot.result?.publicaties[0].actief === null)
  ok("its kind comes from the mark", kapot.result?.publicaties[0].soort === "Faillissement")
  zaken = { [K1]: "vreemd" }
  const vreemd = await checkInsolventieDetailed(persoon)
  ok("a case of an unknown shape is kept as a hit too", vreemd.result?.publicaties.length === 1 && vreemd.result?.actieveInsolventie === true)

  /* ---------- an answer that is not recognised is never clean ---------- */
  zoekAntwoord = (op) => envelop(`<${op}Response xmlns="${NS}"><${op}Result><insolvencies/></${op}Result></${op}Response>`)
  const oud = await checkInsolventieDetailed(persoon)
  ok("an unknown wrapper is an error, not 'no entry'", oud.result === null && /niet herkend/.test(oud.error || ""), oud.error || "")
  zoekAntwoord = (op) => envelop(`<${op}Response xmlns="${NS}"><${op}Result><insolvency><person><surname>Meer</surname></person></insolvency></${op}Result></${op}Response>`)
  const oud2 = await checkInsolventieDetailed(persoon)
  ok("a hit in a shape this code does not know is an error, not 'no entry'", oud2.result === null && /niet herkend/.test(oud2.error || ""))
  zoekAntwoord = (op) => envelop(`<${op}Response xmlns="${NS}"><${op}Result><exceptie errorcode="5">Te veel resultaten</exceptie></${op}Result></${op}Response>`)
  const melding = await checkInsolventieDetailed(persoon)
  ok("a message of the register is an error with its text", melding.result === null && /Te veel resultaten/.test(melding.error || ""), melding.error || "")
  ok("an answer that is no SOAP answer is unknown", leesZoekantwoord("<html>storing</html>", "searchNaturalPerson").vorm === "onbekend")
  ok("an empty list with the date as an element is empty",
    leesZoekantwoord(envelop(`<searchUndertakingResponse xmlns="${NS}"><searchUndertakingResult><publicatieLijst><extractiedatum>2026-12-09</extractiedatum></publicatieLijst></searchUndertakingResult></searchUndertakingResponse>`), "searchUndertaking").vorm === "leeg")

  /* ---------- a company ---------- */
  const KB = "01.vbd.26.9.F.1300.1.26"
  zoekAntwoord = (op) => lijst(op, [KB])
  zaken = { [KB]: { nummer: "F.01/26/9", persoon: bedrijfBlok, publicaties: [["2026-05-05", "Uitspraak faillissement op 5 mei 2026"]] } }
  voor = seen.length
  const bv = await checkInsolventieBedrijfDetailed({ kvkNummer: "1234 5678", naam: "Voorbeeld Vastgoed B.V." })
  const zoekBv = seen[voor]
  ok("a company is searched with searchUndertaking", zoekBv?.actie === "searchUndertaking", zoekBv?.actie)
  ok("on its KvK number, as 8 digits", /<commercialRegisterID>12345678<\/commercialRegisterID>/.test(zoekBv?.body || ""))
  ok("and not on its name when there is a number", !/<name>/.test(zoekBv?.body || ""))
  ok("the case of the company is read", bv.result?.publicaties[0]?.naam === "Voorbeeld Vastgoed B.V." && bv.result?.publicaties[0]?.kvkNummer === "12345678", JSON.stringify(bv.result?.publicaties[0]))
  ok("a company is marked as a legal entity", bv.result?.publicaties[0]?.rechtspersoon === true)
  ok("the result says it was a search on the number", bv.result?.query.op === "kvk")
  ok("a running bankruptcy of the company is running", bv.result?.actieveInsolventie === true)

  voor = seen.length
  const opNaam = await checkInsolventieBedrijfDetailed({ naam: "Voorbeeld & Zn <B.V.>" })
  ok("without a number the search is on the name, escaped", /<name>Voorbeeld &amp; Zn &lt;B\.V\.&gt;<\/name>/.test(seen[voor]?.body || ""), seen[voor]?.body.match(/<name>[^<]*/)?.[0])
  ok("the result says it was a search on the name", opNaam.result?.query.op === "naam")
  ok("the prompt warns that a search on a name can hit another company", cirPromptBlock(opNaam.result!).includes("NAME of the company"))

  voor = seen.length
  const fout = await checkInsolventieBedrijfDetailed({ kvkNummer: "12345" })
  ok("a KvK number that is not 8 digits is refused before sending", fout.result === null && /8 cijfers/.test(fout.error || "") && seen.length === voor)
  ok("no number and no name is refused before sending", (await checkInsolventieBedrijfDetailed({})).result === null && seen.length === voor)

  /* ---------- more cases than are fetched ---------- */
  const veel = Array.from({ length: MAX_ZAKEN + 3 }, (_, i) => `01.vbd.26.${100 + i}.F.1300.1.26`)
  zoekAntwoord = (op) => lijst(op, veel)
  zaken = Object.fromEntries(veel.map((k, i) => [k, { nummer: `F.01/26/${100 + i}`, persoon: bedrijfBlok, einde: "2026-01-01", publicaties: [["2025-12-01", "Opheffing faillissement wegens gebrek aan baten"]] as [string, string][] }]))
  voor = seen.length
  const cap = await checkInsolventieBedrijfDetailed({ naam: "Voorbeeld" })
  ok("no more cases are fetched than the cap", seen.slice(voor).filter((s) => s.actie === "getCase").length === MAX_ZAKEN)
  ok("the result says how many were left", cap.result?.nietGelezen === 3)
  ok("cases that were not fetched do not count as clean", cap.result?.actieveInsolventie === true)

  /* ---------- errors ---------- */
  process.env.RECHTSPRAAK_CIR_USER = ""
  const geen = await checkInsolventieDetailed(persoon)
  ok("without a login a clear reason", !geen.result && /inloggegevens/.test(geen.error || ""), geen.error || "")
  process.env.RECHTSPRAAK_CIR_USER = "gebruiker"

  /* ---------- the prompt ---------- */
  ok("the prompt without a result keeps the manual step", cirPromptBlock(null).includes("NOT PERFORMED"))
  ok("the prompt with a hit states it as a fact", cirPromptBlock(lop.result!).includes("ENTRY FOUND"))
  ok("the prompt without a hit names the six months", cirPromptBlock(a.result!).includes("six months"))
  ok("the prompt names cases that were not fetched", cirPromptBlock(cap.result!).includes("3 more case"))

  server.close()
  console.log(fails === 0 ? "\nAll tests passed." : `\n${fails} test(s) failed.`)
  process.exit(fails === 0 ? 0 : 1)
}
main()
