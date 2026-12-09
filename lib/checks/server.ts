// The checklist of an aanvraag on the server: reading what the rules need,
// keeping the log and asking the registers. See lib/checks/index.ts.
//
// Everything is kept under the aanvraag, in aanvragen/{id}/checklijst, one
// document per line of the log. On the aanvraag itself the checklist writes
// one field, checklijstStand: how many warnings are open, for the card. No
// other field of the aanvraag and no other collection is changed.

import { adminDb } from "@/lib/firebase-admin"
import { leesRecord, STUKKEN, type StukRecord } from "@/lib/dossier-uitlezen"
import { deriveSubjects, type ScanSubject } from "@/lib/scan-subjects"
import { screenSanctionsDetailed, topicSoorten } from "@/lib/sanctions-screen"
import { checkCurateleDetailed, splitDutchName, splitSurnameField } from "@/lib/ccbr"
import { checkInsolventieBedrijfDetailed, checkInsolventieDetailed } from "@/lib/cir"
import { beoordeel, gelijkAan, isBedrijf, type Context, type Eerder } from "@/lib/checks/regels"
import { ACTIEVE_CHECKS, ACTIEVE_ONDERDELEN, historieVan, laatsteRegisters, nieuweRegels, standVan, totalen } from "@/lib/checks/stand"
import { UITKOMSTEN, type Bronnen, type CheckStand, type KaartStand, type LogRegel, type Onderdeel, type RegisterSubject, type TeRaadplegen, type Totalen, type Uitkomst } from "@/lib/checks/types"

export const CHECKLIJST = "checklijst"
const MAX_TEKST = 1000
// The registers are asked per name and the sanctions screening is paid per
// name: no more names in one go than an aanvraag can have.
export const MAX_SUBJECTEN = 10
const MAX_NAAM = 120
// Where the Kadaster keeps what was ordered for an aanvraag
// (app/api/admin/aanvragen/[id]/kadaster/product/route.ts). Read only here.
const KADASTER_PRODUCTEN = "kadaster_producten"

/** What the screen gets. */
export interface Antwoord {
  onderdelen: Onderdeel[]
  checks: CheckStand[]
  totalen: Totalen
  zakelijk: boolean
  /** When the registers were last asked for this aanvraag, by whom, about whom. */
  registers: { op: number; door: string; namen: string[] } | null
  /**
   * Who the registers would be asked about now: the list of the last time
   * when they were asked before, else the persons and the company of the
   * aanvraag. The screen shows it before the click and a colleague can
   * correct it.
   */
  teRaadplegen: TeRaadplegen[]
  /** The same list as the aanvraag itself gives it, to go back to. */
  uitAanvraag: TeRaadplegen[]
  /** What was fetched when: the documents, the Kadaster, an earlier achtergrondcheck. */
  bronnen: Bronnen
  /** The state for the card of the aanvraag. */
  kaart: KaartStand
}

export type Fout = { fout: string; status: number }

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "")
const isGetal = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v)

// A line as it was stored, or null when it is not one. Nothing that is read
// back is trusted to have the right shape.
function alsRegel(d: Record<string, unknown> | undefined): LogRegel | null {
  if (!d || !isGetal(d.op)) return null
  const door = str(d.door)
  if (d.soort === "registers" && Array.isArray(d.subjecten)) return { soort: "registers", subjecten: d.subjecten as RegisterSubject[], door, op: d.op }
  if (!isGetal(d.check)) return null
  if (d.soort === "aftekening") return { soort: "aftekening", check: d.check, tekst: str(d.tekst), door, op: d.op }
  if (d.soort === "uitkomst" && UITKOMSTEN.includes(d.uitkomst as Uitkomst) && (d.bron === "systeem" || d.bron === "hand")) {
    return { soort: "uitkomst", check: d.check, uitkomst: d.uitkomst as Uitkomst, tekst: str(d.tekst), bron: d.bron, door, op: d.op }
  }
  return null
}

// Firestore refuses undefined. What the registers answer has optional fields.
const zonderUndefined = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T

interface Geladen {
  aanvraag: Record<string, unknown>
  log: LogRegel[]
  schrijf: (regels: LogRegel[]) => Promise<void>
  stukken: () => Promise<StukRecord[]>
  kadaster: () => Promise<Bronnen["kadaster"]>
  bewaarKaart: (stand: KaartStand) => Promise<void>
}

async function laad(aanvraagId: string): Promise<Geladen | null> {
  const ref = adminDb.collection("aanvragen").doc(aanvraagId)
  const snap = await ref.get()
  if (!snap.exists) return null
  const col = ref.collection(CHECKLIJST)
  const log = (await col.get()).docs.map((d) => alsRegel(d.data())).filter((r): r is LogRegel => r !== null)
  return {
    aanvraag: snap.data() || {},
    log,
    schrijf: async (regels) => { await Promise.all(regels.map((r) => col.add(zonderUndefined(r)))) },
    stukken: async () => (await ref.collection(STUKKEN).get()).docs.map((d) => leesRecord(d.id, d.data())).filter((r): r is StukRecord => r !== null),
    // What was delivered and when; never a reason for the list not to open.
    kadaster: async () => {
      try {
        const op = (await ref.collection(KADASTER_PRODUCTEN).get()).docs
          .map((d) => d.data() || {})
          .filter((d) => d.geleverd === true)
          .map((d) => (isGetal(d.gekochtOp) ? d.gekochtOp : 0))
        return { producten: op.length, laatst: op.length ? Math.max(...op) || null : null }
      } catch {
        return { producten: 0, laatst: null }
      }
    },
    bewaarKaart: async (stand) => { await ref.update({ checklijstStand: stand }) },
  }
}

const ms = (v: unknown): number | null => {
  if (isGetal(v)) return v
  const d = v instanceof Date ? v : (v as { toDate?: () => Date } | null)?.toDate?.()
  return d instanceof Date && Number.isFinite(d.getTime()) ? d.getTime() : null
}

// What was fetched when, from what the aanvraag and the Kadaster hold.
async function bronnenVan(g: Geladen): Promise<Bronnen> {
  const a = g.aanvraag
  const scans = Array.isArray(a.reputationScanResults) ? a.reputationScanResults as { result?: { zonderAi?: unknown } | null }[] : []
  const eenScan = a.reputationScanResult as { zonderAi?: unknown } | null | undefined
  const heeftScan = scans.length > 0 || !!eenScan
  return {
    stukken: {
      map: !!str(a.driveFolderId),
      status: str(a.analysisStatus) || null,
      gelezenOp: isGetal(a.analysisReadyAt) ? a.analysisReadyAt : null,
      aantal: isGetal(a.documentsProcessed) ? a.documentsProcessed : 0,
      over: isGetal(a.analysisRest) ? a.analysisRest : 0,
      fout: a.analysisStatus === "error" ? str(a.analysisError) || "Het lezen van de stukken is niet gelukt." : null,
    },
    kadaster: await g.kadaster(),
    achtergrondcheck: heeftScan
      ? { op: ms(a.reputationScanCompleted), zonderAi: scans.length > 0 ? scans.every((s) => s?.result?.zonderAi === true) : eenScan?.zonderAi === true }
      : null,
  }
}

/* ---------- who the registers are asked about ---------- */

// First name and surname of a full name, for the two boxes on the screen. The
// surname as the applicant gave it goes first; without it the name is split
// the Dutch way (van der Meer stays together).
function splitsNaam(volledig: string, achternaam?: string): { voornaam: string; achternaam: string } {
  const naam = volledig.trim().replace(/\s+/g, " ")
  let achter = (achternaam || "").trim().replace(/\s+/g, " ")
  if (!achter || !naam.toLowerCase().endsWith(achter.toLowerCase())) {
    const d = splitDutchName(naam)
    achter = achter || [d.voorvoegsel, d.achternaam].filter(Boolean).join(" ")
  }
  const voor = achter && naam.toLowerCase().endsWith(achter.toLowerCase()) ? naam.slice(0, naam.length - achter.length).trim() : ""
  return { voornaam: voor, achternaam: achter }
}

function opScherm(type: unknown, naam: string, achternaam: string | undefined, dob: string | undefined, kvkNummer: string | undefined): TeRaadplegen {
  if (type === "natural_person") return { type: "natural_person", naam, ...splitsNaam(naam, achternaam), geboortedatum: dob || "", kvkNummer: "" }
  return { type: "legal_entity", naam, voornaam: "", achternaam: "", geboortedatum: "", kvkNummer: kvkNummer || "" }
}

const uitAanvraag = (aanvraag: Record<string, unknown>): TeRaadplegen[] =>
  deriveSubjects(aanvraag).map((s) => opScherm(s.type, s.fullName, s.surname, s.dob, s.kvkNummer))

// The list a colleague sent back, checked field by field. Nothing of it is
// trusted: only a type, names, a date and a KvK number come through.
function leesSubjecten(v: unknown): ScanSubject[] | Fout {
  if (!Array.isArray(v)) return { fout: "De lijst met personen en bedrijven is niet te lezen.", status: 400 }
  const kort = (x: unknown) => str(x).replace(/\s+/g, " ").slice(0, MAX_NAAM)
  const uit: ScanSubject[] = []
  for (const rij of v) {
    if (!rij || typeof rij !== "object") continue
    const o = rij as Record<string, unknown>
    if (o.type === "natural_person") {
      const achternaam = kort(o.achternaam)
      const fullName = kort(o.naam) || [kort(o.voornaam), achternaam].filter(Boolean).join(" ")
      if (!fullName) continue
      const dob = kort(o.geboortedatum).slice(0, 20)
      uit.push({ type: "natural_person", fullName, ...(achternaam ? { surname: achternaam } : {}), ...(dob ? { dob } : {}) })
    } else if (o.type === "legal_entity") {
      const fullName = kort(o.naam)
      if (!fullName) continue
      const kvkNummer = str(o.kvkNummer).replace(/\D/g, "").slice(0, 8)
      uit.push({ type: "legal_entity", fullName, company: fullName, ...(kvkNummer ? { kvkNummer } : {}) })
    }
  }
  if (uit.length === 0) return { fout: "Vul van minstens een persoon of bedrijf de naam in.", status: 400 }
  if (uit.length > MAX_SUBJECTEN) return { fout: `Niet meer dan ${MAX_SUBJECTEN} personen en bedrijven per keer.`, status: 400 }
  return uit
}

/** The warnings nobody signed off and what is not known, for the card. */
export function kaartVan(checks: CheckStand[], op: number): KaartStand {
  return {
    stop: checks.filter((c) => c.open && c.uitkomst === "stop").length,
    letOp: checks.filter((c) => c.open && c.uitkomst === "let_op").length,
    onbekend: checks.filter((c) => c.uitkomst === "onbekend").length,
    op,
  }
}

// Keeps the state for the card on the aanvraag, only when it is another state
// than the one that is there. A failure here never stops the list itself.
async function bewaarKaart(g: Geladen, kaart: KaartStand): Promise<void> {
  const oud = g.aanvraag.checklijstStand as Partial<KaartStand> | undefined
  if (oud && oud.stop === kaart.stop && oud.letOp === kaart.letOp && oud.onbekend === kaart.onbekend) return
  try {
    await g.bewaarKaart(kaart)
  } catch (err) {
    console.error("[checklijst] the state for the card was not kept:", err instanceof Error ? err.message : "unknown")
  }
}

function datumVan(v: unknown): string {
  const d = (v as { toDate?: () => Date } | null)?.toDate?.()
  return d instanceof Date ? d.toISOString().slice(0, 10) : ""
}

// The other aanvragen in the portal that share a person, a company or an
// onderpand with this one (check 114).
async function eerderGezien(aanvraagId: string, aanvraag: Record<string, unknown>): Promise<Eerder[]> {
  const alle = await adminDb.collection("aanvragen").get()
  const uit: Eerder[] = []
  for (const doc of alle.docs) {
    if (doc.id === aanvraagId) continue
    const ander = doc.data() || {}
    const gelijk = gelijkAan(aanvraag, ander)
    if (gelijk.length === 0) continue
    uit.push({ naam: str(ander.bedrijfsnaam) || str(ander.naam) || "een andere aanvraag", datum: datumVan(ander.createdAt), gelijk, afgewezen: ander.status === "afgewezen" })
  }
  return uit.sort((a, b) => b.datum.localeCompare(a.datum))
}

// `nu`: the moment of a change, kept with the state for the card. Without it
// (reading only) nothing is written.
async function antwoord(g: Geladen, log: LogRegel[], nu?: number): Promise<Antwoord> {
  const checks = standVan(log)
  const reg = laatsteRegisters(log)
  const oudOp = (g.aanvraag.checklijstStand as Partial<KaartStand> | undefined)?.op
  const kaart = kaartVan(checks, nu ?? (isGetal(oudOp) ? oudOp : 0))
  if (nu !== undefined) await bewaarKaart(g, kaart)
  const vanAanvraag = uitAanvraag(g.aanvraag)
  return {
    onderdelen: ACTIEVE_ONDERDELEN,
    checks,
    totalen: totalen(checks),
    zakelijk: isBedrijf(g.aanvraag),
    registers: reg ? { op: reg.op, door: reg.door, namen: reg.subjecten.map((s) => s.naam) } : null,
    teRaadplegen: reg && reg.subjecten.length ? reg.subjecten.map((s) => opScherm(s.type, str(s.naam), s.achternaam, s.dob, s.kvkNummer)) : vanAanvraag,
    uitAanvraag: vanAanvraag,
    bronnen: await bronnenVan(g),
    kaart,
  }
}

/** The checklist as it stands. Reads only. */
export async function standVoor(aanvraagId: string): Promise<Antwoord | null> {
  const g = await laad(aanvraagId)
  return g ? antwoord(g, g.log) : null
}

// Runs the rules on what is held now and adds a line for what changed.
async function werkLogBij(aanvraagId: string, g: Geladen, nu: number): Promise<LogRegel[]> {
  const reg = laatsteRegisters(g.log)
  const ctx: Context = {
    nu,
    aanvraag: g.aanvraag,
    stukken: await g.stukken(),
    registers: reg ? { subjecten: reg.subjecten, op: reg.op } : null,
    eerder: await eerderGezien(aanvraagId, g.aanvraag),
  }
  const erbij = nieuweRegels(beoordeel(ctx), g.log, nu)
  if (erbij.length) await g.schrijf(erbij)
  return [...g.log, ...erbij]
}

/**
 * Brings the checklist up to date with the data the portal holds: the
 * aanvraag, the documents that were read, the last answer of the registers,
 * the last achtergrondcheck. Asks nothing outside the portal and costs
 * nothing. Safe to call again: without a change nothing is written.
 */
export async function werkBij(aanvraagId: string, nu = Date.now()): Promise<Antwoord | null> {
  const g = await laad(aanvraagId)
  if (!g) return null
  return antwoord(g, await werkLogBij(aanvraagId, g, nu), nu)
}

// What the registers answered about one subject, as it is kept: the candidates
// of the sanctions screening that are on a list the rules look at, no more.
async function vraagRegisters(s: ScanSubject): Promise<RegisterSubject> {
  const persoon = s.type === "natural_person"
  const naam = s.surname ? splitSurnameField(s.surname) : splitDutchName(s.fullName)
  const zonderDatum = { result: null, error: "Geen geboortedatum in de aanvraag. Het register zoekt op achternaam en geboortedatum." }
  const [sancties, curatele, insolventie] = await Promise.all([
    screenSanctionsDetailed(s),
    persoon ? (s.dob ? checkCurateleDetailed({ ...naam, geboortedatum: s.dob }) : Promise.resolve(zonderDatum)) : Promise.resolve(null),
    persoon
      ? (s.dob ? checkInsolventieDetailed({ ...naam, geboortedatum: s.dob }) : Promise.resolve(zonderDatum))
      : checkInsolventieBedrijfDetailed({ kvkNummer: s.kvkNummer, naam: s.company || s.fullName }),
  ])
  const kort = sancties.result
    ? { ...sancties.result, candidates: sancties.result.candidates.filter((c) => topicSoorten(c.topics).length > 0).slice(0, 10) }
    : null
  return {
    naam: s.fullName,
    type: persoon ? "natural_person" : "legal_entity",
    ...(s.dob ? { dob: s.dob } : {}),
    ...(persoon && s.surname ? { achternaam: s.surname } : {}),
    ...(!persoon && s.kvkNummer ? { kvkNummer: s.kvkNummer } : {}),
    sancties: { result: kort, error: sancties.error },
    curatele: curatele ? { result: curatele.result ? { ...curatele.result, treffers: curatele.result.treffers.slice(0, 10) } : null, error: curatele.error } : null,
    insolventie: { result: insolventie.result, error: insolventie.error },
  }
}

/**
 * Asks the three registers about the persons and the company of the aanvraag,
 * keeps the answers in the log and brings the checklist up to date. Only on a
 * click of a colleague: the sanctions screening costs money per name.
 *
 * `lijst`: the persons and companies as the colleague corrected them on the
 * screen. Without it: the ones the aanvraag itself gives. One run asks every
 * register once per name; the list and the report both rest on that one run.
 */
export async function raadpleegRegisters(aanvraagId: string, door: string, lijst?: unknown, nu = Date.now()): Promise<Antwoord | Fout | null> {
  const g = await laad(aanvraagId)
  if (!g) return null
  const subjecten = lijst === undefined || lijst === null ? deriveSubjects(g.aanvraag) : leesSubjecten(lijst)
  if (!Array.isArray(subjecten)) return subjecten
  if (subjecten.length === 0) return { fout: "In de aanvraag staat geen naam van een persoon of bedrijf om te zoeken.", status: 400 }
  const antwoorden = await Promise.all(subjecten.map(vraagRegisters))
  const regel: LogRegel = { soort: "registers", subjecten: antwoorden, door, op: nu }
  await g.schrijf([regel])
  const metRegisters = { ...g, log: [...g.log, regel] }
  return antwoord(g, await werkLogBij(aanvraagId, metRegisters, nu), nu)
}

const kenCheck = (nr: unknown): nr is number => isGetal(nr) && ACTIEVE_CHECKS.some((c) => c.nr === nr)

/**
 * A colleague gives the outcome of a check by hand. Not where the system has
 * a warning standing: that one is signed off (tekenAf), not replaced.
 */
export async function beoordeelMetDeHand(aanvraagId: string, check: unknown, uitkomst: unknown, tekst: unknown, door: string, nu = Date.now()): Promise<Antwoord | Fout | null> {
  if (!kenCheck(check)) return { fout: "Deze controle bestaat niet.", status: 400 }
  if (!UITKOMSTEN.includes(uitkomst as Uitkomst)) return { fout: "Kies een uitkomst.", status: 400 }
  const notitie = str(tekst).slice(0, MAX_TEKST)
  if ((uitkomst === "let_op" || uitkomst === "stop") && notitie.length < 3) return { fout: "Schrijf erbij waar op gelet moet worden.", status: 400 }
  const g = await laad(aanvraagId)
  if (!g) return null
  const nu0 = standVan(g.log).find((c) => c.nr === check)!
  if (nu0.van === "systeem" && (nu0.uitkomst === "let_op" || nu0.uitkomst === "stop")) {
    return { fout: "Dit is een waarschuwing van het systeem. Die kun je aftekenen met een toelichting, niet vervangen.", status: 409 }
  }
  const regel: LogRegel = { soort: "uitkomst", check, uitkomst: uitkomst as Uitkomst, tekst: notitie, bron: "hand", door, op: nu }
  await g.schrijf([regel])
  return antwoord(g, [...g.log, regel], nu)
}

/** A colleague signs off a warning (let op or stop) with a note. */
export async function tekenAf(aanvraagId: string, check: unknown, tekst: unknown, door: string, nu = Date.now()): Promise<Antwoord | Fout | null> {
  if (!kenCheck(check)) return { fout: "Deze controle bestaat niet.", status: 400 }
  const notitie = str(tekst).slice(0, MAX_TEKST)
  if (notitie.length < 3) return { fout: "Schrijf erbij waarom dit akkoord is.", status: 400 }
  const g = await laad(aanvraagId)
  if (!g) return null
  const nu0 = standVan(g.log).find((c) => c.nr === check)!
  if (nu0.uitkomst !== "let_op" && nu0.uitkomst !== "stop") return { fout: "Bij deze controle staat geen waarschuwing om af te tekenen.", status: 409 }
  const regel: LogRegel = { soort: "aftekening", check, tekst: notitie, door, op: nu }
  await g.schrijf([regel])
  return antwoord(g, [...g.log, regel], nu)
}

/** The lines of one check, oldest first. */
export async function historieVoor(aanvraagId: string, check: unknown): Promise<{ regels: ReturnType<typeof historieVan> } | Fout | null> {
  if (!kenCheck(check)) return { fout: "Deze controle bestaat niet.", status: 400 }
  const g = await laad(aanvraagId)
  return g ? { regels: historieVan(g.log, check) } : null
}
