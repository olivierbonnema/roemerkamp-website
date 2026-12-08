// One place that knows which model the portal asks to read documents.
//
// The termsheet pre-fill named one model in its own code. The supplier switched
// that model off on 15 June 2026; from then on every request failed, the catch
// around it said nothing, and the pre-fill quietly ran without the documents.
// Two things are different here: there is a second model to fall back on when
// the first one is refused, and the caller always gets told what happened.

import Anthropic from "@anthropic-ai/sdk"

// In this order. When the supplier retires the first one the second is asked,
// and the answer names the model that was used, so it shows up.
export const AI_MODELLEN = ["claude-sonnet-5-5", "claude-sonnet-4-6"] as const

export type AiAntwoord =
  | { ok: true; tekst: string; model: string; afgekapt: boolean }
  | { ok: false; reden: "model" | "sleutel" | "druk" | "tijd" | "fout"; melding: string }

export interface AiVraag {
  prompt: string
  maxTokens: number
  timeoutMs?: number
}

/** What the screen says when the documents could not be read by the model. */
export const AI_UITLEG: Record<Exclude<AiAntwoord, { ok: true }>["reden"], string> = {
  model: "Het AI-model waarmee het portaal de stukken leest wordt niet meer geleverd.",
  sleutel: "De sleutel waarmee het portaal de AI gebruikt wordt geweigerd.",
  druk: "De AI is op dit moment overbelast of het tegoed is op.",
  tijd: "De AI gaf niet op tijd antwoord.",
  fout: "De AI gaf een fout terug.",
}

function statusVan(err: unknown): number {
  const s = (err as { status?: unknown } | null)?.status
  return typeof s === "number" ? s : 0
}

/** Asks the model one question. Never throws. */
export async function vraagAi(vraag: AiVraag, modellen: readonly string[] = AI_MODELLEN): Promise<AiAntwoord> {
  let client: Anthropic
  try {
    client = new Anthropic()
  } catch {
    return { ok: false, reden: "sleutel", melding: "geen sleutel" }
  }
  let laatste: AiAntwoord = { ok: false, reden: "model", melding: "geen model" }
  for (const model of modellen) {
    try {
      const message = await client.messages.create(
        { model, max_tokens: vraag.maxTokens, messages: [{ role: "user", content: vraag.prompt }] },
        { timeout: vraag.timeoutMs ?? 120_000, maxRetries: 1 },
      )
      const blok = message.content.find((b) => b.type === "text")
      const tekst = blok && blok.type === "text" ? blok.text : ""
      return { ok: true, tekst, model, afgekapt: message.stop_reason === "max_tokens" }
    } catch (err) {
      const status = statusVan(err)
      const naam = err instanceof Error ? err.name : ""
      const melding = `${status || naam || "fout"}`.slice(0, 60)
      // A model the supplier no longer knows: the next one may still be there.
      if (status === 404) { laatste = { ok: false, reden: "model", melding }; continue }
      if (status === 401 || status === 403) return { ok: false, reden: "sleutel", melding }
      if (status === 429 || status === 529 || status === 402) return { ok: false, reden: "druk", melding }
      if (/timeout/i.test(naam) || /timed? ?out/i.test(err instanceof Error ? err.message : "")) return { ok: false, reden: "tijd", melding }
      return { ok: false, reden: "fout", melding }
    }
  }
  return laatste
}
