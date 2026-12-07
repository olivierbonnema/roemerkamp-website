"use client"

import { autosaveTekst, type AutosaveStatus } from "@/lib/autosave"

// The line under the buttons of a termsheet or pitch that says whether the
// form is saved (lib/autosave.ts). `extra` comes after it, for the page of a
// new document: where the document can be found.
export function AutosaveRegel({ status, nieuw, extra }: { status: AutosaveStatus; nieuw?: boolean; extra?: string }) {
  const fout = status.stand === "fout"
  return (
    <p role="status" data-autosave={status.stand} className={`-mt-3 mb-4 text-right text-xs font-sans ${fout ? "text-red-600" : "text-gray-400"}`}>
      {autosaveTekst(status, { nieuw })}
      {extra && status.stand === "opgeslagen" ? `. ${extra}` : ""}
    </p>
  )
}

// A save that leaves with the page (the tab is closed, another page is opened)
// may only be sent as "keepalive" when it is small; the browser refuses a
// larger one. A larger one is sent the ordinary way.
export const KEEPALIVE_MAX = 60_000
