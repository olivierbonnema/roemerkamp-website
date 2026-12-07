// Keeps the row of a loan on the dashboard of Beheer in step with its aanvraag.
//
// Olivier, 2026-12-04: "Kan je de aanvragen die binnenkomen via het portaal (en
// de status daarvan) koppelen aan het overzicht? Dus dat alles wat er gebeurt
// terug komt in het overzicht van de status van de leningen."
//
// What is carried to the row, and from which route:
//   a new aanvraag            -> a new row, phase "Recent ontvangen"   (submit-aanvraag)
//   a quote-mail is saved     -> tick Quote, hoofdsom, rente, duur,
//                                zekerheid and LTV of the quote        (admin/aanvragen/[id])
//   the quote-mail is removed -> tick Quote off                        (admin/aanvragen/[id])
//   a termsheet is saved      -> tick Termsheet, the same fields from
//                                the termsheet                         (admin/documents)
//   the termsheet is removed  -> tick Termsheet off, when it was the
//                                last one of the aanvraag              (admin/documents/[id])
//   the status changes        -> the status on the row                 (admin/aanvragen/[id], afwijzen)
//   the aanvraag is rejected  -> the row goes to the list "Afgevallen"; it
//                                comes back when the status is changed again
//   the aanvraag is removed   -> the row goes to the list "Afgevallen" (admin/aanvragen/[id])
//
// The other way round, since 2026-12-07 (Olivier: "zorg dat de statussen van de
// aanvragen gelinkt worden door het hele portaal. Als we nu de status in het
// dashboard aanpassen komt deze niet door in de 'aanvragen' tab"; asked whether
// the adviser must see it too: yes):
//   a row is put under Afgevallen   -> the aanvraag gets the status "afgewezen"
//   a row is put under Gefund       -> the aanvraag gets the status "goedgekeurd"
//   a row comes back from Afgevallen-> an aanvraag that is "afgewezen" goes to
//                                      "in_behandeling"                (admin/leningen/[id])
// No mail goes out for any of these, as for a status chosen in the list of
// aanvragen. So one thing holds everywhere: a row stands under Afgevallen
// exactly when its aanvraag is "afgewezen".
//
// The terms of an aanvraag are never changed from the overview. A field that is
// typed on the overview stays until the next quote-mail or termsheet is saved;
// the last change wins.
//
// Every aanvraag has a row (Olivier, 2026-12-07: "Haal de knop 'zet op
// leningoverzicht' weg. Alle aanvragen die binnen komen in het portaal moeten
// zichtbaar zijn"). A new aanvraag gets it when it is submitted. An aanvraag
// that has none, because it is older than this or because that step failed,
// gets it the next time a colleague opens Beheer > Aanvragen
// (`rijenVoorAanvragen`). That happens once per aanvraag: the aanvraag keeps a
// mark (`leningRij`), so a row a colleague removes or links elsewhere does not
// come back by itself.
//
// Nothing here may ever break the action it follows: the aanvraag is saved, the
// quote is saved, the status is changed. Every function catches its own errors.

import { FieldValue } from "firebase-admin/firestore"
import { adminDb } from "@/lib/firebase-admin"
import { logActivity } from "@/lib/activity-log"
import { leningenGewijzigd } from "@/lib/leningen-stand"
import {
  LENINGEN_COLLECTION, lijstVan, leningFromAanvraag, leningVeldenUitQuote, leningVeldenUitTermsheet, waardeUitQuote,
  type LeningPatch, type TermsheetStand,
} from "@/lib/leningen"

type Data = Record<string, unknown>
export interface Wie { uid: string; email: string }

// Who a change by the server is put down to on the row.
const AUTOMATISCH = "automatisch"
export const ARCHIEF_AFGEWEZEN = "afgewezen"
export const ARCHIEF_VERWIJDERD = "verwijderd"

const tekst = (v: unknown) => (typeof v === "string" ? v.trim() : "")

async function veilig(wat: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn()
  } catch (err) {
    console.error(`[lening-koppeling] ${wat} mislukt:`, err)
  }
}

async function rijenVan(aanvraagId: string) {
  return (await adminDb.collection(LENINGEN_COLLECTION).where("aanvraagId", "==", aanvraagId).get()).docs
}

/**
 * The office an aanvraag came through and the person who submitted it, as text
 * for the row. The name is the one stored with the aanvraag (`userName`, since
 * 2026-12-04), otherwise the name on the account, otherwise the address.
 */
export async function herkomstVan(aanvraag: Data): Promise<{ kantoor: string; indiener: string }> {
  let kantoor = ""
  const orgId = tekst(aanvraag.partnerOrgId)
  if (orgId) {
    try {
      const org = await adminDb.collection("partnerOrganizations").doc(orgId).get()
      kantoor = tekst(org.data()?.name)
    } catch { /* the row does without the name of the office */ }
  }
  let indiener = tekst(aanvraag.userName)
  const uid = tekst(aanvraag.userId)
  if (!indiener && uid) {
    try {
      const user = await adminDb.collection("users").doc(uid).get()
      const naam = tekst(user.data()?.displayName)
      if (naam && !naam.includes("@")) indiener = naam
    } catch { /* the address will do */ }
  }
  if (!indiener) indiener = tekst(aanvraag.userEmail)
  return { kantoor: kantoor.slice(0, 120), indiener: indiener.slice(0, 120) }
}

/** What a row knows of its aanvraag besides the terms. */
async function aanvraagOpRij(aanvraag: Data): Promise<Data> {
  return { aanvraagStatus: tekst(aanvraag.status) || "ingediend", ...(await herkomstVan(aanvraag)) }
}

async function log(action: "lening_created" | "lening_updated" | "lening_archived" | "lening_restored", wie: Wie, targetId: string, details: Record<string, string>) {
  await logActivity({ action, userId: wie.uid, userEmail: wie.email, targetId, targetType: "lening", details: { ...details, hoe: AUTOMATISCH } })
}

/**
 * A row for an aanvraag, made by the server. Used for a new aanvraag and for
 * an aanvraag that has no row yet (`rijenVoorAanvragen`). Returns the id of the new row. Throws when
 * the write fails: the caller decides what that means.
 */
export async function maakRijVoorAanvraag(aanvraagId: string, aanvraag: Data, door: string): Promise<{ id: string; project: string }> {
  const fields = leningFromAanvraag(aanvraag)
  if (!fields.project) fields.project = "Aanvraag zonder naam"
  const ref = await adminDb.collection(LENINGEN_COLLECTION).add({
    ...fields,
    status: "actief",
    aanvraagId,
    ...(await aanvraagOpRij(aanvraag)),
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
    createdBy: door,
    updatedBy: door,
  })
  await leningenGewijzigd()
  return { id: ref.id, project: fields.project }
}

/**
 * What a row that was typed by hand gets when a colleague links it to an
 * aanvraag (the pencil on the row, "Aanvraag in het portaal"). The row keeps
 * what was typed: only fields that are still empty are filled from the
 * aanvraag, and a tick only goes on. `rij` is the row as it will be stored.
 */
export async function koppelVelden(aanvraag: Data, rij: Data): Promise<Data> {
  const uit = leningFromAanvraag(aanvraag)
  const out: Data = await aanvraagOpRij(aanvraag)
  if (!(typeof rij.hoofdsom === "number" && rij.hoofdsom > 0) && uit.hoofdsom > 0) out.hoofdsom = uit.hoofdsom
  if (typeof rij.brutoRente !== "number" && typeof rij.nettoRente !== "number" && uit.brutoRente !== null) out.brutoRente = uit.brutoRente
  if (typeof rij.duurMaanden !== "number" && uit.duurMaanden !== null) out.duurMaanden = uit.duurMaanden
  if (!tekst(rij.zekerheid) && uit.zekerheid) out.zekerheid = uit.zekerheid
  if (!tekst(rij.ltv) && uit.ltv) out.ltv = uit.ltv
  if (typeof rij.behandelingskosten !== "number" && uit.behandelingskosten !== null) out.behandelingskosten = uit.behandelingskosten
  if (uit.quote && rij.quote !== true) out.quote = true
  if (uit.termsheet && rij.termsheet !== true) out.termsheet = true
  return out
}

// The mark on an aanvraag that says its row was looked after once.
export const RIJ_GEMAAKT = "leningRij"

/**
 * Gives every aanvraag that was never looked after a row on the overview, in
 * the phase its saved quote-mail or termsheet says, and under Afgevallen when
 * it is rejected. Called with the aanvragen the list of Beheer has just read,
 * so it reads nothing extra once every aanvraag carries the mark. An aanvraag
 * is claimed in a transaction first: two colleagues opening the list at the
 * same moment give one row, not two. Never throws.
 */
export function rijenVoorAanvragen(aanvragen: { id: string; data: Data }[], wie: Wie): Promise<void> {
  return veilig("rijen voor aanvragen zonder regel", async () => {
    const zonder = aanvragen.filter((a) => a.data[RIJ_GEMAAKT] !== true)
    if (zonder.length === 0) return
    const gekoppeld = new Set(
      (await adminDb.collection(LENINGEN_COLLECTION).get()).docs.map((d) => tekst(d.data()?.aanvraagId)).filter(Boolean),
    )
    for (const a of zonder) {
      await veilig("rij voor een aanvraag zonder regel", async () => {
        const ref = adminDb.collection("aanvragen").doc(a.id)
        const mijn = await adminDb.runTransaction(async (tx) => {
          const snap = await tx.get(ref)
          if (!snap.exists || snap.data()?.[RIJ_GEMAAKT] === true) return false
          tx.update(ref, { [RIJ_GEMAAKT]: true })
          return true
        })
        if (!mijn || gekoppeld.has(a.id)) return
        try {
          const { id, project } = await maakRijVoorAanvraag(a.id, a.data, AUTOMATISCH)
          await log("lening_created", wie, id, { project, aanvraagId: a.id })
        } catch (err) {
          // Not made: the next time the list is opened it is tried again.
          await ref.update({ [RIJ_GEMAAKT]: FieldValue.delete() }).catch(() => {})
          throw err
        }
        if (tekst(a.data.status) === "afgewezen") await leningNaStatus(a.id, "afgewezen", wie)
      })
    }
  })
}

/** A new aanvraag came in: it gets a row under "Recent ontvangen". */
export function leningBijNieuweAanvraag(aanvraagId: string, aanvraag: Data, wie: Wie): Promise<void> {
  return veilig("rij voor een nieuwe aanvraag", async () => {
    if ((await rijenVan(aanvraagId)).length > 0) return
    const { id, project } = await maakRijVoorAanvraag(aanvraagId, aanvraag, AUTOMATISCH)
    await log("lening_created", wie, id, { project, aanvraagId })
  })
}

async function werkRijenBij(aanvraagId: string, wie: Wie, door: string, velden: (row: Data) => Data): Promise<void> {
  const rijen = await rijenVan(aanvraagId)
  let geschreven = false
  for (const rij of rijen) {
    const nu = rij.data() || {}
    const update = velden(nu)
    const gewijzigd = Object.keys(update).filter((k) => JSON.stringify(update[k]) !== JSON.stringify(nu[k]))
    if (gewijzigd.length === 0) continue
    await rij.ref.update({ ...update, updatedAt: FieldValue.serverTimestamp(), updatedBy: AUTOMATISCH })
    geschreven = true
    await log("lening_updated", wie, rij.id, { project: tekst(nu.project), velden: gewijzigd.join(", "), door })
  }
  if (geschreven) await leningenGewijzigd()
}

/** The quote-mail of an aanvraag was saved (`quoteData`) or removed (null). */
export function leningNaQuote(aanvraagId: string, quoteData: unknown | null, wie: Wie): Promise<void> {
  return veilig("quote naar het overzicht", () =>
    werkRijenBij(aanvraagId, wie, quoteData === null ? "quote-mail verwijderd" : "quote-mail", (rij) =>
      quoteData === null
        ? { quote: false }
        : { ...leningVeldenUitQuote(quoteData, typeof rij.hoofdsom === "number" ? rij.hoofdsom : 0), quote: true }))
}

/**
 * A termsheet of an aanvraag was saved. What it says is kept on the aanvraag
 * (`termsheet`, for the card in Beheer) and carried to the row.
 */
export function leningNaTermsheet(aanvraagId: string, doc: { id: string; naam: string; data: unknown }, wie: Wie): Promise<void> {
  return veilig("termsheet naar het overzicht", async () => {
    const ref = adminDb.collection("aanvragen").doc(aanvraagId)
    const snap = await ref.get()
    if (!snap.exists) return
    const aanvraag = snap.data() || {}
    const quote = aanvraag.quote && typeof aanvraag.quote === "object" ? (aanvraag.quote as Data) : null
    const velden: LeningPatch = leningVeldenUitTermsheet(doc.data, waardeUitQuote(quote?.data))
    const stand: TermsheetStand = { docId: doc.id, naam: doc.naam.slice(0, 200), savedAt: new Date().toISOString(), savedBy: wie.email, velden }
    await ref.update({ termsheet: stand })
    await werkRijenBij(aanvraagId, wie, "termsheet", () => ({ ...velden, termsheet: true }))
  })
}

/**
 * A termsheet of an aanvraag was removed. When another termsheet of the same
 * aanvraag is left, the one that was saved last stands; otherwise the aanvraag
 * has no termsheet any more and the tick goes off.
 */
export function leningNaTermsheetWeg(aanvraagId: string, docId: string, wie: Wie): Promise<void> {
  return veilig("verwijderde termsheet naar het overzicht", async () => {
    const ref = adminDb.collection("aanvragen").doc(aanvraagId)
    const snap = await ref.get()
    if (!snap.exists) return
    const aanvraag = snap.data() || {}
    const stand = aanvraag.termsheet && typeof aanvraag.termsheet === "object" ? (aanvraag.termsheet as Data) : null

    const over = (await adminDb.collection("documents").where("aanvraagId", "==", aanvraagId).get()).docs
      .map((d) => ({ id: d.id, ...(d.data() || {}) } as Data & { id: string }))
      .filter((d) => d.type === "termsheet" && d.id !== docId)
      .sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")))

    if (over.length === 0) {
      if (stand) await ref.update({ termsheet: FieldValue.delete() })
      await werkRijenBij(aanvraagId, wie, "termsheet verwijderd", () => ({ termsheet: false }))
      return
    }
    // The summary pointed at the removed document: the newest that is left takes its place.
    if (!stand || stand.docId === docId) {
      const quote = aanvraag.quote && typeof aanvraag.quote === "object" ? (aanvraag.quote as Data) : null
      const laatste = over[0]
      const velden = leningVeldenUitTermsheet(laatste.data, waardeUitQuote(quote?.data))
      const nieuw: TermsheetStand = { docId: laatste.id, naam: tekst(laatste.name).slice(0, 200), savedAt: tekst(laatste.updatedAt) || new Date().toISOString(), savedBy: tekst(laatste.createdBy), velden }
      await ref.update({ termsheet: nieuw })
      await werkRijenBij(aanvraagId, wie, "termsheet", () => ({ ...velden, termsheet: true }))
    }
  })
}

/**
 * The status of an aanvraag changed, by hand, by itself or by a rejection.
 * A rejected aanvraag puts its row under Afgevallen, wherever the row stood.
 * When its status is changed again, a row under Afgevallen comes back to the
 * overview. A row under Gefund stays there for every status but "afgewezen".
 */
export function leningNaStatus(aanvraagId: string, status: string, wie: Wie): Promise<void> {
  return veilig("status naar het overzicht", async () => {
    const rijen = await rijenVan(aanvraagId)
    let geschreven = false
    for (const rij of rijen) {
      const nu = rij.data() || {}
      const actief = nu.status !== "archief"
      const afgevallen = !actief && lijstVan(nu) === "afgevallen"
      const update: Data = {}
      if (nu.aanvraagStatus !== status) update.aanvraagStatus = status
      let verplaatst: "lening_archived" | "lening_restored" | null = null
      if (status === "afgewezen" && !afgevallen) {
        update.status = "archief"
        update.lijst = "afgevallen"
        if (actief) update.archivedAt = FieldValue.serverTimestamp()
        update.archiefReden = ARCHIEF_AFGEWEZEN
        verplaatst = "lening_archived"
      } else if (status !== "afgewezen" && afgevallen) {
        update.status = "actief"
        update.archivedAt = FieldValue.delete()
        if (nu.archiefReden !== undefined) update.archiefReden = FieldValue.delete()
        if (nu.lijst !== undefined) update.lijst = FieldValue.delete()
        if (nu.afgevallenReden !== undefined) update.afgevallenReden = FieldValue.delete()
        verplaatst = "lening_restored"
      }
      if (Object.keys(update).length === 0) continue
      await rij.ref.update({ ...update, updatedAt: FieldValue.serverTimestamp(), updatedBy: AUTOMATISCH })
      geschreven = true
      if (verplaatst) await log(verplaatst, wie, rij.id, { project: tekst(nu.project), door: verplaatst === "lening_archived" ? "aanvraag afgewezen" : "aanvraag niet meer afgewezen" })
    }
    if (geschreven) await leningenGewijzigd()
  })
}

/**
 * The status an aanvraag gets when its row is moved on the dashboard, or null
 * when the move says nothing about it. `huidig` is the status it has now.
 */
export function statusNaVerplaatsen(naar: "actief" | "gefund" | "afgevallen", huidig: string): string | null {
  if (naar === "afgevallen") return huidig === "afgewezen" ? null : "afgewezen"
  if (naar === "gefund") return huidig === "goedgekeurd" ? null : "goedgekeurd"
  return huidig === "afgewezen" ? "in_behandeling" : null
}

/**
 * A row was moved on the dashboard: its aanvraag follows. Returns the status
 * the aanvraag now has, for the row to keep, or null when there is no aanvraag
 * or nothing could be read. No mail goes out. Never throws.
 */
export async function aanvraagNaVerplaatsen(aanvraagId: string, naar: "actief" | "gefund" | "afgevallen", wie: Wie): Promise<string | null> {
  try {
    const ref = adminDb.collection("aanvragen").doc(aanvraagId)
    const snap = await ref.get()
    if (!snap.exists) return null
    const huidig = tekst(snap.data()?.status) || "ingediend"
    const nieuw = statusNaVerplaatsen(naar, huidig)
    if (nieuw === null) return huidig
    await ref.update({ status: nieuw })
    await logActivity({ action: "status_changed", userId: wie.uid, userEmail: wie.email, targetId: aanvraagId, targetType: "aanvraag", details: { status: nieuw, how: "leningenoverzicht" } })
    return nieuw
  } catch (err) {
    console.error("[lening-koppeling] status van de aanvraag bijwerken mislukt:", err)
    return null
  }
}

/** The aanvraag was removed in Beheer: its row leaves the overview. */
export function leningNaVerwijderen(aanvraagId: string, wie: Wie): Promise<void> {
  return veilig("verwijderde aanvraag naar het overzicht", async () => {
    const rijen = await rijenVan(aanvraagId)
    let geschreven = false
    for (const rij of rijen) {
      const nu = rij.data() || {}
      const update: Data = { aanvraagStatus: ARCHIEF_VERWIJDERD }
      const actief = nu.status !== "archief"
      if (actief) {
        update.status = "archief"
        update.lijst = "afgevallen"
        update.archivedAt = FieldValue.serverTimestamp()
        update.archiefReden = ARCHIEF_VERWIJDERD
      }
      await rij.ref.update({ ...update, updatedAt: FieldValue.serverTimestamp(), updatedBy: AUTOMATISCH })
      geschreven = true
      if (actief) await log("lening_archived", wie, rij.id, { project: tekst(nu.project), door: "aanvraag verwijderd" })
    }
    if (geschreven) await leningenGewijzigd()
  })
}

/**
 * Rows that were linked to an aanvraag before the row kept the status, the
 * office and the submitter: those are filled in once, the first time the list
 * is read. Returns what was added per row id, for the list being built. A row
 * whose aanvraag is gone gets the status "verwijderd".
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function vulHerkomstAan(rijen: { id: string; ref: { update: (d: any) => Promise<unknown> }; data: Data }[]): Promise<Record<string, Data>> {
  const out: Record<string, Data> = {}
  for (const rij of rijen) {
    const aanvraagId = tekst(rij.data.aanvraagId)
    if (!aanvraagId || rij.data.aanvraagStatus !== undefined) continue
    try {
      const snap = await adminDb.collection("aanvragen").doc(aanvraagId).get()
      const erbij = snap.exists ? await aanvraagOpRij(snap.data() || {}) : { aanvraagStatus: ARCHIEF_VERWIJDERD, kantoor: "", indiener: "" }
      await rij.ref.update(erbij)
      out[rij.id] = erbij
    } catch (err) {
      console.error("[lening-koppeling] herkomst aanvullen mislukt:", err)
    }
  }
  return out
}

/**
 * Rows with an aanvraag from before a row kept the behandelingskosten
 * (2026-12-07): the amount of the saved quote-mail or termsheet is filled in
 * once, the first time the list is read. Of the two the one that was saved
 * last goes first, as everywhere. A termsheet saved before that day did not
 * leave the amount on the aanvraag, so its document is read. null is stored
 * when neither names an amount, so the row is not looked at again. Returns
 * what was added per row id. A row typed by hand is left alone: its amount is
 * typed on the overview.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function vulBehandelingskostenAan(rijen: { id: string; ref: { update: (d: any) => Promise<unknown> }; data: Data }[]): Promise<Record<string, Data>> {
  const out: Record<string, Data> = {}
  const deel = (v: unknown) => (v && typeof v === "object" ? (v as Data) : null)
  for (const rij of rijen) {
    const aanvraagId = tekst(rij.data.aanvraagId)
    if (!aanvraagId || rij.data.behandelingskosten !== undefined) continue
    try {
      const snap = await adminDb.collection("aanvragen").doc(aanvraagId).get()
      let bedrag: number | null = null
      if (snap.exists) {
        const aanvraag = snap.data() || {}
        const quote = deel(aanvraag.quote)
        const stand = deel(aanvraag.termsheet)
        const uitQuote = quote ? leningVeldenUitQuote(quote.data).behandelingskosten ?? null : null
        let uitTermsheet: number | null = null
        if (stand) {
          const bewaard = deel(stand.velden)?.behandelingskosten
          if (typeof bewaard === "number" && bewaard > 0) uitTermsheet = Math.round(bewaard)
          else if (tekst(stand.docId)) {
            const doc = await adminDb.collection("documents").doc(tekst(stand.docId)).get()
            if (doc.exists) uitTermsheet = leningVeldenUitTermsheet(doc.data()?.data).behandelingskosten ?? null
          }
        }
        const termsheetLaatst = !!stand && tekst(stand.savedAt) >= tekst(quote?.savedAt)
        bedrag = termsheetLaatst ? uitTermsheet ?? uitQuote : uitQuote ?? uitTermsheet
      }
      await rij.ref.update({ behandelingskosten: bedrag })
      out[rij.id] = { behandelingskosten: bedrag }
    } catch (err) {
      console.error("[lening-koppeling] behandelingskosten aanvullen mislukt:", err)
    }
  }
  return out
}
