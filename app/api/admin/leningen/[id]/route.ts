import { NextRequest, NextResponse } from "next/server"
import { FieldValue } from "firebase-admin/firestore"
import { adminAuth, adminDb } from "@/lib/firebase-admin"
import { logActivity } from "@/lib/activity-log"
import { AFGEVALLEN_REDEN_MAX, LENINGEN_COLLECTION, lijstVan, sanitizeLening } from "@/lib/leningen"
import { leningenGewijzigd } from "@/lib/leningen-stand"
import { aanvraagNaVerplaatsen, koppelVelden } from "@/lib/lening-sync"

// Admin-only: one row of the overview of loans on the dashboard of Beheer (see lib/leningen.ts).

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

// Change fields of a row, or move it: `{ status: "archief", lijst: "gefund" }`
// for a loan that went through, `{ status: "archief", lijst: "afgevallen" }`
// for one that did not, `{ status: "actief" }` to put it back on the overview.
// Without `lijst` a row goes to "gefund", as a page from before the lists asks.
// With "afgevallen" a `reden` may come along: why, in the colleague's words. `{ aanvraagId }` links
// a row that was typed by hand to an aanvraag, so it follows that aanvraag from
// then on (lib/lening-sync.ts); `{ aanvraagId: "" }` takes the link away.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await verifyAdmin(req)
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id } = await params
  let body: Record<string, unknown>
  try {
    const parsed = await req.json()
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object")
    body = parsed
  } catch {
    return NextResponse.json({ error: "Ongeldige invoer." }, { status: 400 })
  }

  const checked = sanitizeLening(body, { requireProject: false })
  if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 })
  const status = body.status
  if (status !== undefined && status !== "actief" && status !== "archief") {
    return NextResponse.json({ error: "Ongeldige status." }, { status: 400 })
  }
  const lijst = body.lijst
  if (lijst !== undefined && (status !== "archief" || (lijst !== "gefund" && lijst !== "afgevallen"))) {
    return NextResponse.json({ error: "Ongeldige lijst." }, { status: 400 })
  }
  // The reason belongs to a row that goes to, or stands under, Afgevallen.
  const reden = body.reden
  if (reden !== undefined) {
    if (typeof reden !== "string" || status !== "archief" || lijst !== "afgevallen") return NextResponse.json({ error: "Ongeldige reden." }, { status: 400 })
    if (reden.length > AFGEVALLEN_REDEN_MAX) return NextResponse.json({ error: `De reden is te lang (maximaal ${AFGEVALLEN_REDEN_MAX} tekens).` }, { status: 400 })
  }
  const koppel = body.aanvraagId
  if (koppel !== undefined && (typeof koppel !== "string" || koppel.includes("/"))) {
    return NextResponse.json({ error: "Ongeldige aanvraag." }, { status: 400 })
  }
  if (Object.keys(checked.fields).length === 0 && status === undefined && koppel === undefined) {
    return NextResponse.json({ error: "Niets om bij te werken." }, { status: 400 })
  }

  try {
    const ref = adminDb.collection(LENINGEN_COLLECTION).doc(id)
    const doc = await ref.get()
    if (!doc.exists) return NextResponse.json({ error: "Lening niet gevonden." }, { status: 404 })
    const current = doc.data() || {}
    const currentStatus = current.status === "archief" ? "archief" : "actief"

    const update: Record<string, unknown> = { ...checked.fields, updatedAt: FieldValue.serverTimestamp(), updatedBy: admin.email || "" }

    // Linking to another aanvraag than the row has now, or taking the link away.
    const huidigeAanvraag = typeof current.aanvraagId === "string" ? current.aanvraagId : ""
    const koppelt = koppel !== undefined && koppel !== huidigeAanvraag
    if (koppelt && koppel) {
      const aanvraag = await adminDb.collection("aanvragen").doc(koppel).get()
      if (!aanvraag.exists) return NextResponse.json({ error: "Aanvraag niet gevonden." }, { status: 404 })
      const andere = await adminDb.collection(LENINGEN_COLLECTION).where("aanvraagId", "==", koppel).get()
      if (andere.docs.some((d) => d.id !== id)) {
        return NextResponse.json({ error: "Deze aanvraag hoort al bij een andere regel op het leningenoverzicht." }, { status: 409 })
      }
      Object.assign(update, { aanvraagId: koppel }, await koppelVelden(aanvraag.data() || {}, { ...current, ...checked.fields }))
    }
    if (koppelt && !koppel) {
      Object.assign(update, { aanvraagId: "", aanvraagStatus: FieldValue.delete(), kantoor: FieldValue.delete(), indiener: FieldValue.delete() })
    }

    // Leaving the overview, coming back to it, or going from the one list to the other.
    const naarLijst = lijst === "afgevallen" ? "afgevallen" : "gefund"
    const moved = status !== undefined && (status !== currentStatus || (status === "archief" && lijst !== undefined && lijstVan(current) !== naarLijst))
    if (moved && status === "archief") {
      update.status = "archief"
      update.lijst = naarLijst
      if (currentStatus !== "archief") update.archivedAt = FieldValue.serverTimestamp()
    }
    // The reason: kept when one is given for Afgevallen (also for a row that
    // already stands there), dropped when the row leaves that list.
    const naarAfgevallen = status === "archief" && lijst === "afgevallen"
    if (naarAfgevallen && typeof reden === "string") {
      if (reden.trim()) update.afgevallenReden = reden.trim()
      else if (current.afgevallenReden !== undefined) update.afgevallenReden = FieldValue.delete()
    }
    if (moved && !naarAfgevallen && current.afgevallenReden !== undefined) update.afgevallenReden = FieldValue.delete()
    if (moved && status === "actief") {
      update.status = "actief"
      update.archivedAt = FieldValue.delete()
      if (current.lijst !== undefined) update.lijst = FieldValue.delete()
    }
    // A colleague moved the row: it is no longer where the server put it.
    if (moved && current.archiefReden !== undefined) update.archiefReden = FieldValue.delete()

    // The aanvraag of the row follows where the row stands (lib/lening-sync.ts):
    // Afgevallen is "afgewezen", Gefund is "goedgekeurd", back from Afgevallen
    // is "in behandeling". That holds for a row that is moved, and for a row
    // that is linked now while it already stands in one of the lists. A row on
    // the overview that is linked to a rejected aanvraag goes to Afgevallen.
    const aanvraagNu: string = koppelt ? (typeof koppel === "string" ? koppel : "") : huidigeAanvraag
    const staatNu: "actief" | "gefund" | "afgevallen" = (moved ? status : currentStatus) === "archief" ? (moved ? naarLijst : lijstVan(current)) : "actief"
    const volgt = !!aanvraagNu && (moved || (koppelt && staatNu !== "actief"))
    if (!volgt && koppelt && koppel && update.aanvraagStatus === "afgewezen") {
      update.status = "archief"
      update.lijst = "afgevallen"
      update.archivedAt = FieldValue.serverTimestamp()
      update.archiefReden = "afgewezen"
    }
    // Rows of the first version: once the bruto rente or the date is saved from
    // the form, what the board had (netto rente, the date as text) is dropped.
    // See leningFromStored in lib/leningen.ts.
    if (checked.fields.brutoRente !== undefined && current.nettoRente !== undefined) update.nettoRente = FieldValue.delete()
    if (checked.fields.passeerDatum !== undefined && current.passeerdatum !== undefined) update.passeerdatum = FieldValue.delete()
    await ref.update(update)
    // After the row is written, so a row that could not be moved never leaves
    // an aanvraag with a status that says it was.
    if (volgt) {
      const gezet = await aanvraagNaVerplaatsen(aanvraagNu, staatNu, { uid: admin.uid, email: admin.email || "" })
      if (gezet !== null && gezet !== (update.aanvraagStatus ?? current.aanvraagStatus)) {
        await ref.update({ aanvraagStatus: gezet }).catch((err) => console.error("[admin/leningen] status op de regel niet bijgewerkt:", err))
      }
    }
    await leningenGewijzigd()

    const project = String(checked.fields.project ?? current.project ?? "")
    if (moved) {
      await logActivity({
        action: status === "archief" ? "lening_archived" : "lening_restored",
        userId: admin.uid,
        userEmail: admin.email || "",
        targetId: id,
        targetType: "lening",
        details: { project, ...(status === "archief" ? { lijst: naarLijst } : {}), ...(typeof update.afgevallenReden === "string" ? { reden: update.afgevallenReden.slice(0, 200) } : {}) },
      })
    }
    const changed = [
      ...Object.keys(checked.fields),
      ...(koppelt ? [koppel ? "gekoppeld aan aanvraag" : "losgemaakt van aanvraag"] : []),
      ...(!moved && update.afgevallenReden !== undefined ? ["reden van afvallen"] : []),
    ]
    if (changed.length > 0) {
      await logActivity({
        action: "lening_updated",
        userId: admin.uid,
        userEmail: admin.email || "",
        targetId: id,
        targetType: "lening",
        details: { project, velden: changed.join(", ") },
      })
    }

    return NextResponse.json({ success: true })
  } catch (err) {
    console.error("[admin/leningen] update failed:", err)
    return NextResponse.json({ error: "Lening bijwerken mislukt." }, { status: 500 })
  }
}

// Removing for good is only possible from one of the two lists, so a row
// never disappears from the overview with one wrong click.
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await verifyAdmin(req)
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id } = await params
  try {
    const ref = adminDb.collection(LENINGEN_COLLECTION).doc(id)
    const doc = await ref.get()
    if (!doc.exists) return NextResponse.json({ error: "Lening niet gevonden." }, { status: 404 })
    if (doc.data()?.status !== "archief") {
      return NextResponse.json({ error: "Zet de lening eerst bij Gefund of Afgevallen." }, { status: 400 })
    }
    await ref.delete()
    await leningenGewijzigd()
    await logActivity({
      action: "lening_deleted",
      userId: admin.uid,
      userEmail: admin.email || "",
      targetId: id,
      targetType: "lening",
      details: { project: String(doc.data()?.project || "") },
    })
    return NextResponse.json({ success: true })
  } catch (err) {
    console.error("[admin/leningen] delete failed:", err)
    return NextResponse.json({ error: "Lening verwijderen mislukt." }, { status: 500 })
  }
}
