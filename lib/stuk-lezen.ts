// Reading ONE document of a dossier: which kind it is and what its fields say.
// The model does the reading (lib/ai.ts); this module tells it what to look
// for (lib/stuksoorten.ts) and trusts nothing of what comes back until it has
// the shape that was asked for.
//
// This replaces the two steps of the Python service (classify, then extract).
// One request per document does both, with the list of kinds as the part of
// the instruction that is the same for every document.

import { vraagAi, aiUitleg, type AiAntwoord, type AiBijlage, type AiVraag } from "@/lib/ai"
import { maskeer } from "@/lib/dossier-lezen"
import { OVERIG, STUKSOORT, STUKSOORTEN, type Stuksoort, type Veld, type Veldwaarde } from "@/lib/stuksoorten"

// Raise this when the kinds or their fields change in a way that makes what
// was read before stale: every document is then read again.
// 2 (2026-12-08): a mortgage also says which right it rests on and which other objects are under it.
export const STUK_VERSIE = 2

export const MAX_TEKENS_STUK = 80_000
// What the supplier takes as a document it looks at itself.
export const MAX_SCAN_BYTES = 20_000_000
export const MAX_SCAN_PAGINAS = 100
export const MAX_AFBEELDING_BYTES = 5_000_000

const TYPE: Record<Veld["soort"], string> = {
  tekst: "text", bedrag: "number, euros", getal: "number", procent: "number, percent", ja_nee: "true/false", letterlijk: "text, LITERAL", lijst: "list",
}

function veldregel(v: Veld, inspringen = ""): string {
  const kop = `${inspringen}- ${v.sleutel} (${TYPE[v.soort]}): ${v.uitleg}`
  if (v.soort !== "lijst" || !v.velden) return kop
  return [`${kop} Each entry is an object with:`, ...v.velden.map((s) => veldregel(s, `${inspringen}  `))].join("\n")
}

let instructieTekst = ""

/** The part of the instruction that is the same for every document. */
export function instructie(): string {
  if (instructieTekst) return instructieTekst
  const soorten = STUKSOORTEN.map((s) => [`## ${s.sleutel}: ${s.uitleg}`, ...(s.velden.length ? s.velden.map((v) => veldregel(v)) : ["(no fields)"])].join("\n")).join("\n\n")
  instructieTekst = `You read the documents of loan applications for a Dutch non-bank lender (Lange & Partners). The documents are Dutch, sometimes English or German.

You get ONE document: its file name and either its text or the document itself. Do two things:
1. Decide which ONE kind of document it is, from the list below. When nothing fits, the kind is "${OVERIG}".
2. Read the fields of that kind from the document.

Rules:
- Only what the document itself states. Do not guess, estimate or calculate. A field the document does not state is null.
- Money is a number in euros, without separators or currency sign. A percentage is a number. A date is YYYY-MM-DD.
- When the document covers several years or periods, take the most recent one.
- A field marked LITERAL is copied word for word, in the same order, without shortening or correcting anything.
- A list has one entry per item. An empty list [] means the document says there are none; null means the document says nothing about it.
- Text shown as [BSN-MASKED], [IBAN-MASKED] or [DOCNR-MASKED] was hidden on purpose. A field that would hold it is null.
- Never return a burgerservicenummer (BSN), a bank account number or the number of an identity document, also not when you can read it. Such a field is null.

Answer with ONLY a JSON object, no explanation and no code fence:
{"type": "<kind>", "confidence": <0 to 1>, "fields": { <the fields of that kind> }}

The kinds and their fields:

${soorten}`
  return instructieTekst
}

// The pdfs the portal itself puts in a dossier have a fixed name
// (app/api/admin/aanvragen/[id]/kadaster/...), and so does the summary of the
// application. Their kind does not have to be guessed.
const NAMEN: [RegExp, string][] = [
  [/^Kadaster Eigendomsinformatie /i, "kadaster_eigendom"],
  [/^Kadaster Hypotheekinformatie /i, "kadaster_hypotheek"],
  [/^Kadaster Akte /i, "akte_levering"],
  [/^Kadaster Kadastrale kaart /i, "kadastrale_kaart"],
  [/^aanvraag-samenvatting\.txt$/i, "application_summary"],
]

export function soortUitNaam(naam: string): string | null {
  return NAMEN.find(([r]) => r.test(naam))?.[1] ?? null
}

// A number the model wrote as text. The Dutch way first: "310.000" is three
// hundred and ten thousand, not 310, and "4,1" is 4.1. Only what is left and
// has a single point is read the English way. Anything else is not guessed at.
function getal(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null
  if (typeof v !== "string") return null
  const s = v.replace(/[€\s]/g, "")
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s) || /^-?\d+,\d+$/.test(s)) return Number(s.replace(/\./g, "").replace(",", "."))
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s)
  return null
}

// What may not be kept: a value that is, or holds, a BSN, an IBAN or the
// number of an identity document. With a scan nothing could be masked before
// the model saw it, so it is masked on the way back.
function veilig(s: string, max: number): string | null {
  const t = maskeer(s.trim()).slice(0, max)
  if (!t) return null
  const zonder = t.replace(/\[(BSN|IBAN|DOCNR)-MASKED\]/g, "").replace(/[\s,;:.()/-]/g, "")
  return zonder ? t : null
}

function waarde(veld: Veld, v: unknown): Veldwaarde {
  if (v === null || v === undefined) return null
  switch (veld.soort) {
    case "tekst": return typeof v === "string" ? veilig(v, 2000) : typeof v === "number" ? String(v) : null
    case "letterlijk": return typeof v === "string" ? veilig(v, 3000) : null
    case "bedrag":
    case "getal":
    case "procent": return getal(v)
    case "ja_nee": return typeof v === "boolean" ? v : null
    case "lijst": {
      if (!Array.isArray(v) || !veld.velden) return null
      const rijen: Record<string, string | number | boolean | null>[] = []
      for (const r of v.slice(0, 30)) {
        if (!r || typeof r !== "object") continue
        const rij: Record<string, string | number | boolean | null> = {}
        for (const sub of veld.velden) {
          const w = waarde(sub, (r as Record<string, unknown>)[sub.sleutel])
          rij[sub.sleutel] = Array.isArray(w) ? null : w
        }
        if (Object.values(rij).some((x) => x !== null)) rijen.push(rij)
      }
      return rijen
    }
  }
}

/** The fields of a kind out of what the model answered; everything else is dropped. */
export function schoonVelden(soort: Stuksoort, ruw: unknown): Record<string, Veldwaarde> {
  const bron = ruw && typeof ruw === "object" && !Array.isArray(ruw) ? (ruw as Record<string, unknown>) : {}
  return Object.fromEntries(soort.velden.map((v) => [v.sleutel, waarde(v, bron[v.sleutel])]))
}

/** How many fields hold something. An empty list counts: "no mortgages" is an answer. */
export function gevuld(velden: Record<string, Veldwaarde>): number {
  return Object.values(velden).filter((v) => v !== null).length
}

export type Bron = { naam: string } & ({ tekst: string } | { bijlage: AiBijlage })

export type StukUitkomst =
  | { ok: true; soort: string; zekerheid: number; velden: Record<string, Veldwaarde>; model: string; ingekort: boolean }
  | { ok: false; reden: Exclude<AiAntwoord, { ok: true }>["reden"] | "antwoord"; uitleg: string }

/** The JSON object in an answer, with or without something around it. */
function json(antwoord: string): Record<string, unknown> | null {
  const kaal = antwoord.replace(/```json?\n?/g, "").replace(/```/g, "").trim()
  const start = kaal.indexOf("{")
  const eind = kaal.lastIndexOf("}")
  for (const p of [kaal, start !== -1 && eind > start ? kaal.slice(start, eind + 1) : ""]) {
    if (!p) continue
    try {
      const v = JSON.parse(p)
      if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>
    } catch { /* next */ }
  }
  return null
}

/**
 * Reads one document. Never throws. Text is masked before it goes to the
 * model; a scan or a photo goes as it is.
 */
export async function leesStuk(bron: Bron, vraag: (v: AiVraag) => Promise<AiAntwoord> = vraagAi): Promise<StukUitkomst> {
  const bekend = soortUitNaam(bron.naam)
  const kop = `File name: ${bron.naam}${bekend ? `\nThis document is known to be of the kind "${bekend}". Use that kind.` : ""}`
  let prompt: string
  let ingekort = false
  let bijlage: AiBijlage | undefined
  if ("tekst" in bron) {
    const gemaskeerd = maskeer(bron.tekst)
    ingekort = gemaskeerd.length > MAX_TEKENS_STUK
    prompt = `${kop}\n\nDocument text:\n${gemaskeerd.slice(0, MAX_TEKENS_STUK)}${ingekort ? "\n\n[the rest of the document is left out]" : ""}`
  } else {
    bijlage = bron.bijlage
    prompt = `${kop}\n\nThe document itself is attached. It is a scan or a photo: read it carefully.`
  }
  const antwoord = await vraag({ systeem: instructie(), prompt, bijlage, maxTokens: 4000, timeoutMs: 150_000 })
  if (!antwoord.ok) {
    console.error("[stuk-lezen] the model did not answer:", antwoord.reden, antwoord.melding)
    return { ok: false, reden: antwoord.reden, uitleg: aiUitleg(antwoord) }
  }
  const uit = json(antwoord.tekst)
  if (!uit) return { ok: false, reden: "antwoord", uitleg: antwoord.afgekapt ? "Het antwoord van de AI was te lang en is afgekapt." : "Het antwoord van de AI was niet leesbaar." }
  const gekozen = bekend ?? (typeof uit.type === "string" && STUKSOORT[uit.type] ? uit.type : OVERIG)
  const z = typeof uit.confidence === "number" && Number.isFinite(uit.confidence) ? Math.min(1, Math.max(0, uit.confidence)) : 0
  return { ok: true, soort: gekozen, zekerheid: bekend ? 1 : z, velden: schoonVelden(STUKSOORT[gekozen], uit.fields), model: antwoord.model, ingekort }
}
