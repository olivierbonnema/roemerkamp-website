import { NextRequest, NextResponse } from "next/server"
import { verifyAdmin } from "@/lib/admin-auth"
import { logActivity } from "@/lib/activity-log"
import { beoordeelMetDeHand, historieVoor, raadpleegRegisters, standVoor, tekenAf, werkBij, type Antwoord, type Fout } from "@/lib/checks/server"

// Admin-only: the checklist on the borrower of one aanvraag (lib/checks).
//
// GET                  where every check stands. Reads only.
// GET ?historie=NR     the lines of one check, oldest first.
// POST { actie }
//   "bijwerken"        run the rules on the data the portal holds. Asks
//                      nothing outside the portal and costs nothing.
//   "registers"        { subjecten? }: ask the sanctions list, the curatele
//                      register and the insolvency register about the persons
//                      and the company of the aanvraag, or about the list a
//                      colleague corrected on the screen. Only on a click: the
//                      sanctions screening costs money per name.
//   "beoordelen"       { check, uitkomst, tekst }: an outcome by hand.
//   "aftekenen"        { check, tekst }: sign off a warning with a note.
//
// The checklist adds lines to aanvragen/{id}/checklijst. On the aanvraag
// itself it keeps one field, checklijstStand, for the card (how many warnings
// are open). It never changes the status or any other field of the aanvraag.

// The registers answer within seconds each; a hit in the insolvency register
// takes a few requests more.
export const maxDuration = 120

const isFout = (v: Antwoord | Fout | { regels: unknown } | null): v is Fout => !!v && "fout" in v

function antwoord(uit: Antwoord | Fout | { regels: unknown } | null) {
  if (uit === null) return NextResponse.json({ error: "Aanvraag niet gevonden." }, { status: 404 })
  if (isFout(uit)) return NextResponse.json({ error: uit.fout }, { status: uit.status })
  return NextResponse.json(uit)
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await verifyAdmin(req)
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const { id } = await params
  try {
    const historie = new URL(req.url).searchParams.get("historie")
    if (historie !== null) return antwoord(await historieVoor(id, Number(historie)))
    return antwoord(await standVoor(id))
  } catch (err) {
    console.error("[admin/checklijst] reading failed:", err instanceof Error ? err.message : "unknown")
    return NextResponse.json({ error: "De checklijst ophalen is niet gelukt." }, { status: 500 })
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await verifyAdmin(req)
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const { id } = await params
  let body: { actie?: unknown; check?: unknown; uitkomst?: unknown; tekst?: unknown; subjecten?: unknown }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Ongeldig verzoek." }, { status: 400 })
  }
  const door = admin.email || admin.uid
  const log = (action: "checklijst_registers" | "checklijst_beoordeeld" | "checklijst_afgetekend", details: Record<string, string>) =>
    logActivity({ action, userId: admin.uid, userEmail: admin.email || "", targetId: id, targetType: "aanvraag", details })

  try {
    if (body.actie === "bijwerken") return antwoord(await werkBij(id))

    if (body.actie === "registers") {
      const uit = await raadpleegRegisters(id, door, body.subjecten)
      if (uit && !isFout(uit)) await log("checklijst_registers", { namen: String(uit.registers?.namen.length ?? 0) })
      return antwoord(uit)
    }

    if (body.actie === "beoordelen") {
      const uit = await beoordeelMetDeHand(id, body.check, body.uitkomst, body.tekst, door)
      if (uit && !isFout(uit)) await log("checklijst_beoordeeld", { check: String(body.check), uitkomst: String(body.uitkomst) })
      return antwoord(uit)
    }

    if (body.actie === "aftekenen") {
      const uit = await tekenAf(id, body.check, body.tekst, door)
      if (uit && !isFout(uit)) await log("checklijst_afgetekend", { check: String(body.check) })
      return antwoord(uit)
    }

    return NextResponse.json({ error: "Onbekende actie." }, { status: 400 })
  } catch (err) {
    console.error("[admin/checklijst] action failed:", err instanceof Error ? err.message : "unknown")
    return NextResponse.json({ error: "De checklijst bijwerken is niet gelukt. Probeer het opnieuw." }, { status: 500 })
  }
}
