import { NextRequest, NextResponse } from "next/server"
import { adminDb } from "@/lib/firebase-admin"
import { verifyAdmin } from "@/lib/admin-auth"
import { leesRecord, STUKKEN, type StukRecord } from "@/lib/dossier-uitlezen"
import { telStukken } from "@/lib/stukken-meting"

// Admin-only: the measurement over the documents of all aanvragen
// (lib/stukken-meting.ts), for Beheer > Instellingen.
//
// GET  counts only: how many documents, how many with text, scans and photos,
//      of how many the kind is known and how. And the aanvragen that have a
//      dossier folder, by id, so the screen can read them again one by one.
//      No name of a document or of an aanvraag is in the answer.

export const maxDuration = 60

export async function GET(req: NextRequest) {
  const admin = await verifyAdmin(req)
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  try {
    const aanvragen = (await adminDb.collection("aanvragen").get()).docs
    const metMap = aanvragen.filter((d) => typeof d.data()?.driveFolderId === "string" && d.data().driveFolderId)
    const records: StukRecord[] = []
    let gemeten = 0
    for (const d of metMap) {
      const eigen = (await d.ref.collection(STUKKEN).get()).docs.map((s) => leesRecord(s.id, s.data())).filter((r): r is StukRecord => r !== null)
      if (eigen.length > 0) gemeten++
      records.push(...eigen)
    }
    return NextResponse.json({
      aanvragen: aanvragen.length,
      metMap: metMap.length,
      gemeten,
      meting: telStukken(records),
      dossiers: metMap.map((d) => ({ id: d.id, bezig: d.data().analysisStatus === "analyzing" })),
    })
  } catch (err) {
    console.error("[admin/stukken-meting] failed:", err instanceof Error ? err.message : "unknown")
    return NextResponse.json({ error: "De meting ophalen is niet gelukt." }, { status: 500 })
  }
}
