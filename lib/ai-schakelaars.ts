// The switches for everything the portal does with the AI. All are off.
//
// Olivier, 2026-12-09 14:09: "Zet nu alles wat met AI gedaan moet worden uit.
// Ik wil nu de check opnieuw doen op de aanvraag [...] en hij geeft aan dat AI
// credits op zijn." The account at the supplier had no credit, so every part
// that asked the model ended in a failure, and the achtergrondcheck threw
// away what the registers had already answered.
//
// The portal uses the AI in three places. Each has its own switch:
//
//   1. Reading documents (Gegevens extraheren, the pre-fill of a termsheet).
//      Off since 2026-12-08: lib/ai-lezen.ts.
//   2. The search on the internet in the achtergrondcheck. Off since
//      2026-12-09: the check asks the three registers (sanctions and PEP,
//      curatele and bewind, insolvency) and reports those, with a line that
//      the search on the internet was not done (lib/register-rapport.ts).
//   3. The chat on the page /faq. Off since 2026-12-09: the page says the
//      assistant is not available and gives the phone number and the address.
//
// Off means that nothing is sent to the model, so nothing can fail on credit.
//
// To turn one on again: set its constant to true. The settings
// AI_ACHTERGRONDCHECK and AI_CHAT ("aan" or "uit") go over the constants; the
// tests use them.
//
// No imports: the browser loads this too, to say on the screen what is off.

const instelling = (naam: string): string =>
  typeof process !== "undefined" && process.env ? String(process.env[naam] || "").toLowerCase() : ""

export const AI_ZOEKEN_STANDAARD = false

/** Whether the achtergrondcheck searches the internet with the AI. */
export function aiZoekenAan(): boolean {
  const v = instelling("AI_ACHTERGRONDCHECK")
  return v === "aan" ? true : v === "uit" ? false : AI_ZOEKEN_STANDAARD
}

/** What the screens say when it is off. */
export const AI_ZOEKEN_UIT_TEKST =
  "De zoekopdrachten op internet door de AI staan uit. De check raadpleegt alleen de registers: sanctie- en PEP-lijsten, curatele en bewind, en insolventie."

export const AI_CHAT_STANDAARD = false

/** Whether the chat on the site answers with the AI. */
export function aiChatAan(): boolean {
  const v = instelling("AI_CHAT")
  return v === "aan" ? true : v === "uit" ? false : AI_CHAT_STANDAARD
}
