"use client"

import { useEffect, useRef, useState } from "react"
import Image from "next/image"
import { Check, X } from "lucide-react"
import {
  LENING_FASEN, dagenTot, fmtBedrag, fmtBedragKort, fmtDagenTot, fmtDatum, fmtDuur, fmtPct, leningFase,
  passeerIsSchatting, renteLeningnemer, renteNetto,
  type Lening, type LeningFase,
} from "@/lib/leningen"

// Beheer > Dashboard > "Volledig scherm": the loans alone, for the television
// in the office.
//
// Olivier, 4 December 2026: a large television hangs in the office to follow
// the loans. He wants to see only the loans, without the menu beside them and
// without what is around them: the loans with a termsheet, the loans with a
// quote and the totals. After the first version: "Hou het in dezelfde stijl
// als de rest van het portaal maar maak het een stuk netter en strakker. Zodat
// het er professioneler uitziet." On 7 December 2026: "Kan je zorgen dat in het
// fullscreen overzicht ook de ingediende aanvragen komen te staan": so the
// third phase, "Recent ontvangen", is listed too, under the other two.
//
// So it is the portal, set as a board: the dark blue of the menu as a band on
// top with the logo, the totals in one row between thin lines, and the tables
// whose columns stand on the same grid.
//
// That grid is one CSS grid for all tables (KOLOMMEN), and every table and
// every row in it is a subgrid. A column is as wide as the widest text in it,
// in any table, and never narrower than its width in the design. So no
// text is cut off, whatever letters the computer draws with: the screen uses
// the letters of the computer it runs on, and those differ in width (found on
// 2026-12-07: "24 mnd" and "18 dec 2026" were cut off on a Mac). Only the name
// of the project gives way, with dots, when a row is too full.
//
// What can be clicked: the cross, and the four marks of a row (Olivier,
// 2026-12-07: "Zorg dat de knoppen werken in full screen", and asked which:
// the ticks). A click on a mark sets or clears that step, as the tick on the
// dashboard does. The data, saving a tick, the reading every minute and the
// full screen of the browser are in admin-leningen.tsx.
//
// Size: the view is drawn 1440 px wide and scaled to the width of the window,
// so it fills a television and a laptop alike and the rows keep their size.
// What does not fit under each other is reached by scrolling (Olivier,
// 2026-12-07: "Maak de aanvraagregels groter en zorg dat je kan scrollen.
// Zodat het niet allemaal in 1 scherm hoeft te passen"). Before that the view
// was drawn wider, and so smaller, until everything fitted on one screen.

const BREEDTE = 1440

const FASE_DOT: Record<LeningFase, string> = {
  termsheet: "bg-[#1E3A5F]",
  quote: "bg-[#F75D20]",
  ontvangen: "bg-gray-300",
}

// In the order a loan goes through them.
const STAPPEN = [
  { key: "quote", label: "Quote" },
  { key: "termsheet", label: "Termsheet" },
  { key: "betaald", label: "Betaald" },
  { key: "gefund", label: "Gefund" },
] as const

// The columns of every table: every column is at least its width in the design
// and grows with its widest text. The column of the project is as wide as the
// longest name (Olivier, 2026-12-07: too much room between the name and the
// hoofdsom); a remark does not make it wider and shows as far as there is room
// beside the name. What is left of the width is spread between the columns.
const KOLOMMEN = [
  "minmax(220px, max-content)",  // project: as wide as the longest name, so the amount stands close to it
  "minmax(122px, max-content)",  // hoofdsom
  ...STAPPEN.map(() => "minmax(62px, max-content)"),
  "minmax(84px, max-content)",   // rente leningnemer
  "minmax(76px, max-content)",   // bruto rente
  "minmax(76px, max-content)",   // netto rente
  "minmax(76px, max-content)",   // duur
  "minmax(87px, max-content)",   // zekerheid
  "minmax(76px, max-content)",   // LTV
  "minmax(103px, max-content)",  // passeerdatum
  "minmax(117px, max-content)",  // the days until it
].join(" ")
// A table and a row take over the columns of the grid they stand in.
const SUBGRID = "grid grid-cols-subgrid col-span-full"

// No alignment in the base: a cell says itself whether it stands left, right or in the middle.
const TH = "px-3 pb-2.5 text-[12px] leading-tight font-medium font-sans text-gray-500 whitespace-nowrap"
const TD = "px-3 py-[7px] text-[14px] leading-6 font-sans text-gray-700 whitespace-nowrap"
const GEEN = <span className="text-gray-300">-</span>

const leningenTekst = (n: number) => (n === 1 ? "1 lening" : `${n} leningen`)
const tijd = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`
// "Vrijdag 4 december 2026"
function datum(d: Date) {
  const t = d.toLocaleDateString("nl-NL", { weekday: "long", day: "numeric", month: "long", year: "numeric" })
  return t.charAt(0).toUpperCase() + t.slice(1)
}

// One step of a loan: a filled mark when it is done, an open ring when not.
// It is a tick box that looks like the mark: a click sets or clears the step.
// The button is larger than the mark, so it is easy to hit on a large screen.
function Stap({ ja, label, project, onClick }: { ja: boolean; label: string; project: string; onClick: () => void }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={ja}
      aria-label={`${label}: ${project}`}
      title={ja ? `${label} uitzetten` : `${label} aanzetten`}
      onClick={onClick}
      className="group inline-flex items-center justify-center w-8 h-8 -my-[7px] rounded-full align-middle cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A5F]/40"
    >
      {ja ? (
        <span className="inline-flex items-center justify-center w-[18px] h-[18px] rounded-full bg-[#1E3A5F] text-white group-hover:bg-[#2b4f7f] transition-colors">
          <Check size={12} strokeWidth={3} />
        </span>
      ) : (
        <span className="inline-block w-[18px] h-[18px] rounded-full border border-gray-200 group-hover:border-[#1E3A5F] transition-colors" />
      )}
    </button>
  )
}

function Totaal({ label, value, sub, fase }: { label: string; value: string; sub: string; fase?: LeningFase }) {
  return (
    <div data-tegel={label} className="px-6 py-3.5">
      <p className="text-[13px] font-sans text-gray-500 flex items-center gap-2">
        {fase && <span className={`w-2 h-2 rounded-full shrink-0 ${FASE_DOT[fase]}`} aria-hidden="true" />}
        {label}
      </p>
      <p className="font-serif text-[30px] leading-9 text-[#1E3A5F] mt-1.5 whitespace-nowrap tabular-nums">{value}</p>
      <p className="text-[12px] font-sans text-gray-400 mt-1">{sub}</p>
    </div>
  )
}

export function LeningenScherm({ leningen, perFase, totals, today, bijgewerkt, fout, onToggle, onClose }: {
  /** The loans of the overview (not the archive), already in order. */
  leningen: Lening[]
  perFase: Record<LeningFase, { aantal: number; hoofdsom: number }>
  totals: { aantal: number; hoofdsom: number; gefund: number; gefundAantal: number; nogTeFunden: number; nogTeFundenAantal: number }
  today: string
  bijgewerkt: Date | null
  /** What went wrong with the last tick, "" when nothing did. */
  fout: string
  /** Sets or clears a step of a loan. */
  onToggle: (l: Lening, key: "quote" | "termsheet" | "betaald" | "gefund") => void
  onClose: () => void
}) {
  const outer = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const [maat, setMaat] = useState({ schaal: 1, hoogte: 0 })

  useEffect(() => {
    const pas = () => {
      const o = outer.current
      const i = inner.current
      if (!o || !i || !i.offsetHeight || !o.clientWidth) return
      const schaal = o.clientWidth / BREEDTE
      setMaat((m) => (Math.abs(m.schaal - schaal) < 0.001 && m.hoogte === i.offsetHeight ? m : { schaal, hoogte: i.offsetHeight }))
    }
    pas()
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(pas)
    if (observer && inner.current) observer.observe(inner.current)
    window.addEventListener("resize", pas)
    return () => { observer?.disconnect(); window.removeEventListener("resize", pas) }
  }, [])

  const row = (l: Lening) => {
    const dagen = l.passeerDatum && !(l.passeerTekst && passeerIsSchatting(l.passeerTekst)) ? dagenTot(l.passeerDatum, today) : null
    return (
      <div key={l.id} role="row" data-lening={l.id} className={`${SUBGRID} items-center border-b border-gray-100 last:border-b-0`}>
        <div role="cell" data-kolom="project" className={`${TD} pl-6 min-w-0 flex items-baseline`}>
          {/* Not bold and see-through on purpose (Olivier, 2026-12-07): the screen hangs in the
              office, and a name must not be readable from across the room. First at 45%, then
              "nog 20% lichter": 36%. */}
          <span data-naam className="min-w-0 overflow-hidden text-ellipsis font-normal text-gray-900/[0.36]">{l.project}</span>
          {/* Width 0 and growing: the remark takes the room that is left and asks for none. */}
          {l.opmerking && <span data-opmerking className="w-0 grow min-w-0 overflow-hidden text-ellipsis ml-2.5 text-[13px] text-gray-500">{l.opmerking}</span>}
        </div>
        <div role="cell" className={`${TD} text-right tabular-nums font-semibold text-[#1E3A5F]`}>{fmtBedrag(l.hoofdsom) || GEEN}</div>
        {STAPPEN.map((s) => (
          <div role="cell" key={s.key} className={`${TD} !px-2 text-center`}><Stap ja={l[s.key]} label={s.label} project={l.project} onClick={() => onToggle(l, s.key)} /></div>
        ))}
        <div role="cell" className={`${TD} text-right tabular-nums`}>{fmtPct(renteLeningnemer(l.brutoRente)) || GEEN}</div>
        <div role="cell" className={`${TD} text-right tabular-nums`}>{fmtPct(l.brutoRente) || GEEN}</div>
        <div role="cell" className={`${TD} text-right tabular-nums`}>{fmtPct(renteNetto(l.brutoRente)) || GEEN}</div>
        <div role="cell" data-kolom="duur" className={`${TD} pl-6`}>{fmtDuur(l.duurMaanden) || GEEN}</div>
        <div role="cell" data-kolom="zekerheid" className={TD}>{l.zekerheid || GEEN}</div>
        <div role="cell" data-kolom="ltv" className={TD}>{l.ltv || GEEN}</div>
        <div role="cell" data-kolom="passeerdatum" className={`${TD} tabular-nums`}>
          {l.passeerDatum ? fmtDatum(l.passeerDatum) : l.passeerTekst ? <span className="text-gray-500">{l.passeerTekst}</span> : GEEN}
        </div>
        <div role="cell" data-kolom="dagen" className={`${TD} pr-6 text-right text-[13px]`}>
          {l.passeerDatum && l.passeerTekst && passeerIsSchatting(l.passeerTekst) ? (
            <span className="text-gray-400">geschat</span>
          ) : dagen !== null ? (
            <span className={dagen < 0 ? "text-amber-600 font-medium" : dagen <= 7 ? "text-[#F75D20] font-medium" : "text-gray-400"}>{fmtDagenTot(dagen)}</span>
          ) : null}
        </div>
      </div>
    )
  }

  return (
    <div ref={outer} data-volledig-scherm className="fixed inset-0 z-[10000] bg-[#f8f8fa] overflow-x-hidden overflow-y-auto">
      <div style={{ height: maat.hoogte * maat.schaal }}>
        <div ref={inner} style={{ width: BREEDTE, transform: `scale(${maat.schaal})`, transformOrigin: "top left" }}>
          <header className="bg-[#1E3A5F] px-10 h-[76px] flex items-center gap-7">
            <Image src="/images/lange-logo.svg" alt="Lange & Partners" width={220} height={55} className="h-[54px] w-auto brightness-0 invert" priority />
            <span className="w-px h-9 bg-white/20" aria-hidden="true" />
            <h1 className="font-serif text-[26px] leading-none font-normal text-white">Leningen in voorbereiding</h1>
            {bijgewerkt && (
              <p className="ml-auto mr-12 text-right font-sans">
                <span className="block text-[15px] leading-5 text-white">{datum(bijgewerkt)}</span>
                <span className="block text-[12px] leading-5 text-white/55 tabular-nums">Bijgewerkt om {tijd(bijgewerkt)}</span>
              </p>
            )}
          </header>

          <div className="px-10 pt-5 pb-6">
            {fout && <p role="alert" className="mb-4 px-5 py-3 rounded-xl border border-red-200 bg-red-50 text-[14px] font-sans text-red-700">{fout}</p>}
            <div className="grid grid-cols-6 divide-x divide-gray-200 border border-gray-200 rounded-xl bg-white">
              <Totaal label="Aanvragen ingediend" value={fmtBedragKort(perFase.ontvangen.hoofdsom)} sub={leningenTekst(perFase.ontvangen.aantal)} fase="ontvangen" />
              <Totaal label="Uitstaande quotes" value={fmtBedragKort(perFase.quote.hoofdsom)} sub={leningenTekst(perFase.quote.aantal)} fase="quote" />
              <Totaal label="Termsheet uitgebracht" value={fmtBedragKort(perFase.termsheet.hoofdsom)} sub={leningenTekst(perFase.termsheet.aantal)} fase="termsheet" />
              <Totaal label="Totale hoofdsom" value={fmtBedragKort(totals.hoofdsom)} sub={leningenTekst(totals.aantal)} />
              <Totaal label="Gefund" value={fmtBedragKort(totals.gefund)} sub={leningenTekst(totals.gefundAantal)} />
              <Totaal label="Nog te funden" value={fmtBedragKort(totals.nogTeFunden)} sub={`${leningenTekst(totals.nogTeFundenAantal)} met termsheet`} />
            </div>

            <div data-tabellen className="grid justify-between" style={{ gridTemplateColumns: KOLOMMEN }}>
            {LENING_FASEN.map((fase) => {
              const rows = leningen.filter((l) => leningFase(l) === fase.id)
              const som = rows.reduce((sum, l) => sum + l.hoofdsom, 0)
              return (
                <section key={fase.id} data-fase={fase.id} role="table" aria-labelledby={`scherm-fase-${fase.id}`} className={`${SUBGRID} relative mt-4 border border-gray-200 rounded-xl bg-white overflow-hidden`}>
                  {/* The band behind the column names. One block, so it shows no seams when the view is scaled. */}
                  {rows.length > 0 && <div className="absolute inset-x-0 top-12 h-12 bg-[#f8f8fa] border-y border-gray-200" aria-hidden="true" />}
                  <div className="col-span-full flex items-center gap-3 px-6 h-12">
                    <span className={`w-2.5 h-2.5 rounded-full ${FASE_DOT[fase.id]}`} aria-hidden="true" />
                    <h2 id={`scherm-fase-${fase.id}`} className="font-serif text-[20px] leading-none font-normal text-[#1E3A5F]">{fase.label}</h2>
                    <span className="px-2.5 py-0.5 rounded-full bg-gray-100 text-gray-600 text-[13px] font-medium font-sans tabular-nums">{rows.length}</span>
                    {rows.length > 0 && <span className="ml-auto font-serif text-[20px] leading-none text-[#1E3A5F] tabular-nums">{fmtBedrag(som) || "€ 0"}</span>}
                  </div>
                  {rows.length === 0 ? (
                    <p className="col-span-full px-6 pb-5 text-[14px] font-sans text-gray-400">{fase.leeg}</p>
                  ) : (
                    <>
                      <div role="row" data-kop className={`${SUBGRID} relative h-12 items-end`}>
                        <div role="columnheader" className={`${TH} pl-6 text-left`}>Project</div>
                        <div role="columnheader" className={`${TH} text-right`}>Hoofdsom</div>
                        {STAPPEN.map((s) => <div role="columnheader" key={s.key} className={`${TH} !px-0 text-center`}>{s.label}</div>)}
                        <div role="columnheader" className={`${TH} text-right`}>Rente<br />leningnemer</div>
                        <div role="columnheader" className={`${TH} text-right`}>Bruto<br />rente</div>
                        <div role="columnheader" className={`${TH} text-right`}>Netto<br />rente</div>
                        <div role="columnheader" className={`${TH} pl-6 text-left`}>Duur</div>
                        <div role="columnheader" className={`${TH} text-left`}>Zekerheid</div>
                        <div role="columnheader" className={`${TH} text-left`}>LTV</div>
                        <div role="columnheader" className={`${TH} col-span-2 text-left`}>Passeerdatum</div>
                      </div>
                      <div role="rowgroup" className={`${SUBGRID} relative`}>{rows.map(row)}</div>
                    </>
                  )}
                </section>
              )
            })}
            </div>
          </div>
        </div>
      </div>
      <button
        onClick={onClose}
        aria-label="Volledig scherm sluiten"
        title="Sluiten (Esc)"
        className="fixed top-0 right-0 flex items-center justify-center text-white/50 hover:text-white transition-colors"
        style={{ width: 76 * maat.schaal, height: 76 * maat.schaal }}
      >
        <X size={Math.round(20 * maat.schaal)} />
      </button>
    </div>
  )
}
