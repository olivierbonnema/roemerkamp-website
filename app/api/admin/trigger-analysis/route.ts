import { NextRequest, NextResponse } from "next/server"
import { createHmac } from "crypto"
import { adminAuth, adminDb } from "@/lib/firebase-admin"
import { logActivity } from "@/lib/activity-log"

export const maxDuration = 60

const ADMIN_DOMAIN = (process.env.ADMIN_DOMAIN || "").toLowerCase()
const PYTHON_BACKEND_URL = process.env.PYTHON_BACKEND_URL || "https://web-production-bcfbf.up.railway.app"

const DIENST_UIT = "De dienst die de stukken uitleest staat uit. Er is niets gelezen."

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

export async function POST(req: NextRequest) {
  const admin = await verifyAdmin(req)
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { aanvraagId } = await req.json()
  if (!aanvraagId) return NextResponse.json({ error: "aanvraagId required" }, { status: 400 })

  const doc = await adminDb.collection("aanvragen").doc(aanvraagId).get()
  if (!doc.exists) return NextResponse.json({ error: "Not found" }, { status: 404 })

  const data = doc.data()!
  const folderId = data.driveFolderId
  if (!folderId) return NextResponse.json({ error: "No OneDrive folder linked" }, { status: 400 })

  const timestamp = Math.floor(Date.now() / 1000).toString()
  const payload = `${aanvraagId}${folderId}`
  const secret = process.env.TRIGGER_SECRET || "fallback"
  const signature = createHmac("sha256", secret)
    .update(`${payload}${timestamp}`)
    .digest("hex")

  const analysisPayload = { folderId, applicationId: aanvraagId, timestamp, signature }

  // The work is done by a separate service (lfa-backend on Railway), which
  // answers 202 at once and writes the outcome to Firestore later. That service
  // has been switched off since June 2026. The request used to be sent after
  // this route had answered, with nobody looking at the reply: the aanvraag was
  // set to "analyzing" and stayed there for ever. Now the service is asked
  // first, and when it does not take the job the aanvraag says so.
  let aangenomen = false
  try {
    const res = await fetch(`${PYTHON_BACKEND_URL}/extract-dossier/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(analysisPayload),
      signal: AbortSignal.timeout(15_000),
    })
    aangenomen = res.ok
    if (!res.ok) console.error("[trigger-analysis] the backend refused the job:", res.status)
  } catch (err) {
    console.error("[trigger-analysis] the backend cannot be reached:", err instanceof Error ? err.name : "unknown")
  }

  if (!aangenomen) {
    await adminDb.collection("aanvragen").doc(aanvraagId).update({ analysisStatus: "error", analysisError: DIENST_UIT })
    await logActivity({
      action: "analysis_triggered",
      userId: admin.uid,
      userEmail: admin.email || "",
      targetId: aanvraagId,
      targetType: "aanvraag",
      details: { naam: data.naam || "", uitkomst: "dienst_uit" },
    })
    return NextResponse.json({ error: DIENST_UIT, code: "dienst_uit" }, { status: 503 })
  }

  await adminDb.collection("aanvragen").doc(aanvraagId).update({ analysisStatus: "analyzing", analysisStartedAt: Date.now(), analysisError: null })

  await logActivity({
    action: "analysis_triggered",
    userId: admin.uid,
    userEmail: admin.email || "",
    targetId: aanvraagId,
    targetType: "aanvraag",
    details: { naam: data.naam || "" },
  })

  return NextResponse.json({ ok: true })
}
