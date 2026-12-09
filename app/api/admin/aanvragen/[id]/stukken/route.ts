import { NextRequest, NextResponse } from "next/server"
import { adminDb } from "@/lib/firebase-admin"
import { verifyAdmin } from "@/lib/admin-auth"
import { leesRecord, STUKKEN, type StukHerkend, type StukRecord } from "@/lib/dossier-uitlezen"
import { STUKSOORT } from "@/lib/stuksoorten"
import { onderpandenVan } from "@/lib/kadaster"
import { logActivity } from "@/lib/activity-log"

// Admin-only: what "Gegevens extraheren" read of the documents of an aanvraag
// (lib/dossier-uitlezen.ts), for the window "Gegevens uit de stukken".
//
// GET  the documents, in the order of the overview: identity first, then the
//      company, the figures, the onderpand, debts and the rest; documents that
//      were not read at the end. And the addresses of the onderpanden of the
//      aanvraag, so the window can put the documents under their onderpand.
//      Every record also says what was measured (text or scan, pages) and
//      which kind the rules think it is (lib/stuk-herkennen.ts).
// POST { stuk, soort }: a colleague sets the kind of one document by hand.
//      `soort` is a kind of lib/stuksoorten.ts, or "" for "none of these".
//      Only the kind is set; nothing of the document is read or changed, and
//      the choice stays when the dossier is read again.

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await verifyAdmin(req)
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const { id } = await params
  try {
    const aanvraag = adminDb.collection("aanvragen").doc(id)
    const snap = await aanvraag.get()
    if (!snap.exists) return NextResponse.json({ error: "Aanvraag niet gevonden." }, { status: 404 })
    const data = snap.data() || {}
    const stukken = (await aanvraag.collection(STUKKEN).get()).docs
      .map((d) => leesRecord(d.id, d.data()))
      .filter((r): r is StukRecord => r !== null)
      .sort((a, b) => plek(a) - plek(b) || a.naam.localeCompare(b.naam, "nl"))
    return NextResponse.json({
      stukken,
      onderpanden: onderpandenVan(data).map((o) => [o.adres, [o.postcode, o.plaats].filter(Boolean).join(" ")].filter(Boolean).join(", ")),
      gelezenOp: typeof data.analysisReadyAt === "number" ? data.analysisReadyAt : null,
      over: typeof data.analysisRest === "number" ? data.analysisRest : 0,
      // Where the reading stands, so the window can follow a run it started
      // itself and say why the last one failed.
      status: typeof data.analysisStatus === "string" ? data.analysisStatus : null,
      fout: data.analysisStatus === "error" && typeof data.analysisError === "string" ? data.analysisError : null,
    })
  } catch (err) {
    console.error("[admin/stukken] list failed:", err instanceof Error ? err.message : "unknown")
    return NextResponse.json({ error: "De gegevens uit de stukken ophalen is niet gelukt." }, { status: 500 })
  }
}

function plek(r: StukRecord): number {
  if (r.status !== "gelezen") return 1000
  return STUKSOORT[r.soort || ""]?.volgorde ?? 90
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await verifyAdmin(req)
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const { id } = await params
  let body: { stuk?: unknown; soort?: unknown } = {}
  try { body = await req.json() } catch { return NextResponse.json({ error: "Ongeldig verzoek." }, { status: 400 }) }
  const stuk = typeof body.stuk === "string" ? body.stuk : ""
  const soort = typeof body.soort === "string" ? body.soort : null
  if (!stuk || stuk.includes("/") || soort === null || (soort !== "" && !STUKSOORT[soort])) {
    return NextResponse.json({ error: "Kies een soort uit de lijst." }, { status: 400 })
  }
  try {
    const ref = adminDb.collection("aanvragen").doc(id).collection(STUKKEN).doc(stuk)
    const snap = await ref.get()
    if (!snap.exists) return NextResponse.json({ error: "Dit stuk staat niet meer in het dossier." }, { status: 404 })
    const herkend: StukHerkend = { soort, wijze: "hand", door: admin.email || admin.uid, op: Date.now() }
    await ref.update({ herkend })
    await logActivity({ action: "stuk_soort_gezet", userId: admin.uid, userEmail: admin.email || "", targetId: id, targetType: "aanvraag", details: { soort: soort || "geen" } })
    return NextResponse.json({ ok: true, herkend })
  } catch (err) {
    console.error("[admin/stukken] setting the kind failed:", err instanceof Error ? err.message : "unknown")
    return NextResponse.json({ error: "De soort bewaren is niet gelukt." }, { status: 500 })
  }
}
