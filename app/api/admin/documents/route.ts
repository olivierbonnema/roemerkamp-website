import { NextRequest, NextResponse } from "next/server"
import { adminDb } from "@/lib/firebase-admin"
import { verifyAdmin } from "@/lib/admin-auth"
import { logActivity } from "@/lib/activity-log"
import { leningNaTermsheet } from "@/lib/lening-sync"
import { leningVeldenUitTermsheet } from "@/lib/leningen"

// `auto: true` in the body: the form saved by itself (lib/autosave.ts), which
// happens up to once a second while a colleague types. Such a save writes the
// document like any other. It differs in two things, so a session of typing
// does not fill the activity log or write the overview of loans over and over:
//   - a change to a document that exists is not logged (making it is);
//   - a termsheet is only carried to the overview when what the overview
//     takes from it changed (hoofdsom, rente, duur, zekerheid, kosten) or its
//     name did.
// A save with the button Opslaan does everything, as before.

export async function GET(req: NextRequest) {
  const admin = await verifyAdmin(req)
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  try {
    const snap = await adminDb.collection("documents").orderBy("updatedAt", "desc").get()
    const documents = snap.docs.map((doc) => {
      const data = doc.data()
      return { id: doc.id, ...data }
    })
    return NextResponse.json({ documents })
  } catch {
    return NextResponse.json({ error: "Documenten ophalen mislukt." }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const admin = await verifyAdmin(req)
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  try {
    const body = await req.json()
    const { id, type, name, data, aanvraagId } = body
    const auto = body.auto === true
    const now = new Date().toISOString()

    if (!id || !type || !data) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 })
    }

    const existing = await adminDb.collection("documents").doc(id).get()

    if (existing.exists) {
      const update: Record<string, unknown> = { name, updatedAt: now, data }
      if (aanvraagId) update.aanvraagId = aanvraagId
      await adminDb.collection("documents").doc(id).set(update, { merge: true })
      if (!auto) await logActivity({
        action: "document_updated",
        userId: admin.uid,
        userEmail: admin.email || "",
        targetId: id,
        targetType: type,
        details: { name: name || "Naamloos" },
      })
    } else {
      const docData: Record<string, unknown> = {
        id, type, name,
        createdAt: now,
        updatedAt: now,
        data,
        createdBy: admin.email || "",
      }
      if (aanvraagId) docData.aanvraagId = aanvraagId
      await adminDb.collection("documents").doc(id).set(docData)
      await logActivity({
        action: "document_created",
        userId: admin.uid,
        userEmail: admin.email || "",
        targetId: id,
        targetType: type,
        details: { name: name || "Naamloos" },
      })
    }

    // A termsheet that belongs to an aanvraag: what it says is kept on the
    // aanvraag and carried to its row on the overview of loans, with the tick
    // Termsheet (lib/lening-sync.ts). A document that was saved without the
    // aanvraag in the request may have been linked when it was first saved.
    if (type === "termsheet") {
      const linked = typeof aanvraagId === "string" && aanvraagId ? aanvraagId : existing.exists ? existing.data()?.aanvraagId : ""
      const vorige = existing.exists ? existing.data() || {} : null
      const ongewijzigdVoorOverzicht = auto && !!vorige &&
        JSON.stringify(leningVeldenUitTermsheet(vorige.data)) === JSON.stringify(leningVeldenUitTermsheet(data)) &&
        (vorige.name ?? "") === (name ?? "")
      if (typeof linked === "string" && linked && !linked.includes("/") && !ongewijzigdVoorOverzicht) {
        await leningNaTermsheet(linked, { id, naam: typeof name === "string" ? name : "", data }, { uid: admin.uid, email: admin.email || "" })
      }
    }

    return NextResponse.json({ success: true, id })
  } catch {
    return NextResponse.json({ error: "Document opslaan mislukt." }, { status: 500 })
  }
}
