import { NextRequest, NextResponse } from "next/server"
import { adminAuth, adminDb } from "@/lib/firebase-admin"
import { rijenVoorAanvragen } from "@/lib/lening-sync"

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

export async function GET(req: NextRequest) {
  const admin = await verifyAdmin(req)
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  try {
    const snap = await adminDb.collection("aanvragen").get()

    // Who submitted each aanvraag, by name (Olivier, 2026-12-04: "Nu zien we
    // alleen het kantoor en niet van wie het komt van dat kantoor"). An aanvraag
    // from 2026-12-04 on carries the name (`userName`). For an older one the
    // name on the account is looked up once and kept on the aanvraag, so the
    // list does not read the accounts again every time. "" means: looked up,
    // the account has no name, the address is shown.
    const namen: Record<string, string> = {}
    try {
      const zonder = snap.docs.filter((doc) => doc.data().userName === undefined && typeof doc.data().userId === "string" && doc.data().userId)
      const uids = [...new Set(zonder.map((doc) => doc.data().userId as string))]
      await Promise.all(uids.map(async (uid) => {
        const user = await adminDb.collection("users").doc(uid).get()
        const naam = user.data()?.displayName
        namen[uid] = typeof naam === "string" && !naam.includes("@") ? naam.trim().slice(0, 120) : ""
      }))
      for (const doc of zonder) {
        const naam = namen[doc.data().userId as string]
        if (naam !== undefined) doc.ref.update({ userName: naam }).catch(() => {})
      }
    } catch (err) {
      console.error("[admin/aanvragen] namen van indieners niet gelezen:", err)
    }

    // Every aanvraag stands on the overview of loans. One that has no row yet
    // gets it here, once (lib/lening-sync.ts). Waited for, so the list of loans
    // the screen reads next has the new rows. It cannot fail this list.
    await rijenVoorAanvragen(snap.docs.map((doc) => ({ id: doc.id, data: doc.data() || {} })), { uid: admin.uid, email: admin.email || "" })

    const now = Date.now()
    const SIX_MINUTES = 6 * 60 * 1000

    const aanvragen = snap.docs
      .map((doc) => {
        const data = doc.data()

        // Auto-fix stuck "scanning" status
        if (data.reputationScanStatus === "scanning") {
          const started = data.reputationScanStarted?.toDate?.()?.getTime() ?? 0
          const isStuck = !started || now - started > SIX_MINUTES

          if (isStuck) {
            if (data.reputationScanResult) {
              doc.ref.update({ reputationScanStatus: "completed" }).catch(() => {})
              data.reputationScanStatus = "completed"
            } else {
              // No results, reset to clean state so user can retry
              doc.ref.update({ reputationScanStatus: null, reputationScanError: null, reputationScanStarted: null }).catch(() => {})
              delete data.reputationScanStatus
              delete data.reputationScanError
            }
          }
        }

        // A "Gegevens extraheren" that never finished. The service that does
        // the work writes the outcome itself; when it is switched off (it has
        // been since June 2026) nothing ever does, and the aanvraag would say
        // "Wordt geanalyseerd" for ever with the button greyed out. One that
        // was started before the start was recorded goes back to a clean state;
        // one the service took on and did not finish in half an hour says so.
        if (data.analysisStatus === "analyzing") {
          const begonnen = typeof data.analysisStartedAt === "number" ? data.analysisStartedAt : 0
          if (!begonnen) {
            doc.ref.update({ analysisStatus: null, analysisError: null }).catch(() => {})
            delete data.analysisStatus
            delete data.analysisError
          } else if (now - begonnen > 30 * 60 * 1000) {
            const melding = "Het uitlezen van de stukken is niet afgerond."
            doc.ref.update({ analysisStatus: "error", analysisError: melding }).catch(() => {})
            data.analysisStatus = "error"
            data.analysisError = melding
          }
        }

        // Clean up OLD failed scans without results (>10 min), show clean "Start" button
        // Fresh errors (<10 min) are kept so the user sees what went wrong
        const TEN_MINUTES = 10 * 60 * 1000
        if (data.reputationScanStatus === "error" && !data.reputationScanResult) {
          const scanStarted = data.reputationScanStarted?.toDate?.()?.getTime() ?? 0
          const isOldError = !scanStarted || now - scanStarted > TEN_MINUTES
          if (isOldError) {
            doc.ref.update({ reputationScanStatus: null, reputationScanError: null, reputationScanStarted: null }).catch(() => {})
            delete data.reputationScanStatus
            delete data.reputationScanError
          }
        }

        return {
          id: doc.id,
          ...data,
          userName: typeof data.userName === "string" ? data.userName : namen[data.userId] ?? "",
          createdAt: data.createdAt?.toDate?.()?.toISOString() ?? null,
        }
      })
      .sort((a, b) => {
        if (!a.createdAt) return 1
        if (!b.createdAt) return -1
        return b.createdAt.localeCompare(a.createdAt)
      })
    return NextResponse.json({ aanvragen })
  } catch {
    return NextResponse.json({ error: "Aanvragen ophalen mislukt." }, { status: 500 })
  }
}
