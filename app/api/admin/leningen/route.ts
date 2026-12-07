import { NextRequest, NextResponse } from "next/server"
import { FieldValue } from "firebase-admin/firestore"
import { adminAuth, adminDb } from "@/lib/firebase-admin"
import { logActivity } from "@/lib/activity-log"
import { leningenGewijzigd, leningenStand } from "@/lib/leningen-stand"
import { EMPTY_LENING, LENINGEN_COLLECTION, leningFromStored, parseBedrag, sanitizeLening, sortLeningen, type LeningFields } from "@/lib/leningen"
import { maakRijVoorAanvraag, vulBehandelingskostenAan, vulHerkomstAan } from "@/lib/lening-sync"

// Admin-only: the overview of loans on the dashboard of Beheer, the overview of loans that are being prepared
// (see lib/leningen.ts). The rows live in a collection of their own. Nothing
// here writes to an aanvraag, except its status when a row is moved to Gefund
// or Afgevallen ([id]/route.ts). A row follows its aanvraag by lib/lening-sync.ts.

const ADMIN_DOMAIN = (process.env.ADMIN_DOMAIN || "").toLowerCase()

async function verifyAdmin(req: NextRequest) {
  const auth = req.headers.get("authorization")
  if (!auth?.startsWith("Bearer ")) return null
  try {
    const decoded = await adminAuth.verifyIdToken(auth.slice(7))
    if (!ADMIN_DOMAIN || !decoded.email?.toLowerCase().endsWith(`@${ADMIN_DOMAIN}`)) return null
    return decoded
  } catch {
    return null
  }
}

function toIso(v: unknown): string | null {
  if (!v) return null
  if (v instanceof Date) return v.toISOString()
  if (typeof v === "object" && typeof (v as { toDate?: unknown }).toDate === "function") {
    try { return (v as { toDate: () => Date }).toDate().toISOString() } catch { return null }
  }
  return typeof v === "string" ? v : null
}

export async function GET(req: NextRequest) {
  const admin = await verifyAdmin(req)
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  try {
    // The stand is read before the list, so a change that falls between the two
    // reads is seen at the next check instead of missed.
    // When it cannot be read the list is still given: the screen then reads the
    // list itself at every check, as it did before this existed.
    const stand = await leningenStand().catch(() => null)
    // `?alleen=stand`: only the moment of the last change, one read. The screen
    // on the wall asks this every minute (see lib/leningen-stand.ts).
    const alleen = new URL(req.url).searchParams.get("alleen")
    if (alleen === "stand") return NextResponse.json({ stand })

    const snap = await adminDb.collection(LENINGEN_COLLECTION).get()

    // `?alleen=aanvragen`: the aanvragen that have no row yet, for the form of a
    // row that was typed by hand ("Aanvraag in het portaal"). Short on purpose:
    // only what is needed to recognise one.
    if (alleen === "aanvragen") {
      const gekoppeld = new Set(snap.docs.map((doc) => doc.data()?.aanvraagId).filter((id) => typeof id === "string" && id))
      const aanvragen = (await adminDb.collection("aanvragen").get()).docs
        .filter((doc) => !gekoppeld.has(doc.id))
        .map((doc) => {
          const d = doc.data() || {}
          return {
            id: doc.id,
            naam: String(d.bedrijfsnaam || d.naam || "Aanvraag zonder naam"),
            ingediend: toIso(d.createdAt),
            bedrag: parseBedrag(typeof d.leningBedrag === "string" ? d.leningBedrag : "") ?? 0,
            status: typeof d.status === "string" ? d.status : "ingediend",
          }
        })
        .sort((a, b) => String(b.ingediend || "").localeCompare(String(a.ingediend || "")))
      return NextResponse.json({ aanvragen })
    }

    // Rows that were linked before the row kept the status, the office and the
    // submitter of its aanvraag get those once, here.
    const rijen = snap.docs.map((doc) => ({ id: doc.id, ref: doc.ref, data: doc.data() || {} }))
    const erbij = await vulHerkomstAan(rijen)
    // And the behandelingskosten of the quote-mail or termsheet, for rows from
    // before a row kept them. Also once per row.
    const kosten = await vulBehandelingskostenAan(rijen)
    const leningen = sortLeningen(snap.docs.map((doc) => leningFromStored(doc.id, { ...(doc.data() || {}), ...(erbij[doc.id] || {}), ...(kosten[doc.id] || {}) }, toIso)))
    return NextResponse.json({ leningen, stand })
  } catch (err) {
    console.error("[admin/leningen] list failed:", err)
    return NextResponse.json({ error: "Leningen ophalen mislukt." }, { status: 500 })
  }
}

// A new row: filled in by hand, or `{ aanvraagId }` to make it from an aanvraag.
export async function POST(req: NextRequest) {
  const admin = await verifyAdmin(req)
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  let body: Record<string, unknown>
  try {
    const parsed = await req.json()
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object")
    body = parsed
  } catch {
    return NextResponse.json({ error: "Ongeldige invoer." }, { status: 400 })
  }

  try {
    const col = adminDb.collection(LENINGEN_COLLECTION)

    if (body.aanvraagId !== undefined) {
      if (typeof body.aanvraagId !== "string" || !body.aanvraagId || body.aanvraagId.includes("/")) {
        return NextResponse.json({ error: "Ongeldige aanvraag." }, { status: 400 })
      }
      const aanvraagId = body.aanvraagId
      const aanvraag = await adminDb.collection("aanvragen").doc(aanvraagId).get()
      if (!aanvraag.exists) return NextResponse.json({ error: "Aanvraag niet gevonden." }, { status: 404 })

      // One row per aanvraag, also when that row is in the archive by now.
      const existing = await col.where("aanvraagId", "==", aanvraagId).get()
      if (!existing.empty) {
        const inArchive = existing.docs.every((d) => d.data()?.status === "archief")
        return NextResponse.json(
          { error: inArchive ? "Deze aanvraag staat al bij Gefund of Afgevallen op het leningenoverzicht." : "Deze aanvraag staat al op het leningenoverzicht.", id: existing.docs[0].id },
          { status: 409 },
        )
      }
      // The row as the aanvraag stands now: the terms of the saved quote-mail or
      // termsheet, the ticks that go with them, the status, the office and the
      // submitter. From here on it follows the aanvraag (lib/lening-sync.ts).
      const made = await maakRijVoorAanvraag(aanvraagId, aanvraag.data() || {}, admin.email || "")
      await logActivity({
        action: "lening_created",
        userId: admin.uid,
        userEmail: admin.email || "",
        targetId: made.id,
        targetType: "lening",
        details: { project: made.project, aanvraagId },
      })
      const saved = await col.doc(made.id).get()
      return NextResponse.json({ success: true, lening: leningFromStored(made.id, saved.data() || {}, toIso) })
    }

    const checked = sanitizeLening(body, { requireProject: true })
    if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 })
    const fields: LeningFields = { ...EMPTY_LENING, ...checked.fields }

    const ref = await col.add({
      ...fields,
      status: "actief",
      aanvraagId: "",
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      createdBy: admin.email || "",
      updatedBy: admin.email || "",
    })
    await leningenGewijzigd()

    await logActivity({
      action: "lening_created",
      userId: admin.uid,
      userEmail: admin.email || "",
      targetId: ref.id,
      targetType: "lening",
      details: { project: fields.project },
    })

    const saved = await ref.get()
    return NextResponse.json({ success: true, lening: leningFromStored(ref.id, saved.data() || {}, toIso) })
  } catch (err) {
    console.error("[admin/leningen] create failed:", err)
    return NextResponse.json({ error: "Lening toevoegen mislukt." }, { status: 500 })
  }
}
