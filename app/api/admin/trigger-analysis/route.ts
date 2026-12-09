import { NextRequest, NextResponse, after } from "next/server"
import { adminAuth, adminDb } from "@/lib/firebase-admin"
import { logActivity } from "@/lib/activity-log"
import { leesDossierUit } from "@/lib/dossier-uitlezen"
import { werkBij } from "@/lib/checks/server"

// "Gegevens extraheren" on an aanvraag in Beheer.
//
// POST { aanvraagId, opnieuw?, zonderAi? }
//   Reads every document in the dossier folder and keeps what it says with the
//   aanvraag (lib/dossier-uitlezen.ts). The answer comes at once; the reading
//   goes on after it, and the screen follows `analysisStatus` on the aanvraag:
//   analyzing, then data_ready or error.
//   `opnieuw`: read every document again, also the ones that were read before
//   and have not changed.
//   `zonderAi`: never ask the model in this run, also when reading with the
//   model is switched on. For the run that only measures and recognises.
//   When the reading is done the checklist of the aanvraag (lib/checks) is
//   brought up to date with it: the rules only, nothing is asked or paid.
//
// Until 2026-12-08 this route handed the job to a separate service on Railway.
// That service has been off since June 2026; nothing here depends on it any more.

export const maxDuration = 300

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

// How long one run may be on its way before another may start.
const BEZIG_MS = 6 * 60 * 1000

export async function POST(req: NextRequest) {
  const admin = await verifyAdmin(req)
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  let body: Record<string, unknown> = {}
  try { const parsed = await req.json(); if (parsed && typeof parsed === "object") body = parsed as Record<string, unknown> } catch { /* refused below */ }
  const aanvraagId = typeof body.aanvraagId === "string" ? body.aanvraagId : ""
  if (!aanvraagId) return NextResponse.json({ error: "aanvraagId required" }, { status: 400 })

  const ref = adminDb.collection("aanvragen").doc(aanvraagId)
  const doc = await ref.get()
  if (!doc.exists) return NextResponse.json({ error: "Not found" }, { status: 404 })

  const data = doc.data()!
  if (!data.driveFolderId) return NextResponse.json({ error: "Deze aanvraag heeft geen dossiermap." }, { status: 400 })

  // One run at a time for an aanvraag: two would read and pay for the same documents.
  const begonnen = typeof data.analysisStartedAt === "number" ? data.analysisStartedAt : 0
  if (data.analysisStatus === "analyzing" && begonnen && Date.now() - begonnen < BEZIG_MS) {
    return NextResponse.json({ error: "De stukken van deze aanvraag worden op dit moment al gelezen.", code: "bezig" }, { status: 409 })
  }

  await ref.update({ analysisStatus: "analyzing", analysisStartedAt: Date.now(), analysisError: null })

  await logActivity({
    action: "analysis_triggered",
    userId: admin.uid,
    userEmail: admin.email || "",
    targetId: aanvraagId,
    targetType: "aanvraag",
    details: { naam: data.naam || "" },
  })

  // after() keeps the function alive once the answer is sent. leesDossierUit
  // never throws and always ends with a status on the aanvraag.
  after(async () => {
    await leesDossierUit(aanvraagId, { opnieuw: body.opnieuw === true, zonderAi: body.zonderAi === true })
    // The checklist rests on what was read. Bringing it up to date here means
    // the list and the card show it without anybody opening the window. A
    // failure is not a failure of the reading.
    try {
      await werkBij(aanvraagId)
    } catch (err) {
      console.error("[trigger-analysis] the checklist was not brought up to date:", err instanceof Error ? err.message : "unknown")
    }
  })

  return NextResponse.json({ ok: true })
}
