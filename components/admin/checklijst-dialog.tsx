"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { auth } from "@/lib/firebase"
import type { CheckStand, LogRegel, Onderdeel, Totalen, Uitkomst } from "@/lib/checks/types"

// Beheer > Aanvragen: the checklist on the borrower of one aanvraag. Route:
// /api/admin/aanvragen/[id]/checklijst. How it works: lib/checks/index.ts.
//
// Opening the window brings the list up to date with what the portal holds
// (free, nothing is asked outside the portal). The registers are asked only
// with the button, after the window said about whom and what it costs.
// Nothing here changes the aanvraag: not its status, not its fields.

interface Antwoord {
  onderdelen: Onderdeel[]
  checks: CheckStand[]
  totalen: Totalen
  zakelijk: boolean
  registers: { op: number; door: string; namen: string[] } | null
  teRaadplegen: { naam: string; bedrijf: boolean; geboortedatum: boolean }[]
}

const UITKOMST: Record<Uitkomst, { naam: string; chip: string; rand: string }> = {
  stop: { naam: "Stop", chip: "bg-red-100 text-red-800", rand: "border-l-red-500" },
  let_op: { naam: "Let op", chip: "bg-amber-100 text-amber-800", rand: "border-l-amber-400" },
  goed: { naam: "Goed", chip: "bg-emerald-100 text-emerald-800", rand: "border-l-emerald-400" },
  onbekend: { naam: "Nog niet bekend", chip: "bg-gray-100 text-gray-600", rand: "border-l-gray-200" },
  nvt: { naam: "N.v.t.", chip: "bg-gray-50 text-gray-400", rand: "border-l-gray-100" },
}
const VOLGORDE: Uitkomst[] = ["stop", "let_op", "goed", "onbekend", "nvt"]
// What a colleague can choose by hand.
const KEUZES: Uitkomst[] = ["goed", "let_op", "stop", "nvt", "onbekend"]

type Filter = "alles" | "aandacht" | Uitkomst

const datum = (ms: number) => new Date(ms).toLocaleDateString("nl-NL", { day: "numeric", month: "long", year: "numeric" })
const datumTijd = (ms: number) => new Date(ms).toLocaleString("nl-NL", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })
const kort = (email: string) => (email === "systeem" ? "het portaal" : email.split("@")[0])
const opsomming = (delen: string[]) => (delen.length <= 1 ? delen.join("") : `${delen.slice(0, -1).join(", ")} en ${delen[delen.length - 1]}`)

export function ChecklijstDialog({ aanvraagId, naam, onClose }: { aanvraagId: string; naam: string; onClose: () => void }) {
  const [data, setData] = useState<Antwoord | null>(null)
  const [fout, setFout] = useState("")
  const [bezig, setBezig] = useState<"" | "bijwerken" | "registers" | "opslaan">("bijwerken")
  const [filter, setFilter] = useState<Filter>("alles")
  // The check whose form is open, and which form.
  const [open, setOpen] = useState<{ nr: number; soort: "beoordelen" | "aftekenen" } | null>(null)
  const [keuze, setKeuze] = useState<Uitkomst>("goed")
  const [tekst, setTekst] = useState("")
  const [vraagRegisters, setVraagRegisters] = useState(false)
  const [historie, setHistorie] = useState<{ nr: number; regels: LogRegel[] } | null>(null)
  const weg = useRef(false)

  const vraag = useCallback(async (method: "GET" | "POST", body?: Record<string, unknown>, query = ""): Promise<Record<string, unknown> | null> => {
    try {
      const token = await auth.currentUser?.getIdToken()
      const res = await fetch(`/api/admin/aanvragen/${aanvraagId}/checklijst${query}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      })
      let uit: Record<string, unknown> = {}
      try { uit = await res.json() } catch { /* handled below */ }
      if (weg.current) return null
      if (res.ok) { setFout(""); return uit }
      setFout(typeof uit.error === "string" ? uit.error : "De checklijst ophalen is niet gelukt.")
    } catch {
      if (!weg.current) setFout("De checklijst ophalen is niet gelukt.")
    }
    return null
  }, [aanvraagId])

  // Bring the list up to date; when that fails, show it as it last stood.
  const bijwerken = useCallback(async () => {
    setBezig("bijwerken")
    const uit = await vraag("POST", { actie: "bijwerken" })
    if (uit && Array.isArray(uit.checks)) setData(uit as unknown as Antwoord)
    else {
      const oud = await vraag("GET")
      if (oud && Array.isArray(oud.checks)) {
        setData(oud as unknown as Antwoord)
        setFout("De lijst bijwerken is niet gelukt. Dit is de lijst zoals hij het laatst stond.")
      }
    }
    if (!weg.current) setBezig("")
  }, [vraag])

  useEffect(() => {
    weg.current = false
    bijwerken()
    return () => { weg.current = true }
  }, [bijwerken])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose() }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])

  async function registers() {
    setVraagRegisters(false)
    setBezig("registers")
    const uit = await vraag("POST", { actie: "registers" })
    if (uit && Array.isArray(uit.checks)) setData(uit as unknown as Antwoord)
    if (!weg.current) setBezig("")
  }

  async function opslaan() {
    if (!open) return
    setBezig("opslaan")
    const uit = await vraag("POST", open.soort === "aftekenen"
      ? { actie: "aftekenen", check: open.nr, tekst }
      : { actie: "beoordelen", check: open.nr, uitkomst: keuze, tekst })
    if (uit && Array.isArray(uit.checks)) {
      setData(uit as unknown as Antwoord)
      setOpen(null)
      setTekst("")
      setHistorie(null)
    }
    if (!weg.current) setBezig("")
  }

  async function toonHistorie(nr: number) {
    if (historie?.nr === nr) { setHistorie(null); return }
    const uit = await vraag("GET", undefined, `?historie=${nr}`)
    if (uit && Array.isArray(uit.regels)) setHistorie({ nr, regels: uit.regels as LogRegel[] })
  }

  const t = data?.totalen
  const zichtbaar = (c: CheckStand) => filter === "alles" || (filter === "aandacht" ? c.open : c.uitkomst === filter)
  const filters: [Filter, string, number][] = t ? [
    ["alles", "Alles", data!.checks.length],
    ["aandacht", "Vraagt om een collega", t.open],
    ["stop", "Stop", t.stop],
    ["let_op", "Let op", t.let_op],
    ["goed", "Goed", t.goed],
    ["onbekend", "Nog niet bekend", t.onbekend],
    ["nvt", "N.v.t.", t.nvt],
  ] : []
  const zonderDatum = data ? data.teRaadplegen.filter((s) => !s.bedrijf && !s.geboortedatum).map((s) => s.naam) : []

  return (
    <div className="fixed inset-0 bg-black/30 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="checklijst-title" data-checklijst className="bg-[#F7F7F9] rounded-xl border border-gray-200 shadow-xl w-full max-w-4xl max-h-[calc(100vh-2rem)] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="px-6 pt-6 pb-4 border-b border-gray-200 bg-white shrink-0">
          <h3 id="checklijst-title" className="font-serif text-xl text-[#1E3A5F]">Checklijst leningnemer</h3>
          <p className="text-sm font-sans text-gray-500 mt-1">{naam}</p>
          {t && (
            <div className="flex flex-wrap gap-2 mt-3" data-checklijst-filters>
              {filters.map(([id, label, aantal]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={filter === id}
                  onClick={() => setFilter(id)}
                  className={`px-3 py-1 rounded-full text-xs font-medium font-sans transition-colors ${filter === id ? "bg-[#1E3A5F] text-white" : "bg-white border border-gray-200 text-gray-600 hover:border-[#1E3A5F]"}`}
                >
                  {label} <span className={filter === id ? "text-white/70" : "text-gray-400"}>{aantal}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="p-6 space-y-4 overflow-y-auto min-h-0">
          {!data && !fout && <p className="text-sm font-sans text-gray-500">De checklijst wordt bijgewerkt.</p>}
          {fout && <p role="alert" className="text-sm font-sans text-red-600">{fout}</p>}

          {data && (
            <>
              <section data-checklijst-registers className="border border-gray-200 rounded-xl bg-white px-5 py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h4 className="text-[15px] font-semibold font-sans text-[#1E3A5F]">Registers</h4>
                    <p className="text-[13px] font-sans text-gray-600 mt-0.5">
                      {data.registers
                        ? `Geraadpleegd op ${datumTijd(data.registers.op)} door ${kort(data.registers.door)}, voor ${opsomming(data.registers.namen)}.`
                        : "Sanctielijsten, het curateleregister en het insolventieregister zijn voor deze aanvraag nog niet geraadpleegd."}
                    </p>
                  </div>
                  {!vraagRegisters && (
                    <button type="button" data-registers-knop onClick={() => setVraagRegisters(true)} disabled={bezig !== "" || data.teRaadplegen.length === 0} className="px-4 py-2 text-sm font-medium font-sans rounded-lg border border-[#1E3A5F] text-[#1E3A5F] hover:bg-[#1E3A5F] hover:text-white transition-colors disabled:opacity-50">
                      {bezig === "registers" ? "De registers worden geraadpleegd" : data.registers ? "Opnieuw raadplegen" : "Registers raadplegen"}
                    </button>
                  )}
                </div>
                {vraagRegisters && (
                  <div data-registers-vraag className="mt-3 rounded-lg bg-[#1E3A5F]/[0.04] border border-[#1E3A5F]/15 px-4 py-3">
                    <p className="text-[13px] font-sans text-gray-700">
                      De registers worden geraadpleegd voor {opsomming(data.teRaadplegen.map((s) => s.naam))}. De screening op sanctielijsten kost ongeveer 10 cent per naam ({data.teRaadplegen.length} {data.teRaadplegen.length === 1 ? "naam" : "namen"}). Het curateleregister en het insolventieregister zijn gratis.
                    </p>
                    {zonderDatum.length > 0 && (
                      <p className="text-[13px] font-sans text-amber-700 mt-1.5">
                        Van {opsomming(zonderDatum)} staat geen geboortedatum in de aanvraag. Curatele en insolventie kunnen dan niet worden gezocht.
                      </p>
                    )}
                    <div className="flex gap-2 mt-3">
                      <button type="button" data-registers-ja onClick={registers} className="px-4 py-2 text-sm font-medium font-sans rounded-lg bg-[#1E3A5F] text-white hover:bg-[#2a4d7a] transition-colors">Raadplegen</button>
                      <button type="button" onClick={() => setVraagRegisters(false)} className="px-4 py-2 text-sm font-medium font-sans rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 transition-colors">Annuleren</button>
                    </div>
                  </div>
                )}
              </section>

              {data.onderdelen.map((o) => {
                const alle = data.checks.filter((c) => c.onderdeel === o.letter)
                const rijen = alle.filter(zichtbaar)
                if (rijen.length === 0) return null
                const tel = (u: Uitkomst) => alle.filter((c) => c.uitkomst === u).length
                return (
                  <section key={o.letter} data-onderdeel={o.letter} className="border border-gray-200 rounded-xl bg-white overflow-hidden">
                    <div className="px-5 py-3 border-b border-gray-100 flex flex-wrap items-baseline justify-between gap-2">
                      <h4 className="text-[15px] font-semibold font-sans text-[#1E3A5F]">{o.letter}. {o.naam}</h4>
                      <p className="text-xs font-sans text-gray-400">
                        {VOLGORDE.filter((u) => tel(u) > 0).map((u) => `${tel(u)} ${UITKOMST[u].naam.toLowerCase()}`).join(", ")}
                      </p>
                    </div>
                    <ul>
                      {rijen.map((c) => {
                        const u = UITKOMST[c.uitkomst]
                        const systeemWaarschuwt = c.van === "systeem" && (c.uitkomst === "let_op" || c.uitkomst === "stop")
                        const formulier = open?.nr === c.nr ? open.soort : null
                        return (
                          <li key={c.nr} data-check={c.nr} data-uitkomst={c.uitkomst} className={`px-5 py-3 border-t border-gray-100 first:border-t-0 border-l-4 ${u.rand}`}>
                            <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                              <p className="text-[13px] font-sans font-medium text-gray-900 min-w-0 flex-1">
                                <span className="text-gray-400 font-normal mr-1.5">{c.nr}</span>{c.naam}
                              </p>
                              <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium font-sans whitespace-nowrap ${u.chip}`}>
                                {u.naam}{c.afgetekend ? ", afgetekend" : ""}
                              </span>
                            </div>
                            <p className="text-[13px] font-sans text-gray-700 mt-1 break-words">{c.tekst}</p>
                            {c.afgetekend && (
                              <p data-afgetekend className="text-[13px] font-sans text-gray-700 mt-1 break-words">
                                <span className="font-medium">Afgetekend door {kort(c.afgetekend.door)} op {datum(c.afgetekend.op)}:</span> {c.afgetekend.tekst}
                              </p>
                            )}
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1.5 text-xs font-sans text-gray-400">
                              <span>Bron: {c.bron}</span>
                              {c.op !== null && <span>{c.van === "hand" ? `Ingevuld door ${kort(c.door)}` : "Door het portaal"} op {datum(c.op)}</span>}
                              {c.regels > 1 && (
                                <button type="button" onClick={() => toonHistorie(c.nr)} className="underline underline-offset-2 hover:text-gray-600">
                                  {historie?.nr === c.nr ? "Geschiedenis verbergen" : `Geschiedenis (${c.regels})`}
                                </button>
                              )}
                              <span className="ml-auto flex gap-3">
                                {c.open && (
                                  <button type="button" data-aftekenen onClick={() => { setOpen({ nr: c.nr, soort: "aftekenen" }); setTekst("") }} className="text-[#1E3A5F] font-medium hover:underline">Aftekenen</button>
                                )}
                                {!systeemWaarschuwt && (
                                  <button type="button" data-beoordelen onClick={() => { setOpen({ nr: c.nr, soort: "beoordelen" }); setKeuze(c.van === "hand" ? c.uitkomst : "goed"); setTekst(c.van === "hand" ? c.tekst : "") }} className="text-[#1E3A5F] font-medium hover:underline">
                                    {c.van === "hand" ? "Wijzigen" : c.van === "systeem" && c.uitkomst !== "onbekend" ? "Zelf beoordelen" : "Uitkomst invullen"}
                                  </button>
                                )}
                              </span>
                            </div>

                            {historie?.nr === c.nr && (
                              <ol data-historie className="mt-2 rounded-lg bg-gray-50 px-4 py-2.5 space-y-1.5 text-xs font-sans text-gray-600">
                                {historie.regels.map((r, i) => r.soort === "registers" ? null : (
                                  <li key={i} className="break-words">
                                    <span className="text-gray-400">{datumTijd(r.op)}, {kort(r.door)}:</span>{" "}
                                    {r.soort === "aftekening" ? <>afgetekend. {r.tekst}</> : <><span className="font-medium">{UITKOMST[r.uitkomst].naam}.</span> {r.tekst}</>}
                                  </li>
                                ))}
                              </ol>
                            )}

                            {formulier && (
                              <div data-formulier={formulier} className="mt-3 rounded-lg bg-[#1E3A5F]/[0.04] border border-[#1E3A5F]/15 px-4 py-3">
                                {formulier === "beoordelen" ? (
                                  <fieldset className="flex flex-wrap gap-x-4 gap-y-1.5 mb-2.5">
                                    <legend className="text-[13px] font-sans font-medium text-gray-800 mb-1.5">Uitkomst</legend>
                                    {KEUZES.map((k) => (
                                      <label key={k} className="inline-flex items-center gap-1.5 text-[13px] font-sans text-gray-700 cursor-pointer">
                                        <input type="radio" name={`uitkomst-${c.nr}`} checked={keuze === k} onChange={() => setKeuze(k)} className="accent-[#1E3A5F]" />
                                        {UITKOMST[k].naam}
                                      </label>
                                    ))}
                                  </fieldset>
                                ) : (
                                  <p className="text-[13px] font-sans text-gray-700 mb-2">Je hebt hiernaar gekeken en gaat ermee akkoord. De waarschuwing blijft zichtbaar, met je naam en je toelichting erbij.</p>
                                )}
                                <label className="block text-[13px] font-sans font-medium text-gray-800 mb-1" htmlFor={`tekst-${c.nr}`}>
                                  {formulier === "aftekenen" ? "Waarom is dit akkoord?" : "Toelichting"}
                                </label>
                                <textarea
                                  id={`tekst-${c.nr}`}
                                  value={tekst}
                                  onChange={(e) => setTekst(e.target.value)}
                                  rows={2}
                                  maxLength={1000}
                                  placeholder={formulier === "aftekenen" ? "Bijvoorbeeld: naamgenoot, andere geboortedatum" : "Bijvoorbeeld: gezien op het stuk, geldig tot 2030"}
                                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm font-sans focus:outline-none focus:border-[#1E3A5F] resize-none bg-white"
                                />
                                <div className="flex gap-2 mt-2.5">
                                  <button type="button" data-opslaan onClick={opslaan} disabled={bezig !== ""} className="px-4 py-2 text-sm font-medium font-sans rounded-lg bg-[#1E3A5F] text-white hover:bg-[#2a4d7a] transition-colors disabled:opacity-50">
                                    {bezig === "opslaan" ? "Bezig" : formulier === "aftekenen" ? "Aftekenen" : "Opslaan"}
                                  </button>
                                  <button type="button" onClick={() => setOpen(null)} className="px-4 py-2 text-sm font-medium font-sans rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 transition-colors">Annuleren</button>
                                </div>
                              </div>
                            )}
                          </li>
                        )
                      })}
                    </ul>
                  </section>
                )
              })}

              {data.checks.filter(zichtbaar).length === 0 && (
                <p className="text-sm font-sans text-gray-500">Geen punten voor deze keuze.</p>
              )}

              <p className="text-xs font-sans text-gray-400">
                Een collega beslist. De lijst keurt niets goed of af en verandert niets aan de aanvraag. Het portaal vult in wat het zelf kan nagaan, met de bron en de datum erbij. Een waarschuwing van het portaal kun je aftekenen met een toelichting; weghalen kan niet. Elke uitkomst en elke aftekening wordt bewaard.
              </p>
            </>
          )}
        </div>

        <div className="px-6 py-4 border-t border-gray-200 bg-white shrink-0 flex justify-end gap-2">
          {data && (
            <button type="button" data-checklijst-bijwerken onClick={bijwerken} disabled={bezig !== ""} title="Loopt de regels opnieuw na met de gegevens die het portaal nu heeft. Dit is gratis." className="mr-auto px-4 py-2 text-sm font-medium font-sans rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 transition-colors disabled:opacity-50">
              {bezig === "bijwerken" ? "Bezig met bijwerken" : "Opnieuw bijwerken"}
            </button>
          )}
          <button type="button" onClick={onClose} className="px-4 py-2 text-sm font-medium font-sans rounded-lg bg-[#1E3A5F] text-white hover:bg-[#2a4d7a] transition-colors">Sluiten</button>
        </div>
      </div>
    </div>
  )
}
