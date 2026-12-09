// The checklist of an aanvraag on the server: reading what the rules need,
// keeping the log and asking the registers. See lib/checks/index.ts.
//
// Everything is kept under the aanvraag, in aanvragen/{id}/checklijst, one
// document per line of the log. Nothing in the aanvraag itself or in any
// other collection is changed by the checklist.

import { adminDb } from "@/lib/firebase-admin"
import { leesRecord, STUKKEN, type StukRecord } from "@/lib/dossier-uitlezen"
import { deriveSubjects, type ScanSubject } from "@/lib/scan-subjects"
import { screenSanctionsDetailed, topicSoorten } from "@/lib/sanctions-screen"
import { checkCurateleDetailed, splitDutchName, splitSurnameField } from "@/lib/ccbr"
import { checkInsolventieBedrijfDetailed, checkInsolventieDetailed } from "@/lib/cir"
import { beoordeel, gelijkAan, isBedrijf, type Context, type Eerder } from "@/lib/checks/regels"
import { ACTIEVE_CHECKS, ACTIEVE_ONDERDELEN, historieVan, laatsteRegisters, nieuweRegels, standVan, totalen } from "@/lib/checks/stand"
import { UITKOMSTEN, type CheckStand, type LogRegel, type Onderdeel, type RegisterSubject, type Totalen, type Uitkomst } from "@/lib/checks/types"

export const CHECKLIJST = "checklijst"
const MAX_TEKST = 1000

/** What the screen gets. */
export interface Antwoord {
  onderdelen: Onderdeel[]
  checks: CheckStand[]
  totalen: Totalen
  zakelijk: boolean
  /** When the registers were last asked for this aanvraag, by whom, about whom. */
  registers: { op: number; door: string; namen: string[] } | null
  /** Who the registers would be asked about now, so the screen can say it before the click. */
  teRaadplegen: { naam: string; bedrijf: boolean; geboortedatum: boolean }[]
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

function antwoord(aanvraag: Record<string, unknown>, log: LogRegel[]): Antwoord {
  const checks = standVan(log)
  const reg = laatsteRegisters(log)
  return {
    onderdelen: ACTIEVE_ONDERDELEN,
    checks,
    totalen: totalen(checks),
    zakelijk: isBedrijf(aanvraag),
    registers: reg ? { op: reg.op, door: reg.door, namen: reg.subjecten.map((s) => s.naam) } : null,
    teRaadplegen: deriveSubjects(aanvraag).map((s) => ({ naam: s.fullName, bedrijf: s.type !== "natural_person", geboortedatum: !!s.dob })),
  }
}

/** The checklist as it stands. Reads only. */
export async function standVoor(aanvraagId: string): Promise<Antwoord | null> {
  const g = await laad(aanvraagId)
  return g ? antwoord(g.aanvraag, g.log) : null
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
  return antwoord(g.aanvraag, await werkLogBij(aanvraagId, g, nu))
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
    sancties: { result: kort, error: sancties.error },
    curatele: curatele ? { result: curatele.result ? { ...curatele.result, treffers: curatele.result.treffers.slice(0, 10) } : null, error: curatele.error } : null,
    insolventie: { result: insolventie.result, error: insolventie.error },
  }
}

/**
 * Asks the three registers about the persons and the company of the aanvraag,
 * keeps the answers in the log and brings the checklist up to date. Only on a
 * click of a colleague: the sanctions screening costs money per name.
 */
export async function raadpleegRegisters(aanvraagId: string, door: string, nu = Date.now()): Promise<Antwoord | Fout | null> {
  const g = await laad(aanvraagId)
  if (!g) return null
  const subjecten = deriveSubjects(g.aanvraag)
  if (subjecten.length === 0) return { fout: "In de aanvraag staat geen naam van een persoon of bedrijf om te zoeken.", status: 400 }
  const antwoorden = await Promise.all(subjecten.map(vraagRegisters))
  const regel: LogRegel = { soort: "registers", subjecten: antwoorden, door, op: nu }
  await g.schrijf([regel])
  const metRegisters = { ...g, log: [...g.log, regel] }
  return antwoord(g.aanvraag, await werkLogBij(aanvraagId, metRegisters, nu))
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
  return antwoord(g.aanvraag, [...g.log, regel])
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
  return antwoord(g.aanvraag, [...g.log, regel])
}

/** The lines of one check, oldest first. */
export async function historieVoor(aanvraagId: string, check: unknown): Promise<{ regels: ReturnType<typeof historieVan> } | Fout | null> {
  if (!kenCheck(check)) return { fout: "Deze controle bestaat niet.", status: 400 }
  const g = await laad(aanvraagId)
  return g ? { regels: historieVan(g.log, check) } : null
}
