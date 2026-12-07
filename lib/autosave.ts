// Saves what a form holds by itself, shortly after it changes.
//
// Olivier, 2026-12-07: "Zorg dat aanpassingen die worden gemaakt aan de
// termsheet en de pitch elke seconden worden opgeslagen anders kunnen we
// voortgang kwijt raken als er bijvoorbeeld op een verkeerde knop hebben
// gedrukt".
//
// This file is the rule, without React and without a clock of its own, so it
// can be tested (test/documenten/autosave.test.ts). The hook that runs it
// every second is lib/use-autosave.ts.
//
// The rule:
//   - `tik()` is called every second. It reads the form and compares it with
//     what was saved last. Nothing changed: nothing happens, nothing is sent.
//   - The first reading is only remembered: opening a document saves nothing.
//   - A change is only saved after somebody touched the form (`aangeraakt`).
//     A form that changes by itself, because settings arrive late, is taken
//     as the new starting point and not saved.
//   - One save at a time. What changes during a save goes with the next tick.
//   - A save that fails is tried again after a pause, not every second.

export type AutosaveStand = "rust" | "bezig" | "opgeslagen" | "fout"

export interface AutosaveStatus {
  stand: AutosaveStand
  // When the last save succeeded, in milliseconds. null: nothing saved yet.
  op: number | null
}

export interface AutosaveOpties<T> {
  /** What the form holds now, undefined when it cannot be read yet. */
  lees: () => T | undefined
  /** Sends it to the server. true when it was saved. `laatste`: the page is being left. */
  bewaar: (data: T, opts: { laatste: boolean }) => Promise<boolean>
  /** Whether somebody typed or clicked in the form since it was opened. */
  aangeraakt: () => boolean
  opStatus?: (status: AutosaveStatus) => void
  nu?: () => number
  /** How long to wait after a save that failed. */
  wachtNaFoutMs?: number
}

export const AUTOSAVE_TIK_MS = 1000
const WACHT_NA_FOUT_MS = 5000

export class Autosaver<T> {
  // What was saved last, or the starting point, as text. null before the first reading.
  private laatst: string | null = null
  private bezig = false
  private nietVoor = 0
  private status: AutosaveStatus = { stand: "rust", op: null }

  constructor(private readonly o: AutosaveOpties<T>) {}

  private nu() { return this.o.nu ? this.o.nu() : Date.now() }

  private zet(stand: AutosaveStand, op: number | null = this.status.op) {
    this.status = { stand, op }
    this.o.opStatus?.(this.status)
  }

  private lees(): { data: T; tekst: string } | null {
    let data: T | undefined
    try { data = this.o.lees() } catch { return null }
    if (data === undefined) return null
    try { return { data, tekst: JSON.stringify(data) } } catch { return null }
  }

  /** Whether the form holds something that is not saved. */
  vuil(): boolean {
    const nu = this.lees()
    return !!nu && this.laatst !== null && nu.tekst !== this.laatst && this.o.aangeraakt()
  }

  /** The form was saved in another way (the button Opslaan): this is what stands now. */
  opgeslagen(): void {
    const nu = this.lees()
    if (!nu) return
    this.laatst = nu.tekst
    this.zet("opgeslagen", this.nu())
  }

  private async bewaar(laatste: boolean): Promise<void> {
    const nu = this.lees()
    if (!nu) return
    if (this.laatst === null) { this.laatst = nu.tekst; return }
    if (nu.tekst === this.laatst) return
    // Changed without anybody touching it: the new starting point.
    if (!this.o.aangeraakt()) { this.laatst = nu.tekst; return }
    if (this.bezig) return
    if (!laatste && this.nu() < this.nietVoor) return
    this.bezig = true
    this.zet("bezig")
    let ok = false
    try { ok = (await this.o.bewaar(nu.data, { laatste })) === true } catch { ok = false }
    this.bezig = false
    if (ok) {
      this.laatst = nu.tekst
      this.zet("opgeslagen", this.nu())
    } else {
      this.nietVoor = this.nu() + (this.o.wachtNaFoutMs ?? WACHT_NA_FOUT_MS)
      this.zet("fout")
    }
  }

  /** Called every second. */
  tik(): Promise<void> { return this.bewaar(false) }

  /** The page is being left: save now what is not saved, without waiting for the pause after a failure. */
  nuOpslaan(): Promise<void> { return this.bewaar(true) }
}

/** The line next to the button Opslaan. */
export function autosaveTekst(status: AutosaveStatus, opts: { nieuw?: boolean } = {}): string {
  const tijd = status.op === null ? "" : new Date(status.op).toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })
  if (status.stand === "bezig") return "Wordt opgeslagen..."
  if (status.stand === "fout") return tijd ? `Opslaan is niet gelukt. Laatst opgeslagen om ${tijd}. Er volgt een nieuwe poging.` : "Opslaan is niet gelukt. Er volgt een nieuwe poging."
  if (status.stand === "opgeslagen") return `Automatisch opgeslagen om ${tijd}`
  return opts.nieuw ? "Wordt automatisch opgeslagen zodra u iets invult" : "Wijzigingen worden automatisch opgeslagen"
}
