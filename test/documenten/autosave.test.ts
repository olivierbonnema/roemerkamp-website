// The rule for saving a form by itself (lib/autosave.ts), without a browser
// and without a real clock.
//
// Run from the repo root:
//   npx tsx test/documenten/autosave.test.ts
import { Autosaver, autosaveTekst, type AutosaveStatus } from "../../lib/autosave"

let fails = 0
const ok = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${extra ? ": " + extra : ""}`); if (!cond) fails++
}

function opstelling(over: { faal?: () => boolean; traag?: boolean } = {}) {
  const s = {
    form: { naam: "" } as Record<string, unknown> | undefined,
    aangeraakt: false,
    klok: 1_000_000,
    bewaard: [] as { data: unknown; laatste: boolean }[],
    statussen: [] as AutosaveStatus[],
    los: null as null | ((ok: boolean) => void),
  }
  const saver = new Autosaver<Record<string, unknown>>({
    lees: () => (s.form ? { ...s.form } : undefined),
    aangeraakt: () => s.aangeraakt,
    nu: () => s.klok,
    opStatus: (st) => s.statussen.push(st),
    bewaar: (data, o) => {
      s.bewaard.push({ data, laatste: o.laatste })
      if (over.traag) return new Promise<boolean>((resolve) => { s.los = resolve })
      return Promise.resolve(!(over.faal && over.faal()))
    },
  })
  return { s, saver }
}

async function main() {
  /* ---------- nothing is saved that nobody changed ---------- */
  let { s, saver } = opstelling()
  await saver.tik()
  await saver.tik()
  ok("opening a form saves nothing", s.bewaard.length === 0 && s.statussen.length === 0)
  s.form = { naam: "", advisor: "Anna Adviseur" }
  await saver.tik()
  ok("a form that changes by itself (settings arrive) is not saved", s.bewaard.length === 0 && !saver.vuil())
  s.aangeraakt = true
  await saver.tik()
  ok("touching without changing saves nothing", s.bewaard.length === 0)

  /* ---------- a change is saved at the next tick ---------- */
  s.form = { naam: "J", advisor: "Anna Adviseur" }
  ok("a change that is not saved yet is known", saver.vuil())
  await saver.tik()
  ok("the change is saved, once", s.bewaard.length === 1 && JSON.stringify(s.bewaard[0].data) === '{"naam":"J","advisor":"Anna Adviseur"}' && s.bewaard[0].laatste === false)
  ok("the status goes from busy to saved, with the time", s.statussen.map((x) => x.stand).join(",") === "bezig,opgeslagen" && s.statussen[1].op === 1_000_000 && !saver.vuil())
  await saver.tik()
  await saver.tik()
  ok("the same form is not sent again", s.bewaard.length === 1)
  s.form = { naam: "Ja", advisor: "Anna Adviseur" }; await saver.tik()
  s.form = { naam: "Jan", advisor: "Anna Adviseur" }; await saver.tik()
  ok("every change after that too", s.bewaard.length === 3 && (s.bewaard[2].data as { naam: string }).naam === "Jan")
  s.form = undefined
  await saver.tik()
  ok("a form that cannot be read is left alone", s.bewaard.length === 3 && !saver.vuil())

  /* ---------- one save at a time ---------- */
  ;({ s, saver } = opstelling({ traag: true }))
  await saver.tik()
  s.aangeraakt = true
  s.form = { naam: "A" }
  const eerste = saver.tik()
  s.form = { naam: "AB" }
  await saver.tik()
  await saver.tik()
  ok("while a save runs no second one is started", s.bewaard.length === 1)
  s.los?.(true); await eerste
  ok("what changed during the save is still known as not saved", saver.vuil())
  const tweede = saver.tik()
  ok("and goes with the next tick", s.bewaard.length === 2 && (s.bewaard[1].data as { naam: string }).naam === "AB")
  s.los?.(true); await tweede
  ok("after which nothing is left", !saver.vuil())

  /* ---------- a save that fails ---------- */
  let faalt = true
  ;({ s, saver } = opstelling({ faal: () => faalt }))
  await saver.tik()
  s.aangeraakt = true
  s.form = { naam: "B" }
  await saver.tik()
  ok("a failed save is reported and the form stays not saved", s.statussen[s.statussen.length - 1].stand === "fout" && saver.vuil() && s.bewaard.length === 1)
  s.klok += 1000; await saver.tik()
  s.klok += 1000; await saver.tik()
  ok("it is not tried again every second", s.bewaard.length === 1)
  s.klok += 3500; await saver.tik()
  ok("but after the pause it is", s.bewaard.length === 2)
  faalt = false
  s.klok += 5000; await saver.tik()
  ok("and when it works the form is saved", s.bewaard.length === 3 && !saver.vuil() && s.statussen[s.statussen.length - 1].stand === "opgeslagen")
  faalt = true
  s.form = { naam: "BC" }
  await saver.tik()
  s.klok += 100
  await saver.nuOpslaan()
  ok("leaving the page does not wait for the pause, and says it is the last chance", s.bewaard.length === 5 && s.bewaard[4].laatste === true)

  /* ---------- a save that throws ---------- */
  const gooit = new Autosaver<{ a: number }>({ lees: () => ({ a: waarde }), aangeraakt: () => true, bewaar: () => { throw new Error("geen verbinding") } })
  let waarde = 1
  await gooit.tik(); waarde = 2
  let gegooid = false
  try { await gooit.tik() } catch { gegooid = true }
  ok("a save that throws is a failed save, not a crash", !gegooid && gooit.vuil())

  /* ---------- the button Opslaan ---------- */
  ;({ s, saver } = opstelling())
  await saver.tik()
  s.aangeraakt = true
  s.form = { naam: "C" }
  saver.opgeslagen()
  await saver.tik()
  ok("what the button saved is not sent again", s.bewaard.length === 0 && !saver.vuil() && s.statussen[s.statussen.length - 1].stand === "opgeslagen")
  await saver.nuOpslaan()
  ok("leaving a saved form sends nothing", s.bewaard.length === 0)
  ;({ s, saver } = opstelling())
  s.aangeraakt = true
  s.form = { naam: "D" }
  await saver.nuOpslaan()
  ok("leaving before the first reading sends nothing", s.bewaard.length === 0)

  /* ---------- the line on the screen ---------- */
  const om = new Date(2026, 11, 7, 17, 3, 20).getTime()
  ok("the line: before anything is saved", autosaveTekst({ stand: "rust", op: null }) === "Wijzigingen worden automatisch opgeslagen" && autosaveTekst({ stand: "rust", op: null }, { nieuw: true }) === "Wordt automatisch opgeslagen zodra u iets invult")
  ok("the line: busy and saved", autosaveTekst({ stand: "bezig", op: null }) === "Wordt opgeslagen..." && autosaveTekst({ stand: "opgeslagen", op: om }) === "Automatisch opgeslagen om 17:03", autosaveTekst({ stand: "opgeslagen", op: om }))
  ok("the line: failed, with and without an earlier save", autosaveTekst({ stand: "fout", op: null }) === "Opslaan is niet gelukt. Er volgt een nieuwe poging." && autosaveTekst({ stand: "fout", op: om }) === "Opslaan is niet gelukt. Laatst opgeslagen om 17:03. Er volgt een nieuwe poging.")

  console.log(fails === 0 ? "\nALL PASS" : `\n${fails} FAILED`)
  process.exit(fails === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); process.exit(1) })
