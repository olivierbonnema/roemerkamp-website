// The switch for reading documents with the AI.
//
// Olivier, 2026-12-08 16:58: "Zet de AI check voor nu even uit", and asked
// which part: "Stukken lezen door de AI". The account at the supplier had no
// credit, so every document that needed the model came back as a failure.
//
// Off means: "Gegevens extraheren" and the pre-fill of a termsheet send
// nothing to the model. What the portal reads by a fixed rule still works:
// the omschrijving out of an akte van levering (lib/akte-omschrijving.ts) and
// the hypotheekinformatie of the Kadaster (lib/kadaster-hypotheek.ts). A
// document that needs the model is named as not read, without a failure.
//
// This switch is only about reading documents. The search on the internet in
// the achtergrondcheck and the chat on the site have their own switches, off
// since 2026-12-09: lib/ai-schakelaars.ts.
//
// To turn it on again: set AI_LEZEN_STANDAARD to true. The setting
// AI_STUKKEN_LEZEN ("aan" or "uit") goes over it; the tests use that.
//
// No imports: the browser loads this too, to say on the screen that it is off.

export const AI_LEZEN_STANDAARD = false

export function aiLezenAan(): boolean {
  const v = typeof process !== "undefined" && process.env ? String(process.env.AI_STUKKEN_LEZEN || "").toLowerCase() : ""
  return v === "aan" ? true : v === "uit" ? false : AI_LEZEN_STANDAARD
}

/** What the screens say when it is off. */
export const AI_LEZEN_UIT_TEKST = "Het lezen van stukken door de AI staat uit."
