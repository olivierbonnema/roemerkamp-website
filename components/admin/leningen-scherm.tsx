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
// het er professioneler uitziet."
//
// So it is the portal, set as a board: the dark blue of the menu as a band on
// top with the logo, the totals in one row between thin lines, and two tables
// whose columns stand on the same grid. Nothing can be clicked except the
// cross. The data, the reading every minute and the full screen of the browser
// are in admin-leningen.tsx.
//
// Size: the view is drawn at a fixed width and scaled to the window, so it
// fills a television and a laptop alike. Every row is one line high. When the
// rows do not fit under each other, the view is drawn wider (and so scaled
// smaller) until they do; beyond the widest it scrolls.

const SMAL = 1440
const BREED = 2400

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

// No alignment in the base: a cell says itself whether it stands left, right or in the middle.
const TH = "px-3 pb-2.5 text-[12px] leading-tight font-medium font-sans text-gray-500 whitespace-nowrap align-bottom"
const TD = "px-3 py-[7px] text-[14px] leading-6 font-sans text-gray-700 whitespace-nowrap overflow-hidden text-ellipsis"
const GEEN = <span className="text-gray-300">-</span>

const leningenTekst = (n: number) => (n === 1 ? "1 lening" : `${n} leningen`)
const tijd = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`
// "Vrijdag 4 december 2026"
function datum(d: Date) {
  const t = d.toLocaleDateString("nl-NL", { weekday: "long", day: "numeric", month: "long", year: "numeric" })
  return t.charAt(0).toUpperCase() + t.slice(1)
}

// The same widths in both tables, so their columns line up.
function Kolommen() {
  return (
    <colgroup>
      <col />
      <col className="w-[9%]" />
      {STAPPEN.map((s) => <col key={s.key} className="w-[4.6%]" />)}
      <col className="w-[6.2%]" />
      <col className="w-[5.6%]" />
      <col className="w-[5.6%]" />
      <col className="w-[5.6%]" />
      <col className="w-[6.4%]" />
      <col className="w-[5.6%]" />
      <col className="w-[7.6%]" />
      <col className="w-[8.6%]" />
    </colgroup>
  )
}

function Stap({ ja, label }: { ja: boolean; label: string }) {
  return ja ? (
    <span role="img" aria-label={`${label}: ja`} className="inline-flex items-center justify-center w-[18px] h-[18px] rounded-full bg-[#1E3A5F] text-white align-middle">
      <Check size={12} strokeWidth={3} />
    </span>
  ) : (
    <span role="img" aria-label={`${label}: nee`} className="inline-block w-[18px] h-[18px] rounded-full border border-gray-200 align-middle" />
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

export function LeningenScherm({ leningen, perFase, totals, today, bijgewerkt, onClose }: {
  /** The loans of the overview (not the archive), already in order. */
  leningen: Lening[]
  perFase: Record<LeningFase, { aantal: number; hoofdsom: number }>
  totals: { aantal: number; hoofdsom: number; gefund: number; nogTeFunden: number }
  today: string
  bijgewerkt: Date | null
  onClose: () => void
}) {
  const outer = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const [maat, setMaat] = useState({ breedte: SMAL, schaal: 1, hoogte: 0 })

  useEffect(() => {
    const pas = () => {
      const o = outer.current
      const i = inner.current
      if (!o || !i || !i.offsetHeight || !o.clientHeight) return
      // Wide enough that the content, scaled to the width of the window, is not higher than the window.
      const nodig = Math.ceil((i.offsetHeight * o.clientWidth) / o.clientHeight)
      const breedte = Math.min(BREED, Math.max(SMAL, nodig))
      const schaal = o.clientWidth / breedte
      setMaat((m) => (Math.abs(m.breedte - breedte) < 2 && Math.abs(m.schaal - schaal) < 0.001 && m.hoogte === i.offsetHeight ? m : { breedte, schaal, hoogte: i.offsetHeight }))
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
      <tr key={l.id} data-lening={l.id} className="border-b border-gray-100 last:border-b-0">
        <td className={`${TD} pl-6`}>
          <span className="font-semibold text-gray-900">{l.project}</span>
          {l.opmerking && <span className="ml-2.5 text-[13px] text-gray-500">{l.opmerking}</span>}
        </td>
        <td className={`${TD} text-right tabular-nums font-semibold text-[#1E3A5F]`}>{fmtBedrag(l.hoofdsom) || GEEN}</td>
        {STAPPEN.map((s) => (
          <td key={s.key} className={`${TD} text-center`}><Stap ja={l[s.key]} label={s.label} /></td>
        ))}
        <td className={`${TD} text-right tabular-nums`}>{fmtPct(renteLeningnemer(l.brutoRente)) || GEEN}</td>
        <td className={`${TD} text-right tabular-nums`}>{fmtPct(l.brutoRente) || GEEN}</td>
        <td className={`${TD} text-right tabular-nums`}>{fmtPct(renteNetto(l.brutoRente)) || GEEN}</td>
        <td className={`${TD} pl-6`}>{fmtDuur(l.duurMaanden) || GEEN}</td>
        <td className={TD}>{l.zekerheid || GEEN}</td>
        <td className={TD}>{l.ltv || GEEN}</td>
        <td className={`${TD} tabular-nums`}>
          {l.passeerDatum ? fmtDatum(l.passeerDatum) : l.passeerTekst ? <span className="text-gray-500">{l.passeerTekst}</span> : GEEN}
        </td>
        <td className={`${TD} pr-6 text-right text-[13px]`}>
          {l.passeerDatum && l.passeerTekst && passeerIsSchatting(l.passeerTekst) ? (
            <span className="text-gray-400">geschat</span>
          ) : dagen !== null ? (
            <span className={dagen < 0 ? "text-amber-600 font-medium" : dagen <= 7 ? "text-[#F75D20] font-medium" : "text-gray-400"}>{fmtDagenTot(dagen)}</span>
          ) : null}
        </td>
      </tr>
    )
  }

  return (
    <div ref={outer} data-volledig-scherm className="fixed inset-0 z-[10000] bg-[#f8f8fa] overflow-x-hidden overflow-y-auto">
      <div style={{ height: maat.hoogte * maat.schaal }}>
        <div ref={inner} style={{ width: maat.breedte, transform: `scale(${maat.schaal})`, transformOrigin: "top left" }}>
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
            <div className="grid grid-cols-6 divide-x divide-gray-200 border border-gray-200 rounded-xl bg-white">
              <Totaal label="Aanvragen ingediend" value={fmtBedragKort(perFase.ontvangen.hoofdsom)} sub={leningenTekst(perFase.ontvangen.aantal)} fase="ontvangen" />
              <Totaal label="Uitstaande quotes" value={fmtBedragKort(perFase.quote.hoofdsom)} sub={leningenTekst(perFase.quote.aantal)} fase="quote" />
              <Totaal label="Termsheet uitgebracht" value={fmtBedragKort(perFase.termsheet.hoofdsom)} sub={leningenTekst(perFase.termsheet.aantal)} fase="termsheet" />
              <Totaal label="Totale hoofdsom" value={fmtBedragKort(totals.hoofdsom)} sub={leningenTekst(totals.aantal)} />
              <Totaal label="Gefund" value={fmtBedragKort(totals.gefund)} sub={leningenTekst(leningen.filter((l) => l.gefund).length)} />
              <Totaal label="Nog te funden" value={fmtBedragKort(totals.nogTeFunden)} sub={leningenTekst(leningen.filter((l) => !l.gefund).length)} />
            </div>

            {LENING_FASEN.filter((fase) => fase.id !== "ontvangen").map((fase) => {
              const rows = leningen.filter((l) => leningFase(l) === fase.id)
              const som = rows.reduce((sum, l) => sum + l.hoofdsom, 0)
              return (
                <section key={fase.id} data-fase={fase.id} aria-labelledby={`scherm-fase-${fase.id}`} className="relative mt-4 border border-gray-200 rounded-xl bg-white overflow-hidden">
                  {/* The band behind the column names. One block, so it shows no seams when the view is scaled. */}
                  {rows.length > 0 && <div className="absolute inset-x-0 top-12 h-12 bg-[#f8f8fa] border-y border-gray-200" aria-hidden="true" />}
                  <div className="flex items-center gap-3 px-6 h-12">
                    <span className={`w-2.5 h-2.5 rounded-full ${FASE_DOT[fase.id]}`} aria-hidden="true" />
                    <h2 id={`scherm-fase-${fase.id}`} className="font-serif text-[20px] leading-none font-normal text-[#1E3A5F]">{fase.label}</h2>
                    <span className="px-2.5 py-0.5 rounded-full bg-gray-100 text-gray-600 text-[13px] font-medium font-sans tabular-nums">{rows.length}</span>
                    {rows.length > 0 && <span className="ml-auto font-serif text-[20px] leading-none text-[#1E3A5F] tabular-nums">{fmtBedrag(som) || "€ 0"}</span>}
                  </div>
                  {rows.length === 0 ? (
                    <p className="px-6 pb-5 text-[14px] font-sans text-gray-400">{fase.leeg}</p>
                  ) : (
                    <table className="relative w-full table-fixed border-collapse">
                      <Kolommen />
                      <thead>
                        <tr className="h-12">
                          <th className={`${TH} pl-6 text-left`}>Project</th>
                          <th className={`${TH} text-right`}>Hoofdsom</th>
                          {STAPPEN.map((s) => <th key={s.key} className={`${TH} !px-0 text-center`}>{s.label}</th>)}
                          <th className={`${TH} text-right`}>Rente<br />leningnemer</th>
                          <th className={`${TH} text-right`}>Bruto<br />rente</th>
                          <th className={`${TH} text-right`}>Netto<br />rente</th>
                          <th className={`${TH} pl-6 text-left`}>Duur</th>
                          <th className={`${TH} text-left`}>Zekerheid</th>
                          <th className={`${TH} text-left`}>LTV</th>
                          <th className={`${TH} text-left`} colSpan={2}>Passeerdatum</th>
                        </tr>
                      </thead>
                      <tbody>{rows.map(row)}</tbody>
                    </table>
                  )}
                </section>
              )
            })}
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
