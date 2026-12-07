// The row of a loan on the dashboard of Beheer follows its aanvraag: the real
// route handlers (submit, the aanvraag in Beheer, rejecting, documents, the
// overview itself), run against the in-memory database of test/concepten/harness.
//
// Run from the repo root:
//   npx tsx --tsconfig test/concepten/harness/tsconfig.json test/leningen/koppeling.test.ts
//
// What is guarded here:
//   1. A new aanvraag gets a row by itself, with the office and the person who
//      submitted it, and a problem with that row never touches the submission.
//   2. A saved quote-mail, a saved termsheet, a change of status, a rejection
//      and removing the aanvraag are carried to the row. The last change wins.
//   3. An aanvraag itself is never changed by any of this, except for what is
//      kept of its last termsheet (`termsheet`) and the name of its submitter.
//      An adviser never sees either of those.
//   4. An aanvraag that has no row gets one the first time the list of
//      aanvragen in Beheer is read, once. A row that was typed by hand can
//      still be linked to an aanvraag.
//   5. A problem with the row never fails the action it follows.
// Fictitious names and amounts only.
import "../concepten/harness/setup"
import { fakeDb } from "../concepten/harness/fake-firestore"
import { fakeDrive } from "../concepten/harness/fake-graph"
import { activity } from "../concepten/harness/stubs/activity-log"
import { mails } from "../concepten/harness/stubs/brevo"
import { runAfter } from "../concepten/harness/stubs/next-server"
import { POST as submit } from "../../app/api/submit-aanvraag/route"
import { GET as listForAdviser } from "../../app/api/aanvragen/route"
import { GET as listAanvragen } from "../../app/api/admin/aanvragen/route"
import { PATCH as patchAanvraag, DELETE as removeAanvraag } from "../../app/api/admin/aanvragen/[id]/route"
import { POST as afwijzen } from "../../app/api/admin/aanvragen/[id]/afwijzen/route"
import { POST as saveDocument } from "../../app/api/admin/documents/route"
import { DELETE as removeDocument } from "../../app/api/admin/documents/[id]/route"
import { GET as listLeningen, POST as createLening } from "../../app/api/admin/leningen/route"
import { PATCH as patchLening } from "../../app/api/admin/leningen/[id]/route"
import { quoteDefaultsFromAanvraag } from "../../lib/generators/quote-generator"

let fails = 0
const ok = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${extra ? ": " + extra : ""}`); if (!cond) fails++
}

const ORIGIN = "https://nonbancaireleningen.nl"
const ADMIN = "tok-admin"
const ADVISER = "tok-A"
const ADVISER_EMAIL = "adviseur.a@voorbeeldkantoor.test"

const req = (method: string, url: string, token?: string, body?: unknown) =>
  new Request(`${ORIGIN}${url}`, {
    method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), "content-type": "application/json", origin: ORIGIN },
    body: body === undefined ? undefined : JSON.stringify(body),
  }) as never
const at = (id: string) => ({ params: Promise.resolve({ id }) })

const aanvraagPatch = (id: string, body: unknown, token = ADMIN) => patchAanvraag(req("PATCH", `/api/admin/aanvragen/${id}`, token, body), at(id))
const aanvraagDelete = (id: string, token = ADMIN) => removeAanvraag(req("DELETE", `/api/admin/aanvragen/${id}`, token), at(id))
const wijsAf = (id: string, body: unknown) => afwijzen(req("POST", `/api/admin/aanvragen/${id}/afwijzen`, ADMIN, body), at(id))
const docSave = (body: unknown, token = ADMIN) => saveDocument(req("POST", "/api/admin/documents", token, body))
const docDelete = (id: string) => removeDocument(req("DELETE", `/api/admin/documents/${id}`, ADMIN), at(id))
const leningen = async (query = "", token: string | null = ADMIN) => listLeningen(req("GET", `/api/admin/leningen${query}`, token ?? undefined))
const leningPost = (body: unknown) => createLening(req("POST", "/api/admin/leningen", ADMIN, body))
const leningPatch = (id: string, body: unknown, token = ADMIN) => patchLening(req("PATCH", `/api/admin/leningen/${id}`, token, body), at(id))

type Row = Record<string, any>
const aanvraag = (id: string) => fakeDb.read("aanvragen", id) as Row | undefined
const rij = (id: string) => fakeDb.read("leningen", id) as Row | undefined
const rijenVan = (aanvraagId: string) => fakeDb.all("leningen").filter(([, d]) => d.aanvraagId === aanvraagId)
const rijVan = (aanvraagId: string): Row => ({ id: rijenVan(aanvraagId)[0]?.[0], ...(rijenVan(aanvraagId)[0]?.[1] || {}) })
const logged = (action: string) => activity.filter((a) => a.action === action).map((a) => ({ ...a, details: (a.details ?? {}) as Record<string, unknown> })) as Row[]
const stand = () => fakeDb.read("meta", "leningen")?.gewijzigd as number | undefined
const pause = () => new Promise((resolve) => setTimeout(resolve, 3))

const FIELDS = {
  aanvragerType: "Particulier", naam: "Jan Voorbeeld", voornaam: "Jan", achternaam: "Voorbeeld",
  email: "jan@voorbeeld.test", telefoon: "0600000000", adres: "Teststraat 12, 1234 AB Teststad",
  geboortedatum: "1980-01-01", burgerlijkStaat: "Ongehuwd", leningDoel: "Herfinanciering",
  leningBedrag: "450000", looptijd: "24 maanden", wanneerNodig: "2027-01-01",
}
const OBJECTS = [{ type: "Wonen", adres: "Teststraat 12", postcode: "1234 AB", plaats: "Teststad", waarde: "900000", huurinkomsten: "" }]

function submitReq(token: string, fields: Record<string, string> = {}) {
  const fd = new FormData()
  for (const [k, v] of Object.entries({ ...FIELDS, ...fields })) fd.append(k, v)
  fd.append("objects", JSON.stringify(OBJECTS))
  fd.append("idToken", token)
  fd.append("fileMeta", JSON.stringify([{ cat: "id_doc", name: "paspoort.pdf", size: 1000 }]))
  fd.append("_csrf", "1")
  return new Request(`${ORIGIN}/api/submit-aanvraag`, { method: "POST", body: fd, headers: { origin: ORIGIN } }) as never
}

// A quote-mail as the dialog sends it. Other terms than the aanvraag asked for.
const quote = (over: Record<string, unknown> = {}) => ({
  data: {
    ...quoteDefaultsFromAanvraag({ naam: "Jan Voorbeeld", leningBedrag: "450000", looptijd: "24 maanden" }),
    loanAmount: 400000, looptijdMaanden: 12, rentePct: 8.5,
    objects: [{ address: "Teststraat 12, 1234 AB Teststad", waarde: 1000000, noun: "de woning", hypotheekRank: "2e", priorLienholders: [{ name: "Voorbeeldbank", inschrijving: 300000, currentOwed: 200000 }] }],
    ...over,
  },
  text: "Hi Anna, ...", textManual: false,
})

// A termsheet as the form saves it.
const termsheet = (over: Record<string, unknown> = {}) => ({
  borrowers: [{ type: "privepersoon", name: "Jan Voorbeeld" }],
  objects: [{ description: "", address: "Teststraat 12 te Teststad", hypotheekRank: "2e", priorLienholders: [{ name: "Voorbeeldbank", inschrijving: 300000, currentOwed: 200000 }] }],
  loanParts: [{ amount: 425000, typeLabel: "Lening bij aanvang" }, { amount: 30000, typeLabel: "Rentedepot" }],
  looptijd: "18 maanden", rentePct: 8.25,
  ...over,
})

function seedOld(id: string, extra: Record<string, unknown> = {}) {
  fakeDb.collection("aanvragen").doc(id).set({
    userId: "uidA", userEmail: ADVISER_EMAIL, partnerOrgId: "org1", submittedByRole: "partner",
    status: "in_behandeling", naam: "Piet Proef", bedrijfsnaam: "Proef Holding B.V.", aanvragerType: "Rechtspersoon", leningBedrag: "215000", looptijd: "48",
    objectAdres: "Proefweg 3", objectPlaats: "Teststad", aantalBestanden: 1, createdAt: new Date("2026-11-18T09:00:00Z"),
    ...extra,
  })
}

function reset() {
  fakeDb.reset(); fakeDrive.reset(); activity.length = 0; mails.length = 0
  fakeDb.collection("partnerOrganizations").doc("org1").set({ name: "Voorbeeldkantoor Teststad" })
  fakeDb.collection("users").doc("uidA").set({ email: ADVISER_EMAIL, displayName: "Anna Adviseur", role: "partner", partnerOrgId: "org1" })
  fakeDb.writes = []
}

async function main() {
  let r: Response
  let j: Row

  /* ---------- a new aanvraag gets its row ---------- */
  reset()
  r = await submit(submitReq(ADVISER))
  j = await r.json()
  await runAfter()
  const A = fakeDb.all("aanvragen")[0]?.[0] as string
  ok("the aanvraag is submitted as always", r.status === 200 && fakeDb.all("aanvragen").length === 1, `${r.status} ${JSON.stringify(j).slice(0, 120)}`)
  ok("the aanvraag keeps the name of who submitted it", aanvraag(A)?.userName === "Anna Adviseur" && aanvraag(A)?.userEmail === ADVISER_EMAIL)
  ok("exactly one row was made for it", rijenVan(A).length === 1 && fakeDb.all("leningen").length === 1)
  let row = rijVan(A)
  ok("the row is on the overview under Recent ontvangen", row.status === "actief" && row.quote === false && row.termsheet === false && row.betaald === false && row.gefund === false)
  ok("the row has the name, the amount and the term the adviser asked for", row.project === "Jan Voorbeeld" && row.hoofdsom === 450000 && row.duurMaanden === 24 && row.brutoRente === null, JSON.stringify(row))
  ok("the row has the status, the office and the person", row.aanvraagStatus === "ingediend" && row.kantoor === "Voorbeeldkantoor Teststad" && row.indiener === "Anna Adviseur")
  ok("the row is put down to the server, not to the adviser", row.createdBy === "automatisch" && row.updatedBy === "automatisch")
  ok("it is logged as made by itself", logged("lening_created").length === 1 && logged("lening_created")[0].details.hoe === "automatisch" && logged("lening_created")[0].details.aanvraagId === A)
  ok("the screen on the wall is told something changed", typeof stand() === "number")
  const notice = mails.find((m) => /Nieuwe financieringsaanvraag/.test(String((m as Row).html || "")) || /Ingediend via partner/.test(String((m as Row).html || ""))) as Row | undefined
  ok("the notice to the office names the person, with the address", !!notice && /Ingediend door/.test(notice.html) && /Anna Adviseur \(adviseur\.a@voorbeeldkantoor\.test\)/.test(notice.html))
  ok("the client's own mails do not name the adviser's account differently than before", mails.filter((m) => /Ingediend door/.test(String((m as Row).html || ""))).every((m) => /Ingediend via partner/.test(String((m as Row).html))))

  // What an adviser sees of the aanvraag: nothing of the admin side.
  r = await listForAdviser(req("GET", "/api/aanvragen", ADVISER))
  j = await r.json()
  const own = (j.aanvragen as Row[])[0]
  ok("the adviser's own list still has the aanvraag", r.status === 200 && own?.naam === "Jan Voorbeeld")
  ok("an adviser cannot read the overview, the stand or the list of aanvragen for linking",
    (await leningen("", ADVISER)).status === 401 && (await leningen("?alleen=stand", ADVISER)).status === 401 && (await leningen("?alleen=aanvragen", ADVISER)).status === 401 && (await leningen("", null)).status === 401)

  /* ---------- a problem with the row never touches the submission ---------- */
  reset()
  fakeDb.failures = { "add:leningen": 1 }
  r = await submit(submitReq(ADVISER, { naam: "Kees Controle", achternaam: "Controle", voornaam: "Kees" }))
  await runAfter()
  ok("the row cannot be written: the aanvraag is still submitted", r.status === 200 && fakeDb.all("aanvragen").length === 1 && fakeDb.all("leningen").length === 0)
  ok("and the mails went out as always", mails.length >= 2)
  fakeDb.failures = {}
  const K = fakeDb.all("aanvragen")[0][0] as string
  r = await leningPost({ aanvraagId: K })
  j = await r.json()
  ok("the button on the card then makes the row, with the same details", r.status === 200 && j.lening.project === "Kees Controle" && j.lening.aanvraagStatus === "ingediend" && j.lening.kantoor === "Voorbeeldkantoor Teststad" && j.lening.indiener === "Anna Adviseur", JSON.stringify(j.lening))
  fakeDb.failures = { "query:leningen": 1 }
  r = await submit(submitReq(ADVISER, { naam: "Lot Later" }))
  await runAfter()
  ok("the overview cannot be read: the aanvraag is still submitted", r.status === 200 && fakeDb.all("aanvragen").length === 2)
  fakeDb.failures = {}

  /* ---------- working on the aanvraag: the status follows ---------- */
  reset()
  await submit(submitReq(ADVISER)); await runAfter()
  const B = fakeDb.all("aanvragen")[0][0] as string
  activity.length = 0
  await pause()
  let s0 = stand()!
  r = await aanvraagPatch(B, { touched: true })
  ok("opening the aanvraag in Beheer moves it to In behandeling, on the row too", r.status === 200 && aanvraag(B)?.status === "in_behandeling" && rijVan(B).aanvraagStatus === "in_behandeling")
  ok("the row stays where it is", rijVan(B).status === "actief" && rijVan(B).quote === false)
  ok("that moved the stand", stand()! > s0)
  r = await aanvraagPatch(B, { internalNote: "Gebeld met de adviseur" })
  const before = JSON.stringify(rijVan(B))
  ok("a note on the aanvraag changes nothing on the row", r.status === 200 && JSON.stringify(rijVan(B)) === before)
  r = await aanvraagPatch(B, { status: "aanvullend_nodig" })
  ok("a status chosen by hand shows on the row", rijVan(B).aanvraagStatus === "aanvullend_nodig" && rijVan(B).status === "actief")

  /* ---------- a quote-mail with other terms than the aanvraag ---------- */
  await leningPatch(rijVan(B).id, { passeerDatum: "2027-01-15", opmerking: "Wacht op taxatie", gefund: true })
  activity.length = 0
  r = await aanvraagPatch(B, { quote: quote() })
  j = await r.json()
  ok("the quote-mail is saved", r.status === 200 && !!aanvraag(B)?.quote && typeof j.quote?.savedAt === "string")
  row = rijVan(B)
  ok("the row takes the amount, the term and the rate of the quote", row.hoofdsom === 400000 && row.duurMaanden === 12 && row.brutoRente === 8.5, JSON.stringify([row.hoofdsom, row.duurMaanden, row.brutoRente]))
  ok("the row takes the rank, and the LTV with the mortgage that stands before ours", row.zekerheid === "2e" && row.ltv === "60%", `${row.zekerheid} ${row.ltv}`)
  ok("the tick Quote goes on, so the row moves to Quote verstuurd", row.quote === true && row.termsheet === false)
  ok("what was typed on the overview stays", row.passeerDatum === "2027-01-15" && row.opmerking === "Wacht op taxatie" && row.gefund === true)
  ok("the aanvraag still says what the adviser asked for", aanvraag(B)?.leningBedrag === "450000" && aanvraag(B)?.looptijd === "24 maanden")
  ok("logged on the row as a change by the quote-mail", logged("lening_updated").length === 1 && logged("lening_updated")[0].details.door === "quote-mail" && logged("lening_updated")[0].details.hoe === "automatisch" && /hoofdsom/.test(logged("lening_updated")[0].details.velden))

  // The last change wins, whichever side it comes from.
  await leningPatch(row.id, { hoofdsom: "410000", zekerheid: "2e (2x)" })
  ok("a colleague changes the amount on the overview: it stands", rijVan(B).hoofdsom === 410000 && rijVan(B).zekerheid === "2e (2x)")
  r = await aanvraagPatch(B, { quote: quote({ loanAmount: 420000 }) })
  ok("the quote-mail is saved again with another amount: the row follows", rijVan(B).hoofdsom === 420000 && rijVan(B).zekerheid === "2e")
  activity.length = 0
  s0 = stand()!
  await pause()
  r = await aanvraagPatch(B, { quote: quote({ loanAmount: 420000 }) })
  ok("the same quote-mail saved again changes and logs nothing on the row", r.status === 200 && logged("lening_updated").length === 0 && stand() === s0)

  // A quote that leaves things open does not empty the row.
  r = await aanvraagPatch(B, { quote: quote({ loanAmount: 420000, rentePct: 0, looptijdMaanden: 0, objects: [] }) })
  ok("a quote-mail without rate, term and objects leaves those on the row", r.status === 200 && rijVan(B).brutoRente === 8.5 && rijVan(B).duurMaanden === 12 && rijVan(B).zekerheid === "2e" && rijVan(B).ltv !== "")
  await aanvraagPatch(B, { quote: quote({ loanAmount: 420000 }) })

  /* ---------- a termsheet ---------- */
  activity.length = 0
  r = await docSave({ id: "TS1", type: "termsheet", name: "Termsheet - Jan Voorbeeld", data: termsheet(), status: "concept", aanvraagId: B })
  ok("the termsheet is saved", r.status === 200 && fakeDb.read("documents", "TS1")?.aanvraagId === B)
  row = rijVan(B)
  ok("the row takes the amount of the termsheet, without the depot that is held from it", row.hoofdsom === 425000, String(row.hoofdsom))
  ok("the row takes the term, the rate and the rank of the termsheet", row.duurMaanden === 18 && row.brutoRente === 8.25 && row.zekerheid === "2e")
  ok("the LTV is worked out again, with the value in the quote-mail", row.ltv === "63%", row.ltv)
  ok("the tick Termsheet goes on, so the row moves to Termsheet afgegeven", row.termsheet === true && row.quote === true)
  const ts = aanvraag(B)?.termsheet as Row
  ok("the aanvraag keeps what its termsheet says", ts?.docId === "TS1" && ts?.naam === "Termsheet - Jan Voorbeeld" && ts?.velden?.hoofdsom === 425000 && ts?.velden?.brutoRente === 8.25 && ts?.velden?.duurMaanden === 18 && ts?.savedBy === "beheer@beheer.test" && typeof ts?.savedAt === "string")
  ok("the rest of the aanvraag is as it was", aanvraag(B)?.leningBedrag === "450000" && aanvraag(B)?.status === "aanvullend_nodig" && aanvraag(B)?.quote?.data?.loanAmount === 420000)
  ok("logged on the row as a change by the termsheet", logged("lening_updated").some((a) => a.details.door === "termsheet"))

  r = await listForAdviser(req("GET", "/api/aanvragen", ADVISER))
  j = await r.json()
  const seen = (j.aanvragen as Row[]).find((a) => a.id === B) as Row
  ok("the adviser sees neither the quote-mail nor the termsheet nor the internal name", !!seen && !("quote" in seen) && !("termsheet" in seen) && !("userName" in seen) && seen.leningBedrag === "450000")

  // Saved again from the page of the document, which does not send the aanvraag along.
  r = await docSave({ id: "TS1", type: "termsheet", name: "Termsheet - Jan Voorbeeld", data: termsheet({ rentePct: 8.0 }) })
  ok("the termsheet saved again from its own page still reaches the row", r.status === 200 && rijVan(B).brutoRente === 8 && aanvraag(B)?.termsheet?.velden?.brutoRente === 8)
  r = await docSave({ id: "P1", type: "pitch", name: "Pitch - Jan Voorbeeld", data: { geldnemers: [{ name: "Jan Voorbeeld" }], rentePct: 5, loanParts: [{ amount: 1 }] }, aanvraagId: B })
  ok("a pitch of the same aanvraag changes nothing on the row", r.status === 200 && rijVan(B).hoofdsom === 425000 && rijVan(B).brutoRente === 8)
  r = await docSave({ id: "TS-los", type: "termsheet", name: "Termsheet", data: termsheet({ rentePct: 3 }) })
  ok("a termsheet that belongs to no aanvraag changes no row", r.status === 200 && fakeDb.all("leningen").every(([, d]) => d.brutoRente !== 3))
  r = await docSave({ id: "TS-x", type: "termsheet", name: "Termsheet", data: termsheet(), aanvraagId: "bestaat-niet" })
  ok("a termsheet for an aanvraag that is gone is still saved", r.status === 200 && !!fakeDb.read("documents", "TS-x"))
  r = await docSave({ id: "TS1", type: "termsheet", name: "x", data: termsheet() }, ADVISER)
  ok("an adviser cannot save a document", r.status === 401)

  // The quote-mail changed after the termsheet: the row follows the last word.
  await pause()
  r = await aanvraagPatch(B, { quote: quote({ loanAmount: 430000, rentePct: 8.75 }) })
  ok("a quote-mail saved after the termsheet: the row follows the quote, the tick Termsheet stays", rijVan(B).hoofdsom === 430000 && rijVan(B).brutoRente === 8.75 && rijVan(B).termsheet === true)

  /* ---------- removing the quote-mail and the termsheet ---------- */
  r = await aanvraagPatch(B, { quote: null })
  ok("the quote-mail is removed: the tick Quote goes off, the terms stay", r.status === 200 && rijVan(B).quote === false && rijVan(B).hoofdsom === 430000 && rijVan(B).termsheet === true)
  await docSave({ id: "TS2", type: "termsheet", name: "Termsheet - tweede versie", data: termsheet({ loanParts: [{ amount: 440000, typeLabel: "Lening bij aanvang" }] }), aanvraagId: B })
  ok("a second termsheet of the same aanvraag is the one that stands", aanvraag(B)?.termsheet?.docId === "TS2" && rijVan(B).hoofdsom === 440000)
  r = await docDelete("TS2")
  ok("removing it: the first termsheet stands again", r.status === 200 && aanvraag(B)?.termsheet?.docId === "TS1" && rijVan(B).hoofdsom === 425000 && rijVan(B).termsheet === true, JSON.stringify([r.status, aanvraag(B)?.termsheet, rijVan(B).hoofdsom, fakeDb.all("documents").map(([id, d]) => [id, d.type, d.aanvraagId, d.updatedAt])]))
  r = await docDelete("TS1")
  ok("removing the last termsheet: the tick Termsheet goes off and the aanvraag has none", r.status === 200 && rijVan(B).termsheet === false && !("termsheet" in (aanvraag(B) || {})))
  ok("the terms on the row stay as they were", rijVan(B).hoofdsom === 425000)
  r = await docDelete("P1")
  ok("removing a pitch changes nothing on the row", r.status === 200 && rijVan(B).hoofdsom === 425000)

  /* ---------- rejecting ---------- */
  activity.length = 0
  r = await aanvraagPatch(B, { status: "afgewezen" })
  row = rijVan(B)
  ok("status Afgewezen by hand: the row leaves the overview, to the list Afgevallen", r.status === 200 && row.status === "archief" && row.lijst === "afgevallen" && row.archiefReden === "afgewezen" && row.archivedAt instanceof Date && row.aanvraagStatus === "afgewezen")
  ok("logged as moved to the archive by the rejection", logged("lening_archived").length === 1 && logged("lening_archived")[0].details.door === "aanvraag afgewezen")
  r = await aanvraagPatch(B, { status: "in_behandeling" })
  row = rijVan(B)
  ok("the status is changed again: the row is back on the overview", row.status === "actief" && !("lijst" in row) && !("archiefReden" in row) && !("archivedAt" in row) && row.aanvraagStatus === "in_behandeling")
  ok("logged as back", logged("lening_restored").length === 1)

  /* ---------- the other way: moving a row on the dashboard ---------- */
  // Where a row stands and the status of its aanvraag say the same thing,
  // whichever of the two a colleague changes (Olivier, 2026-12-07).
  const statusLogs = () => logged("status_changed").filter((a) => a.details.how === "leningenoverzicht")
  activity.length = 0
  const mailsVoor = mails.length
  r = await leningPatch(row.id, { status: "archief", lijst: "afgevallen" })
  ok("a row is put under Afgevallen on the dashboard: the aanvraag is Afgewezen", r.status === 200 && rijVan(B).lijst === "afgevallen" && aanvraag(B)?.status === "afgewezen" && rijVan(B).aanvraagStatus === "afgewezen")
  ok("logged on the aanvraag as a change that came from the overview", statusLogs().length === 1 && statusLogs()[0].details.status === "afgewezen" && statusLogs()[0].targetId === B)
  ok("no mail goes out for it", mails.length === mailsVoor)
  r = await listForAdviser(req("GET", "/api/aanvragen", ADVISER))
  ok("the adviser sees the new status in his own list", ((await r.json()).aanvragen as Row[]).find((x) => x.id === B)?.status === "afgewezen")
  r = await leningPatch(row.id, { status: "archief", lijst: "afgevallen" })
  ok("the same move again changes and logs nothing more", r.status === 200 && statusLogs().length === 1)

  r = await leningPatch(row.id, { status: "actief" })
  ok("the row comes back to the overview: the aanvraag is In behandeling again", r.status === 200 && rijVan(B).status === "actief" && aanvraag(B)?.status === "in_behandeling" && rijVan(B).aanvraagStatus === "in_behandeling")

  r = await leningPatch(row.id, { status: "archief", lijst: "gefund" })
  ok("a row is put under Gefund: the aanvraag is Goedgekeurd", r.status === 200 && rijVan(B).lijst === "gefund" && aanvraag(B)?.status === "goedgekeurd" && rijVan(B).aanvraagStatus === "goedgekeurd")
  r = await leningPatch(row.id, { status: "archief", lijst: "afgevallen" })
  ok("from Gefund to Afgevallen: Afgewezen", aanvraag(B)?.status === "afgewezen" && rijVan(B).aanvraagStatus === "afgewezen")
  r = await leningPatch(row.id, { status: "archief", lijst: "gefund" })
  ok("from Afgevallen to Gefund: Goedgekeurd", aanvraag(B)?.status === "goedgekeurd")
  r = await leningPatch(row.id, { status: "actief" })
  ok("back from Gefund to the overview: the aanvraag stays Goedgekeurd", rijVan(B).status === "actief" && aanvraag(B)?.status === "goedgekeurd")
  r = await leningPatch(row.id, { opmerking: "Gebeld" })
  ok("a change that moves nothing leaves the status alone", aanvraag(B)?.status === "goedgekeurd")
  ok("nothing of the aanvraag but its status was touched", aanvraag(B)?.leningBedrag === "450000" && aanvraag(B)?.naam === "Jan Voorbeeld")

  // And the status in the list of aanvragen moves the row, wherever it stands.
  await leningPatch(row.id, { status: "archief", lijst: "gefund" })
  r = await aanvraagPatch(B, { status: "afgewezen" })
  ok("an aanvraag whose row is under Gefund is rejected: the row goes to Afgevallen", rijVan(B).status === "archief" && rijVan(B).lijst === "afgevallen" && rijVan(B).archiefReden === "afgewezen")
  r = await aanvraagPatch(B, { status: "in_behandeling" })
  ok("its status is changed again: the row is back on the overview", rijVan(B).status === "actief" && !("lijst" in rijVan(B)))
  await leningPatch(row.id, { status: "archief", lijst: "afgevallen" })
  r = await aanvraagPatch(B, { status: "goedgekeurd" })
  ok("a row a colleague put under Afgevallen comes back too when the status is changed", rijVan(B).status === "actief" && aanvraag(B)?.status === "goedgekeurd")
  await leningPatch(row.id, { status: "archief", lijst: "gefund" })
  r = await aanvraagPatch(B, { status: "aanvullend_nodig" })
  ok("a row under Gefund stays there for every status but Afgewezen", rijVan(B).status === "archief" && rijVan(B).lijst === "gefund" && rijVan(B).aanvraagStatus === "aanvullend_nodig")
  await leningPatch(row.id, { status: "actief" })

  // A problem with the aanvraag never fails the move of the row.
  fakeDb.failures = { "update:aanvragen": 1 }
  r = await leningPatch(row.id, { status: "archief", lijst: "afgevallen" })
  ok("the aanvraag cannot be written: the row is moved all the same", r.status === 200 && rijVan(B).lijst === "afgevallen" && aanvraag(B)?.status === "aanvullend_nodig")
  fakeDb.failures = {}
  await leningPatch(row.id, { status: "actief" })
  // A row without an aanvraag moves as before.
  r = await leningPost({ project: "Met de hand" })
  const HAND = (await r.json()).lening.id as string
  activity.length = 0
  r = await leningPatch(HAND, { status: "archief", lijst: "afgevallen" })
  ok("a row without an aanvraag moves and touches no aanvraag", r.status === 200 && rij(HAND)?.lijst === "afgevallen" && statusLogs().length === 0)
  r = await leningPatch(row.id, { status: "archief", lijst: "afgevallen" }, ADVISER)
  ok("an adviser cannot move a row, so cannot change a status that way", r.status === 401 && aanvraag(B)?.status === "aanvullend_nodig")

  // The button Afwijzen (an aanvraag a colleague entered: no mail).
  reset()
  r = await submit(submitReq(ADMIN)); await runAfter()
  const I = fakeDb.all("aanvragen")[0][0] as string
  ok("an aanvraag a colleague enters gets a row too, with the colleague as submitter", rijenVan(I).length === 1 && rijVan(I).indiener === "Bea Beheer" && rijVan(I).kantoor === "")
  const mailsBefore = mails.length
  r = await wijsAf(I, { redenen: ["aflossing"], toelichting: "", afzenderNaam: "Bea Beheer", actie: "geen" })
  ok("the button Afwijzen: the row leaves the overview", r.status === 200 && aanvraag(I)?.status === "afgewezen" && rijVan(I).status === "archief" && rijVan(I).archiefReden === "afgewezen" && rijVan(I).aanvraagStatus === "afgewezen", `${r.status}`)
  ok("and that sent no mail", mails.length === mailsBefore)

  /* ---------- removing the aanvraag ---------- */
  reset()
  await submit(submitReq(ADVISER)); await runAfter()
  const D = fakeDb.all("aanvragen")[0][0] as string
  activity.length = 0
  r = await aanvraagDelete(D)
  ok("the aanvraag is removed", r.status === 200 && aanvraag(D) === undefined)
  ok("its row goes to the list Afgevallen and says why", rijVan(D).status === "archief" && rijVan(D).lijst === "afgevallen" && rijVan(D).archiefReden === "verwijderd" && rijVan(D).aanvraagStatus === "verwijderd" && rijVan(D).project === "Jan Voorbeeld")
  ok("logged", logged("lening_archived").length === 1 && logged("lening_archived")[0].details.door === "aanvraag verwijderd")

  /* ---------- an aanvraag from before this existed ---------- */
  reset()
  seedOld("OUD")
  r = await aanvraagPatch("OUD", { quote: quote({ loanAmount: 200000, looptijdMaanden: 24, rentePct: 7.96 }) })
  ok("a quote-mail for an old aanvraag is saved, and makes no row by itself", r.status === 200 && !!aanvraag("OUD")?.quote && fakeDb.all("leningen").length === 0)
  await pause()
  r = await docSave({ id: "TS-oud", type: "termsheet", name: "Termsheet - Proef Holding B.V.", data: termsheet({ loanParts: [{ amount: 205000, typeLabel: "Lening bij aanvang" }], looptijd: "24 maanden", rentePct: 7.96 }), aanvraagId: "OUD" })
  ok("a termsheet for it is saved and kept on the aanvraag, still no row", r.status === 200 && aanvraag("OUD")?.termsheet?.velden?.hoofdsom === 205000 && fakeDb.all("leningen").length === 0)
  await aanvraagPatch("OUD", { status: "goedgekeurd" })
  ok("a status change makes no row either", fakeDb.all("leningen").length === 0)

  r = await leningPost({ aanvraagId: "OUD" })
  j = await r.json()
  ok("the button makes the row as the aanvraag stands now: the termsheet, both ticks, the status",
    r.status === 200 && j.lening.project === "Proef Holding B.V." && j.lening.hoofdsom === 205000 && j.lening.brutoRente === 7.96 && j.lening.duurMaanden === 24 && j.lening.quote === true && j.lening.termsheet === true && j.lening.aanvraagStatus === "goedgekeurd", JSON.stringify(j.lening))
  ok("with the office and the name on the account", j.lening.kantoor === "Voorbeeldkantoor Teststad" && j.lening.indiener === "Anna Adviseur")
  r = await aanvraagPatch("OUD", { quote: quote({ loanAmount: 210000, looptijdMaanden: 24, rentePct: 8.1 }) })
  ok("from then on it follows the aanvraag", rijVan("OUD").hoofdsom === 210000 && rijVan("OUD").brutoRente === 8.1)

  /* ---------- linking a row that was typed by hand ---------- */
  reset()
  seedOld("O1", { quote: { version: 1, ...quote({ loanAmount: 300000, looptijdMaanden: 36, rentePct: 7.46 }), savedAt: "2026-11-20T08:50:00.000Z", savedBy: "beheer@beheer.test" } })
  seedOld("O2", { naam: "Vera Voorbeeld", bedrijfsnaam: "", leningBedrag: "120000" })
  r = await leningPost({ project: "Proef Holding", hoofdsom: "310k", zekerheid: "1e (2x)", passeerDatum: "2026-12-18", termsheet: true })
  const H = (await r.json()).lening.id as string
  r = await leningPost({ aanvraagId: "O2" })

  r = await leningen("?alleen=aanvragen")
  j = await r.json()
  ok("the list for linking has the aanvragen without a row, and only what is needed to recognise one",
    r.status === 200 && j.aanvragen.length === 1 && j.aanvragen[0].id === "O1" && j.aanvragen[0].naam === "Proef Holding B.V." && j.aanvragen[0].bedrag === 215000 && j.aanvragen[0].status === "in_behandeling" && Object.keys(j.aanvragen[0]).sort().join() === "bedrag,id,ingediend,naam,status", JSON.stringify(j.aanvragen))

  r = await leningPatch(H, { aanvraagId: "bestaat-niet" })
  ok("linking to an aanvraag that does not exist: 404", r.status === 404 && rij(H)?.aanvraagId === "")
  r = await leningPatch(H, { aanvraagId: "O2" })
  j = await r.json()
  ok("linking to an aanvraag that has a row: 409 that says so", r.status === 409 && /hoort al bij een andere regel/.test(j.error) && rij(H)?.aanvraagId === "")
  r = await leningPatch(H, { aanvraagId: "a/b" })
  ok("an aanvraag id with a slash: 400", r.status === 400)
  r = await leningPatch(H, { aanvraagId: 5 })
  ok("an aanvraag id that is no text: 400", r.status === 400)
  r = await leningPatch(H, { aanvraagId: "O1" }, ADVISER)
  ok("an adviser cannot link", r.status === 401 && rij(H)?.aanvraagId === "")

  activity.length = 0
  r = await leningPatch(H, { aanvraagId: "O1" })
  let h = rij(H) as Row
  ok("linking: accepted", r.status === 200 && h.aanvraagId === "O1")
  ok("what was typed stays", h.project === "Proef Holding" && h.hoofdsom === 310000 && h.zekerheid === "1e (2x)" && h.passeerDatum === "2026-12-18" && h.termsheet === true)
  ok("what was empty is filled from the aanvraag", h.brutoRente === 7.46 && h.duurMaanden === 36 && h.ltv !== "")
  ok("a tick only goes on: the quote-mail that is saved ticks Quote", h.quote === true)
  ok("the row knows the status, the office and the person", h.aanvraagStatus === "in_behandeling" && h.kantoor === "Voorbeeldkantoor Teststad" && h.indiener === "Anna Adviseur")
  ok("the aanvraag itself is untouched by linking", aanvraag("O1")?.leningBedrag === "215000" && fakeDb.writes.filter((w) => w.path === "aanvragen/O1" && w.op !== "set").length === 0)
  ok("logged as linked", logged("lening_updated").some((a) => /gekoppeld aan aanvraag/.test(a.details.velden)))
  r = await leningen("?alleen=aanvragen")
  ok("after that nothing is left to link", (await r.json()).aanvragen.length === 0)

  r = await aanvraagPatch("O1", { quote: quote({ loanAmount: 305000, looptijdMaanden: 36, rentePct: 7.46 }) })
  ok("from then on the linked row follows its aanvraag", rij(H)?.hoofdsom === 305000)
  r = await leningPatch(H, { project: "Proef Holding", hoofdsom: "305000", aanvraagId: "O1" })
  ok("saving the form of a linked row with the same aanvraag changes no link", r.status === 200 && rij(H)?.aanvraagId === "O1" && rij(H)?.kantoor === "Voorbeeldkantoor Teststad")

  r = await leningPatch(H, { aanvraagId: "" })
  h = rij(H) as Row
  ok("taking the link away: the row is loose again and keeps its terms", r.status === 200 && h.aanvraagId === "" && !("aanvraagStatus" in h) && !("kantoor" in h) && !("indiener" in h) && h.hoofdsom === 305000 && h.quote === true)
  await aanvraagPatch("O1", { quote: quote({ loanAmount: 999000 }) })
  ok("and no longer follows the aanvraag", rij(H)?.hoofdsom === 305000)

  // Linking a row that already stands in a list, or to an aanvraag that is rejected.
  reset()
  seedOld("K1"); seedOld("K2", { naam: "Vera Voorbeeld", bedrijfsnaam: "" }); seedOld("K3", { naam: "Wim Weg", bedrijfsnaam: "", status: "afgewezen" })
  const maak = async (project: string, naar?: "gefund" | "afgevallen") => {
    const id = (await (await leningPost({ project, hoofdsom: "100k" })).json()).lening.id as string
    if (naar) await leningPatch(id, { status: "archief", lijst: naar })
    return id
  }
  const G = await maak("Proef Holding", "gefund"), AF = await maak("Vera Voorbeeld", "afgevallen"), ACT = await maak("Wim Weg")
  r = await leningPatch(G, { aanvraagId: "K1" })
  ok("a row under Gefund is linked: its aanvraag becomes Goedgekeurd", r.status === 200 && aanvraag("K1")?.status === "goedgekeurd" && rij(G)?.aanvraagStatus === "goedgekeurd" && rij(G)?.lijst === "gefund")
  r = await leningPatch(AF, { aanvraagId: "K2" })
  ok("a row under Afgevallen is linked: its aanvraag becomes Afgewezen", r.status === 200 && aanvraag("K2")?.status === "afgewezen" && rij(AF)?.aanvraagStatus === "afgewezen" && rij(AF)?.lijst === "afgevallen")
  r = await leningPatch(ACT, { aanvraagId: "K3" })
  ok("a row on the overview is linked to a rejected aanvraag: the row goes to Afgevallen", r.status === 200 && rij(ACT)?.status === "archief" && rij(ACT)?.lijst === "afgevallen" && rij(ACT)?.aanvraagStatus === "afgewezen" && aanvraag("K3")?.status === "afgewezen")
  r = await aanvraagPatch("K3", { status: "in_behandeling" })
  ok("and comes back when that aanvraag is no longer rejected", rij(ACT)?.status === "actief")

  /* ---------- rows that were linked before the row kept these details ---------- */
  reset()
  seedOld("L1")
  fakeDb.collection("leningen").doc("OUDE-RIJ").set({ project: "Proef Holding B.V.", hoofdsom: 215000, gefund: false, quote: false, termsheet: false, betaald: false, brutoRente: null, duurMaanden: 48, zekerheid: "", ltv: "", passeerDatum: "", opmerking: "", status: "actief", aanvraagId: "L1", createdAt: new Date("2026-11-27T10:00:00Z") })
  fakeDb.collection("leningen").doc("WEES").set({ project: "Verdwenen Aanvraag", hoofdsom: 100000, status: "actief", aanvraagId: "weg", createdAt: new Date("2026-11-27T10:00:00Z") })
  fakeDb.collection("leningen").doc("HAND").set({ project: "Met de hand", hoofdsom: 100000, status: "actief", aanvraagId: "", createdAt: new Date("2026-11-27T10:00:00Z") })
  fakeDb.writes = []
  r = await leningen()
  j = await r.json()
  const byId = (id: string) => (j.leningen as Row[]).find((l) => l.id === id) as Row
  ok("the first read of the list gives an older linked row its status, office and person", byId("OUDE-RIJ").aanvraagStatus === "in_behandeling" && byId("OUDE-RIJ").kantoor === "Voorbeeldkantoor Teststad" && byId("OUDE-RIJ").indiener === "Anna Adviseur")
  ok("and keeps them on the row", rij("OUDE-RIJ")?.aanvraagStatus === "in_behandeling" && rij("OUDE-RIJ")?.indiener === "Anna Adviseur")
  ok("a row whose aanvraag is gone says so", byId("WEES").aanvraagStatus === "verwijderd")
  ok("a row that was typed by hand is left alone", byId("HAND").aanvraagStatus === "" && !("aanvraagStatus" in (rij("HAND") || {})))
  fakeDb.writes = []
  fakeDb.failures = { "get:aanvragen": 1, "get:users": 1, "get:partnerOrganizations": 1 }
  r = await leningen()
  ok("the second read looks nothing up and writes nothing", r.status === 200 && fakeDb.writes.length === 0 && fakeDb.failures["get:aanvragen"] === 1 && fakeDb.failures["get:users"] === 1)
  fakeDb.failures = {}
  fakeDb.collection("leningen").doc("OUDE-2").set({ project: "Nog een", hoofdsom: 1, status: "actief", aanvraagId: "L1", createdAt: new Date() })
  fakeDb.failures = { "get:aanvragen": 1 }
  r = await leningen()
  j = await r.json()
  ok("when the details cannot be looked up the list still comes", r.status === 200 && j.leningen.length === 4)
  fakeDb.failures = {}

  /* ---------- who submitted, in the list of aanvragen in Beheer ---------- */
  reset()
  seedOld("N1")
  seedOld("N2", { userId: "uidZonderNaam", userEmail: "zonder.naam@voorbeeldkantoor.test" })
  seedOld("N3", { userName: "Naam Bij Indienen" })
  fakeDb.collection("users").doc("uidZonderNaam").set({ email: "zonder.naam@voorbeeldkantoor.test", displayName: "zonder.naam@voorbeeldkantoor.test" })
  r = await listAanvragen(req("GET", "/api/admin/aanvragen", ADMIN))
  j = await r.json()
  const a = (id: string) => (j.aanvragen as Row[]).find((x) => x.id === id) as Row
  ok("an older aanvraag gets the name on the account", r.status === 200 && a("N1").userName === "Anna Adviseur")
  ok("an account whose name is its address has no name", a("N2").userName === "" && a("N2").userEmail === "zonder.naam@voorbeeldkantoor.test")
  ok("a name that came with the aanvraag stands", a("N3").userName === "Naam Bij Indienen")
  await pause()
  ok("the name is kept on the aanvraag, so it is looked up once", aanvraag("N1")?.userName === "Anna Adviseur" && aanvraag("N2")?.userName === "")
  fakeDb.failures = { "get:users": 1 }
  r = await listAanvragen(req("GET", "/api/admin/aanvragen", ADMIN))
  j = await r.json()
  ok("the second time no account is read", r.status === 200 && fakeDb.failures["get:users"] === 1 && a("N1").userName === "Anna Adviseur")
  fakeDb.failures = {}
  seedOld("N4", { userId: "uidWeg", userEmail: "weg@voorbeeldkantoor.test" })
  fakeDb.failures = { "get:users": 1 }
  r = await listAanvragen(req("GET", "/api/admin/aanvragen", ADMIN))
  j = await r.json()
  ok("when the accounts cannot be read the list still comes", r.status === 200 && j.aanvragen.length === 4 && a("N4").userName === "")
  fakeDb.failures = {}
  r = await listForAdviser(req("GET", "/api/aanvragen", ADVISER))
  j = await r.json()
  ok("the adviser's list does not carry the name", (j.aanvragen as Row[]).length > 0 && (j.aanvragen as Row[]).every((x) => !("userName" in x)))

  /* ---------- a problem with the row never fails the action ---------- */
  reset()
  await submit(submitReq(ADVISER)); await runAfter()
  const F = fakeDb.all("aanvragen")[0][0] as string
  fakeDb.failures = { "query:leningen": 1 }
  r = await aanvraagPatch(F, { quote: quote() })
  ok("the overview cannot be read: the quote-mail is still saved", r.status === 200 && !!aanvraag(F)?.quote && rijVan(F).quote === false)
  fakeDb.failures = { "update:leningen": 1 }
  r = await aanvraagPatch(F, { status: "goedgekeurd" })
  ok("the row cannot be written: the status still changes", r.status === 200 && aanvraag(F)?.status === "goedgekeurd" && rijVan(F).aanvraagStatus !== "goedgekeurd")
  fakeDb.failures = { "query:leningen": 1 }
  r = await docSave({ id: "TS-f", type: "termsheet", name: "Termsheet", data: termsheet(), aanvraagId: F })
  ok("the overview cannot be read: the termsheet is still saved", r.status === 200 && !!fakeDb.read("documents", "TS-f"))
  fakeDb.failures = { "query:leningen": 1 }
  r = await aanvraagDelete(F)
  ok("the overview cannot be read: the aanvraag is still removed", r.status === 200 && aanvraag(F) === undefined)
  fakeDb.failures = {}
  r = await aanvraagPatch("bestaat-niet", { status: "goedgekeurd" })
  ok("an aanvraag that does not exist: 404 as before, no row touched", r.status === 404)

  /* ---------- every aanvraag stands on the overview ---------- */
  // Olivier, 2026-12-07: "Haal de knop 'zet op leningoverzicht' weg. Alle
  // aanvragen die binnen komen in het portaal moeten zichtbaar zijn".
  reset()
  seedOld("H1", { status: "ingediend" })
  seedOld("H2", { status: "afgewezen" })
  seedOld("H3", { status: "in_behandeling", quote: { ...quote(), savedAt: "2026-12-01T10:00:00.000Z", savedBy: "collega@langefa.nl" } })
  seedOld("H4")
  r = await leningPost({ aanvraagId: "H4" })
  const h4 = rijVan("H4").id
  activity.length = 0
  const lijst = () => listAanvragen(req("GET", "/api/admin/aanvragen", ADMIN))
  r = await lijst()
  ok("reading the list of aanvragen gives every aanvraag without a row its row", r.status === 200 && rijenVan("H1").length === 1 && rijenVan("H2").length === 1 && rijenVan("H3").length === 1)
  ok("a new one stands on the overview with its office and submitter", rijVan("H1").status === "actief" && rijVan("H1").aanvraagStatus === "ingediend" && rijVan("H1").indiener === "Anna Adviseur" && rijVan("H1").createdBy === "automatisch")
  ok("a rejected one goes straight to the list Afgevallen", rijVan("H2").status === "archief" && rijVan("H2").lijst === "afgevallen" && rijVan("H2").archiefReden === "afgewezen")
  ok("one with a saved quote-mail gets the tick and the terms of the quote", rijVan("H3").quote === true && rijVan("H3").hoofdsom === 400000 && rijVan("H3").aanvraagStatus === "in_behandeling")
  ok("an aanvraag that had a row keeps that one row", rijenVan("H4").length === 1 && rijVan("H4").id === h4)
  ok("each new row is logged as made by the server", logged("lening_created").length === 3 && logged("lening_created").every((l) => l.details.hoe === "automatisch"))
  ok("every aanvraag carries the mark, and nothing else of it changed", ["H1", "H2", "H3", "H4"].every((id) => aanvraag(id)?.leningRij === true) && aanvraag("H1")?.status === "ingediend" && aanvraag("H2")?.status === "afgewezen" && aanvraag("H1")?.leningBedrag === "215000")
  const rijenNa = fakeDb.all("leningen").length
  fakeDb.failures = { "query:leningen": 1 }
  r = await lijst()
  ok("the second time nothing is made and the overview is not even read", r.status === 200 && fakeDb.all("leningen").length === rijenNa && fakeDb.failures["query:leningen"] === 1)
  fakeDb.failures = {}
  // A row a colleague removes does not come back by itself.
  fakeDb.collection("leningen").doc(rijVan("H1").id).delete()
  r = await lijst()
  ok("a row that was removed stays away", rijenVan("H1").length === 0)
  // Two colleagues open the list at the same moment.
  seedOld("H5")
  await Promise.all([lijst(), lijst()])
  ok("two colleagues at once: one row, not two", rijenVan("H5").length === 1)
  // The overview cannot be read: the list still comes, and it is tried again.
  seedOld("H6")
  fakeDb.failures = { "query:leningen": 1 }
  r = await lijst()
  j = await r.json()
  ok("the overview cannot be read: the list of aanvragen still comes, no row, no mark", r.status === 200 && j.aanvragen.length === 6 && rijenVan("H6").length === 0 && aanvraag("H6")?.leningRij === undefined)
  fakeDb.failures = {}
  fakeDb.failures = { "add:leningen": 1 }
  r = await lijst()
  ok("the row cannot be written: the list still comes and the mark is taken back", r.status === 200 && rijenVan("H6").length === 0 && aanvraag("H6")?.leningRij === undefined)
  fakeDb.failures = {}
  r = await lijst()
  ok("the next time it is made", rijenVan("H6").length === 1 && aanvraag("H6")?.leningRij === true)
  // A new aanvraag has its row from the submission; the list only adds the mark.
  r = await submit(submitReq(ADVISER))
  await runAfter()
  const nieuw = (await r.json()).id as string
  const voor = rijenVan(nieuw).length
  r = await lijst()
  ok("a submitted aanvraag keeps the one row it got when it came in", voor === 1 && rijenVan(nieuw).length === 1 && aanvraag(nieuw)?.leningRij === true)
  r = await listForAdviser(req("GET", "/api/aanvragen", ADVISER))
  ok("the adviser's own list still answers", r.status === 200)

  /* ---------- behandelingskosten on the row (2026-12-07) ---------- */
  reset()
  seedOld("K1")
  await lijst()
  ok("a row of an aanvraag without quote or termsheet has no amount", rijVan("K1").behandelingskosten === null)
  r = await aanvraagPatch("K1", { quote: quote({ behandelingskosten: 4500 }) })
  ok("a saved quote-mail carries its behandelingskosten to the row", r.status === 200 && rijVan("K1").behandelingskosten === 4500)
  r = await aanvraagPatch("K1", { quote: quote({ behandelingskosten: 0 }) })
  ok("a quote-mail that names none leaves the amount on the row", rijVan("K1").behandelingskosten === 4500)
  r = await docSave({ id: "TS-k1", type: "termsheet", name: "Termsheet - Proef", data: termsheet({ entreekosten: { afsluit: 6000, opstart: 1500, annulering: 0 } }), status: "concept", aanvraagId: "K1" })
  ok("a saved termsheet carries its afsluitkosten to the row and keeps them on the aanvraag", r.status === 200 && rijVan("K1").behandelingskosten === 6000 && aanvraag("K1")?.termsheet?.velden?.behandelingskosten === 6000)
  r = await leningPatch(rijVan("K1").id, { behandelingskosten: "7.250" })
  ok("an amount typed on the overview is stored", r.status === 200 && rijVan("K1").behandelingskosten === 7250, JSON.stringify(rijVan("K1").behandelingskosten))
  r = await leningPatch(rijVan("K1").id, { behandelingskosten: "veel" })
  ok("nonsense is refused and nothing changes", r.status === 400 && rijVan("K1").behandelingskosten === 7250)
  r = await leningPatch(rijVan("K1").id, { behandelingskosten: "" })
  ok("emptied on the overview: no amount", r.status === 200 && rijVan("K1").behandelingskosten === null)

  // Rows from before a row kept the amount: filled in once, when the list is read.
  reset()
  seedOld("K2", { leningRij: true, quote: { ...quote({ behandelingskosten: 4000 }), savedAt: "2026-12-01T10:00:00.000Z", savedBy: "collega@langefa.nl" } })
  seedOld("K3", { leningRij: true, quote: { ...quote({ behandelingskosten: 4000 }), savedAt: "2026-12-01T10:00:00.000Z", savedBy: "collega@langefa.nl" }, termsheet: { docId: "TS-k3", naam: "Termsheet", savedAt: "2026-12-02T10:00:00.000Z", savedBy: "collega@langefa.nl", velden: { hoofdsom: 425000 } } })
  seedOld("K4", { leningRij: true })
  fakeDb.collection("documents").doc("TS-k3").set({ type: "termsheet", aanvraagId: "K3", name: "Termsheet", data: termsheet({ entreekosten: { afsluit: 5500, opstart: 1500, annulering: 0 } }) })
  for (const id of ["K2", "K3", "K4"]) fakeDb.collection("leningen").doc("rij-" + id).set({ project: "Proef " + id, hoofdsom: 400000, status: "actief", aanvraagId: id, aanvraagStatus: "in_behandeling", kantoor: "", indiener: "" })
  fakeDb.collection("leningen").doc("rij-hand").set({ project: "Met de hand", hoofdsom: 300000, status: "archief", lijst: "gefund", aanvraagId: "" })
  r = await leningen()
  j = await r.json()
  const kosten = (id: string) => (j.leningen as Row[]).find((l) => l.id === id)?.behandelingskosten
  ok("an older row gets the amount of the saved quote-mail", r.status === 200 && kosten("rij-K2") === 4000 && rij("rij-K2")?.behandelingskosten === 4000)
  ok("the termsheet was saved later: its document is read for the amount", kosten("rij-K3") === 5500 && rij("rij-K3")?.behandelingskosten === 5500)
  ok("neither names an amount: none, and that is kept so the row is not looked at again", kosten("rij-K4") === null && rij("rij-K4")?.behandelingskosten === null && "behandelingskosten" in (rij("rij-K4") as Row))
  ok("a row typed by hand is left alone", kosten("rij-hand") === null && !("behandelingskosten" in (rij("rij-hand") as Row)))
  fakeDb.failures = { "get:aanvragen": 1, "get:documents": 1 }
  r = await leningen()
  ok("the second time no aanvraag and no document is read", r.status === 200 && fakeDb.failures["get:aanvragen"] === 1 && fakeDb.failures["get:documents"] === 1)
  fakeDb.failures = {}
  seedOld("K5", { leningRij: true, quote: { ...quote({ behandelingskosten: 3000 }), savedAt: "2026-12-01T10:00:00.000Z", savedBy: "collega@langefa.nl" } })
  fakeDb.collection("leningen").doc("rij-K5").set({ project: "Proef K5", hoofdsom: 400000, status: "actief", aanvraagId: "K5", aanvraagStatus: "in_behandeling", kantoor: "", indiener: "" })
  fakeDb.failures = { "get:aanvragen": 1 }
  r = await leningen()
  j = await r.json()
  ok("the aanvraag cannot be read: the list still comes, without the amount", r.status === 200 && kosten("rij-K5") === null && !("behandelingskosten" in (rij("rij-K5") as Row)))
  fakeDb.failures = {}
  r = await leningen()
  j = await r.json()
  ok("and the next time it is filled in", kosten("rij-K5") === 3000)

  /* ---------- a document that saves itself (2026-12-07) ---------- */
  // Olivier: "Zorg dat aanpassingen die worden gemaakt aan de termsheet en de
  // pitch elke seconden worden opgeslagen". The form sends `auto: true`.
  reset()
  seedOld("S1", { leningRij: true })
  fakeDb.collection("leningen").doc("rij-S1").set({ project: "Proef S1", hoofdsom: 215000, status: "actief", aanvraagId: "S1", aanvraagStatus: "in_behandeling", kantoor: "", indiener: "", behandelingskosten: null })
  const auto = (over: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
    docSave({ id: "TS-s1", type: "termsheet", name: "Termsheet - Jan Voorbeeld", data: termsheet(over), status: "concept", auto: true, ...extra })
  r = await auto({}, { aanvraagId: "S1" })
  ok("the first save by itself makes the document, logs that, and ticks Termsheet on the overview", r.status === 200 && !!fakeDb.read("documents", "TS-s1") && logged("document_created").length === 1 && rij("rij-S1")?.termsheet === true && rij("rij-S1")?.hoofdsom === 425000)
  const standNa = JSON.stringify(aanvraag("S1")?.termsheet)
  const rijNa = JSON.stringify(rij("rij-S1"))
  activity.length = 0
  fakeDb.failures = { "get:aanvragen": 1, "query:leningen": 1 }
  r = await auto({ borrowers: [{ type: "privepersoon", name: "Jan Voorbeeld", address: "Teststraat 12" }] })
  ok("a later save by itself stores what was typed", r.status === 200 && (fakeDb.read("documents", "TS-s1") as Row).data.borrowers[0].address === "Teststraat 12")
  ok("without a line in the activity log", activity.length === 0)
  ok("and without reading the aanvraag or the overview when the terms are the same", fakeDb.failures["get:aanvragen"] === 1 && fakeDb.failures["query:leningen"] === 1 && JSON.stringify(aanvraag("S1")?.termsheet) === standNa && JSON.stringify(rij("rij-S1")) === rijNa)
  fakeDb.failures = {}
  r = await auto({ borrowers: [{ type: "privepersoon", name: "Jan Voorbeeld", address: "Teststraat 12" }], rentePct: 8.75 })
  ok("a changed rate is carried to the overview by a save by itself too", r.status === 200 && rij("rij-S1")?.brutoRente === 8.75 && logged("lening_updated").length === 1 && logged("document_updated").length === 0)
  r = await auto({ borrowers: [{ type: "privepersoon", name: "Jan Voorbeeld", address: "Teststraat 12" }], rentePct: 8.75, loanParts: [{ amount: 500000, typeLabel: "Lening bij aanvang" }] })
  ok("and a changed hoofdsom", rij("rij-S1")?.hoofdsom === 500000)
  r = await docSave({ id: "TS-s1", type: "termsheet", name: "Termsheet - Jan Voorbeeld", data: termsheet({ rentePct: 8.75, loanParts: [{ amount: 500000, typeLabel: "Lening bij aanvang" }] }), status: "concept" })
  ok("the button Opslaan still logs the change and writes the summary on the aanvraag", r.status === 200 && logged("document_updated").length === 1 && JSON.stringify(aanvraag("S1")?.termsheet) !== standNa)
  r = await docSave({ id: "P-s1", type: "pitch", name: "Pitch - Jan Voorbeeld", data: { geldnemers: [{ name: "Jan Voorbeeld" }] }, auto: true, aanvraagId: "S1" })
  const pitchLogs = logged("document_created").length
  r = await docSave({ id: "P-s1", type: "pitch", name: "Pitch - Jan Voorbeeld", data: { geldnemers: [{ name: "Jan Voorbeeld" }, { name: "Piet Proef" }] }, auto: true })
  ok("a pitch saves itself too: made once, changed without a log line, the overview untouched", r.status === 200 && pitchLogs === 1 && logged("document_created").length === 1 && (fakeDb.read("documents", "P-s1") as Row).data.geldnemers.length === 2 && rij("rij-S1")?.hoofdsom === 500000)
  r = await docSave({ id: "TS-s1", type: "termsheet", name: "X", data: termsheet(), auto: true }, ADVISER)
  ok("an adviser cannot save a document, by itself or otherwise", r.status === 401 || r.status === 403)

  console.log(fails === 0 ? "\nALL PASS" : `\n${fails} FAILED`)
  process.exit(fails === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); process.exit(1) })
