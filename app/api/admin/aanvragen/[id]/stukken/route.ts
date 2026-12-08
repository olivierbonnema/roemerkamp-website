import { NextRequest, NextResponse } from "next/server"
import { adminDb } from "@/lib/firebase-admin"
import { verifyAdmin } from "@/lib/admin-auth"
import { leesRecord, STUKKEN, type StukRecord } from "@/lib/dossier-uitlezen"
import { STUKSOORT } from "@/lib/stuksoorten"
import { onderpandenVan } from "@/lib/kadaster"

// Admin-only: what "Gegevens extraheren" read of the documents of an aanvraag
// (lib/dossier-uitlezen.ts), for the window "Gegevens uit de stukken".
//
// GET  the documents, in the order of the overview: identity first, then the
//      company, the figures, the onderpand, debts and the rest; documents that
//      were not read at the end. And the addresses of the onderpanden of the
//      aanvraag, so the window can put the documents under their onderpand.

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
