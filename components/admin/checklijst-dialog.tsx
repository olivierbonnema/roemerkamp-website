"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { auth } from "@/lib/firebase"
import { AI_LEZEN_UIT_TEKST, aiLezenAan } from "@/lib/ai-lezen"
import type { Bronnen, CheckStand, KaartStand, LogRegel, Onderdeel, TeRaadplegen, Totalen, Uitkomst } from "@/lib/checks/types"

// Beheer > Aanvragen: the checklist on the borrower of one aanvraag. Route:
// /api/admin/aanvragen/[id]/checklijst. How it works: lib/checks/index.ts.
//
// This window is the one starting point for checking an aanvraag (Olivier,
// 2026-12-09: "Nu zijn er veel verschillende dingen die los van elkaar te
// lijken opereren"). On top stand the sources, each with one button and the
// date it was last fetched: the registers, the documents, the Kadaster. What
// a source brings fills every point of the list that rests on it. The window
// "Checks uitvoeren" and the buttons "Achtergrondcheck bekijken" and
// "Gegevens bekijken" that stood on the card are in here now.
//
// Opening the window brings the list up to date with what the portal holds
// (free, nothing is asked outside the portal). The registers are asked only
// with the button, after the window said about whom and what it costs; a
// colleague can correct that list first. Reading the documents is started
// here and followed until it is done. The Kadaster keeps its own window, in
// which every order takes its own click; nothing is ordered from here.
// Nothing here changes the status or a field of the aanvraag; the list only
// keeps how many warnings are open, for the card.

interface Antwoord {
  onderdelen: Onderdeel[]
  checks: CheckStand[]
  totalen: Totalen
  zakelijk: boolean
  registers: { op: number; door: string; namen: string[] } | null
  teRaadplegen: TeRaadplegen[]
  uitAanvraag: TeRaadplegen[]
  bronnen: Bronnen
  kaart: KaartStand
}

// The same limit as the server keeps (lib/checks/server.ts MAX_SUBJECTEN).
const MAX_SUBJECTEN = 10
// How often the window looks whether a run of reading documents is done, and for how long.
const KIJK_MS = 4000
const KIJK_MAX = 100

const LEEG: Record<TeRaadplegen["type"], TeRaadplegen> = {
  natural_person: { type: "natural_person", naam: "", voornaam: "", achternaam: "", geboortedatum: "", kvkNummer: "" },
  legal_entity: { type: "legal_entity", naam: "", voornaam: "", achternaam: "", geboortedatum: "", kvkNummer: "" },
}

const KNOP = "px-4 py-2 text-sm font-medium font-sans rounded-lg border border-[#1E3A5F] text-[#1E3A5F] hover:bg-[#1E3A5F] hover:text-white transition-colors disabled:opacity-50"
const VELD = "border border-gray-200 rounded-lg px-3 py-2 text-sm font-sans bg-white focus:outline-none focus:border-[#1E3A5F] min-w-0"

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

export interface ChecklijstProps {
  aanvraagId: string
  naam: string
  onClose: () => void
  /** Another window of this aanvraag lies on top (Gegevens, Kadaster). When it closes the list is brought up to date. */
  bedekt?: boolean
  /** The state of the list changed: for the card. */
  onStand?: (kaart: KaartStand) => void
  /** Reading the documents was started from here: the card shows the run. */
  onStukkenGestart?: () => void
  /** Open the window with what was read from the documents. */
  onGegevens?: () => void
  /** Open the window of the Kadaster. */
  onKadaster?: () => void
  /** Open the earlier achtergrondcheck that is kept on the aanvraag. */
  onAchtergrondcheck?: () => void
}

export function ChecklijstDialog(props: ChecklijstProps) {
  const { aanvraagId, naam, onClose, bedekt } = props
  // What the card wants to hear, by reference: the effects below must not
  // start again because the card was drawn again.
  const terug = useRef(props)
  terug.current = props
  const [data, setData] = useState<Antwoord | null>(null)
  const [fout, setFout] = useState("")
  const [bezig, setBezig] = useState<"" | "bijwerken" | "registers" | "opslaan" | "pdf">("bijwerken")
  // The persons and companies to ask the registers about, while the question is open.
  const [lijst, setLijst] = useState<TeRaadplegen[] | null>(null)
  // A run of reading documents is on its way: started here, or found running.
  const [leest, setLeest] = useState(false)
  const [filter, setFilter] = useState<Filter>("alles")
  // The check whose form is open, and which form.
  const [open, setOpen] = useState<{ nr: number; soort: "beoordelen" | "aftekenen" } | null>(null)
  const [keuze, setKeuze] = useState<Uitkomst>("goed")
  const [tekst, setTekst] = useState("")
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

  // The list after a change: on the screen, and its state to the card.
  const zet = useCallback((uit: Record<string, unknown> | null): Antwoord | null => {
    if (!uit || !Array.isArray(uit.checks)) return null
    const nieuw = uit as unknown as Antwoord
    setData(nieuw)
    if (nieuw.kaart) terug.current.onStand?.(nieuw.kaart)
    return nieuw
  }, [])

  // Bring the list up to date; when that fails, show it as it last stood.
  // `volg`: when the documents are being read, follow that run until it is done.
  const bijwerken = useCallback(async (volg = true) => {
    setBezig("bijwerken")
    let nu = zet(await vraag("POST", { actie: "bijwerken" }))
    if (!nu) {
      const oud = await vraag("GET")
      if (oud && Array.isArray(oud.checks)) {
        nu = oud as unknown as Antwoord
        setData(nu)
        setFout("De lijst bijwerken is niet gelukt. Dit is de lijst zoals hij het laatst stond.")
      }
    }
    if (weg.current) return
    if (volg && nu?.bronnen?.stukken.status === "analyzing") setLeest(true)
    setBezig("")
  }, [vraag, zet])

  useEffect(() => {
    weg.current = false
    bijwerken()
    return () => { weg.current = true }
  }, [bijwerken])

  // A window that lay on top closed: what it fetched may have changed the list.
  const wasBedekt = useRef(false)
  useEffect(() => {
    if (wasBedekt.current && !bedekt) bijwerken()
    wasBedekt.current = !!bedekt
  }, [bedekt, bijwerken])

  // While the documents are being read: look every few seconds, and bring the
  // list up to date when the run is done. The look is the light route of the
  // window with the documents, not the whole list.
  useEffect(() => {
    if (!leest) return
    let keer = 0
    const timer = setInterval(async () => {
      keer++
      let status: unknown = "analyzing"
      try {
        const token = await auth.currentUser?.getIdToken()
        const res = await fetch(`/api/admin/aanvragen/${aanvraagId}/stukken`, { headers: { Authorization: `Bearer ${token}` } })
        if (res.ok) status = (await res.json()).status
      } catch { /* look again the next time */ }
      if (weg.current) { clearInterval(timer); return }
      if (status !== "analyzing" || keer >= KIJK_MAX) {
        clearInterval(timer)
        setLeest(false)
        bijwerken(false)
      }
    }, KIJK_MS)
    return () => clearInterval(timer)
  }, [leest, aanvraagId, bijwerken])

  useEffect(() => {
    // With another window on top, Escape closes that one, not the list under it.
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !terug.current.bedekt) terug.current.onClose() }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  // The rows of the question that have a name: those are asked.
  const teVragen = (lijst || []).filter((s) => s.naam.trim())

  const wijzig = (i: number, deel: Partial<TeRaadplegen>) => setLijst((prev) => prev && prev.map((s, j) => {
    if (j !== i) return s
    const n = { ...s, ...deel }
    // The full name of a person follows the two boxes.
    if (n.type === "natural_person" && ("voornaam" in deel || "achternaam" in deel)) n.naam = [n.voornaam.trim(), n.achternaam.trim()].filter(Boolean).join(" ")
    return n
  }))

  async function registers() {
    const subjecten = teVragen
    if (subjecten.length === 0 || subjecten.length > MAX_SUBJECTEN) return
    setLijst(null)
    setBezig("registers")
    zet(await vraag("POST", { actie: "registers", subjecten }))
    if (!weg.current) setBezig("")
  }

  // Read what is new or changed in the dossier folder. The answer comes at
  // once; the reading goes on and the window follows it.
  async function leesStukken() {
    setFout("")
    setLeest(true)
    try {
      const token = await auth.currentUser?.getIdToken()
      const res = await fetch("/api/admin/trigger-analysis", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ aanvraagId }),
      })
      let body: Record<string, unknown> = {}
      try { body = await res.json() } catch { /* handled below */ }
      if (weg.current) return
      // 409: a run is already on its way; follow that one.
      if (res.ok || body.code === "bezig") { terug.current.onStukkenGestart?.(); return }
      setLeest(false)
      setFout(typeof body.error === "string" ? `De stukken lezen is niet gelukt. ${body.error}` : "De stukken lezen starten is niet gelukt.")
    } catch {
      if (weg.current) return
      setLeest(false)
      setFout("De stukken lezen starten is niet gelukt.")
    }
  }

  // The list as it stands now as a pdf, made in the browser like the Gegevensoverzicht.
  async function rapport() {
    if (!data) return
    setBezig("pdf")
    try {
      const [{ pdf }, { ChecklijstPDF }] = await Promise.all([import("@react-pdf/renderer"), import("@/lib/generators/checklijst-pdf")])
      const blob = await pdf(<ChecklijstPDF naam={naam} rapport={data} op={Date.now()} />).toBlob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      // No dot at the end of the name: "B.V." would give "B.V..pdf".
      a.download = `Checklijst ${naam.replace(/[^\p{L}\p{N} .-]/gu, "").replace(/[. ]+$/, "").trim() || "aanvraag"}.pdf`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    } catch {
      if (!weg.current) setFout("De pdf maken is niet gelukt.")
    } finally {
      if (!weg.current) setBezig("")
    }
  }

  async function opslaan() {
    if (!open) return
    setBezig("opslaan")
    const uit = await vraag("POST", open.soort === "aftekenen"
      ? { actie: "aftekenen", check: open.nr, tekst }
      : { actie: "beoordelen", check: open.nr, uitkomst: keuze, tekst })
    if (zet(uit)) {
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
  const zonderDatum = teVragen.filter((s) => s.type === "natural_person" && !s.geboortedatum.trim()).map((s) => s.naam)
  const alleenBedrijf = teVragen.length > 0 && !teVragen.some((s) => s.type === "natural_person")
  const b = data?.bronnen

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
              <section data-checklijst-bronnen className="border border-gray-200 rounded-xl bg-white overflow-hidden">
                <div className="px-5 py-3 border-b border-gray-100">
                  <h4 className="text-[15px] font-semibold font-sans text-[#1E3A5F]">Bronnen</h4>
                  <p className="text-[13px] font-sans text-gray-500 mt-0.5">Wat je hier ophaalt, vult elk punt van de lijst dat erop rust.</p>
                </div>

                <div data-bron="registers" className="px-5 py-4 border-b border-gray-100">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold font-sans text-gray-900">Registers</p>
                      <p className="text-[13px] font-sans text-gray-600 mt-0.5">
                        {data.registers
                          ? `Sanctielijsten, curatele en insolventie. Geraadpleegd op ${datumTijd(data.registers.op)} door ${kort(data.registers.door)}, voor ${opsomming(data.registers.namen)}.`
                          : "Sanctielijsten, het curateleregister en het insolventieregister zijn voor deze aanvraag nog niet geraadpleegd."}
                      </p>
                    </div>
                    {!lijst && (
                      <button type="button" data-registers-knop onClick={() => setLijst(data.teRaadplegen.length ? data.teRaadplegen.map((s) => ({ ...s })) : [{ ...LEEG.natural_person }])} disabled={bezig !== ""} className={KNOP}>
                        {bezig === "registers" ? "De registers worden geraadpleegd" : data.registers ? "Opnieuw raadplegen" : "Registers raadplegen"}
                      </button>
                    )}
                  </div>
                  {lijst && (
                    <div data-registers-vraag className="mt-3 rounded-lg bg-[#1E3A5F]/[0.04] border border-[#1E3A5F]/15 px-4 py-3">
                      <p className="text-[13px] font-sans font-medium text-gray-800">Over wie worden de registers geraadpleegd?</p>
                      <p className="text-[13px] font-sans text-gray-600 mt-0.5">Vul aan of verbeter waar nodig, bijvoorbeeld de voornaam voluit. Elke persoon en elk bedrijf wordt apart gezocht.</p>
                      <ul className="mt-2.5 space-y-2">
                        {lijst.map((s, i) => (
                          <li key={i} data-subject={s.type} className="flex flex-wrap items-center gap-2">
                            <span className="w-16 shrink-0 text-xs font-sans text-gray-500">{s.type === "natural_person" ? "Persoon" : "Bedrijf"}</span>
                            {s.type === "natural_person" ? (
                              <>
                                <input aria-label="Voornaam" value={s.voornaam} onChange={(e) => wijzig(i, { voornaam: e.target.value })} placeholder="Voornaam (voluit)" maxLength={60} className={`${VELD} flex-1 basis-32`} />
                                <input aria-label="Achternaam" value={s.achternaam} onChange={(e) => wijzig(i, { achternaam: e.target.value })} placeholder="Achternaam" maxLength={60} className={`${VELD} flex-1 basis-32`} />
                                <input aria-label="Geboortedatum" value={s.geboortedatum} onChange={(e) => wijzig(i, { geboortedatum: e.target.value })} placeholder="Geboortedatum (DD-MM-JJJJ)" maxLength={20} className={`${VELD} w-52`} />
                              </>
                            ) : (
                              <>
                                <input aria-label="Naam van het bedrijf" value={s.naam} onChange={(e) => wijzig(i, { naam: e.target.value })} placeholder="Statutaire naam" maxLength={120} className={`${VELD} flex-[2] basis-48`} />
                                <input aria-label="KvK-nummer" value={s.kvkNummer} onChange={(e) => wijzig(i, { kvkNummer: e.target.value })} placeholder="KvK-nummer" inputMode="numeric" maxLength={8} className={`${VELD} w-52`} />
                              </>
                            )}
                            <button type="button" data-subject-weg onClick={() => setLijst((prev) => prev && prev.filter((_, j) => j !== i))} className="text-xs font-sans text-gray-400 hover:text-red-600 transition-colors">Verwijderen</button>
                          </li>
                        ))}
                      </ul>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2.5 text-xs font-sans">
                        <button type="button" data-subject-erbij="persoon" onClick={() => setLijst((prev) => prev && [...prev, { ...LEEG.natural_person }])} className="text-[#1E3A5F] font-medium hover:underline">Persoon toevoegen</button>
                        <button type="button" data-subject-erbij="bedrijf" onClick={() => setLijst((prev) => prev && [...prev, { ...LEEG.legal_entity }])} className="text-[#1E3A5F] font-medium hover:underline">Bedrijf toevoegen</button>
                        {data.uitAanvraag.length > 0 && (
                          <button type="button" data-subject-terug onClick={() => setLijst(data.uitAanvraag.map((s) => ({ ...s })))} className="text-gray-500 hover:underline">Terug naar de gegevens uit de aanvraag</button>
                        )}
                      </div>
                      <p data-registers-kosten className="text-[13px] font-sans text-gray-700 mt-3">
                        {teVragen.length === 0
                          ? "Vul van minstens één persoon of bedrijf de naam in."
                          : `De screening op sanctielijsten kost ongeveer 10 cent per naam (${teVragen.length} ${teVragen.length === 1 ? "naam" : "namen"}). Het curateleregister en het insolventieregister zijn gratis. De registers worden één keer geraadpleegd; de lijst en het rapport rusten op dat ene antwoord.`}
                      </p>
                      {teVragen.length > MAX_SUBJECTEN && (
                        <p className="text-[13px] font-sans text-red-600 mt-1.5">Niet meer dan {MAX_SUBJECTEN} personen en bedrijven per keer.</p>
                      )}
                      {zonderDatum.length > 0 && (
                        <p data-registers-zonder-datum className="text-[13px] font-sans text-amber-700 mt-1.5">
                          Van {opsomming(zonderDatum)} is geen geboortedatum ingevuld. Curatele en insolventie kunnen dan niet worden gezocht.
                        </p>
                      )}
                      {alleenBedrijf && (
                        <p className="text-[13px] font-sans text-amber-700 mt-1.5">Er staat alleen een bedrijf in de lijst. Voeg de bestuurder of DGA toe als persoon.</p>
                      )}
                      <div className="flex gap-2 mt-3">
                        <button type="button" data-registers-ja onClick={registers} disabled={teVragen.length === 0 || teVragen.length > MAX_SUBJECTEN} className="px-4 py-2 text-sm font-medium font-sans rounded-lg bg-[#1E3A5F] text-white hover:bg-[#2a4d7a] transition-colors disabled:opacity-50">Raadplegen</button>
                        <button type="button" onClick={() => setLijst(null)} className="px-4 py-2 text-sm font-medium font-sans rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 transition-colors">Annuleren</button>
                      </div>
                    </div>
                  )}
                </div>

                {b && (
                  <div data-bron="stukken" className="px-5 py-4 border-b border-gray-100">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold font-sans text-gray-900">Stukken</p>
                        <p className="text-[13px] font-sans text-gray-600 mt-0.5">
                          {!b.stukken.map
                            ? "Deze aanvraag heeft geen dossiermap. Er zijn geen stukken om te lezen."
                            : b.stukken.gelezenOp
                              ? `De stukken in de dossiermap. Gelezen op ${datumTijd(b.stukken.gelezenOp)}: ${b.stukken.aantal} ${b.stukken.aantal === 1 ? "stuk" : "stukken"} verwerkt${b.stukken.over ? `, nog ${b.stukken.over} te lezen` : ""}.`
                              : "De stukken in de dossiermap zijn voor deze aanvraag nog niet gelezen."}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {b.stukken.gelezenOp !== null && (
                          <button type="button" data-gegevens-knop onClick={() => terug.current.onGegevens?.()} className={KNOP}>Gegevens bekijken</button>
                        )}
                        {b.stukken.map && (
                          <button type="button" data-stukken-knop onClick={leesStukken} disabled={leest || bezig !== ""} title="Leest wat nieuw of veranderd is in de dossiermap. Wat al gelezen is, wordt niet opnieuw gelezen." className={KNOP}>
                            {leest ? "De stukken worden gelezen" : b.stukken.gelezenOp ? "Nieuwe stukken lezen" : "Stukken lezen"}
                          </button>
                        )}
                      </div>
                    </div>
                    {leest && (
                      <p role="status" data-stukken-leest className="text-[13px] font-sans text-amber-700 flex items-center gap-2 mt-2">
                        <span className="w-3 h-3 border-2 border-amber-600 border-t-transparent rounded-full animate-spin shrink-0" />
                        De stukken worden gelezen. Dat duurt hooguit een paar minuten; de lijst werkt zichzelf daarna bij.
                      </p>
                    )}
                    {!leest && b.stukken.fout && (
                      <p role="alert" data-stukken-fout className="text-[13px] font-sans text-red-600 mt-2">De laatste keer lezen is niet gelukt. {b.stukken.fout}</p>
                    )}
                    {b.stukken.map && !aiLezenAan() && (
                      <p data-ai-lezen-uit className="text-xs font-sans text-gray-500 mt-2">{AI_LEZEN_UIT_TEKST} Alleen de akte van levering en de hypotheekinformatie van het Kadaster worden gelezen.</p>
                    )}
                  </div>
                )}

                {b && (
                  <div data-bron="kadaster" className="px-5 py-4 border-b border-gray-100">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold font-sans text-gray-900">Kadaster</p>
                        <p className="text-[13px] font-sans text-gray-600 mt-0.5">
                          {b.kadaster.producten > 0
                            ? `${b.kadaster.producten} ${b.kadaster.producten === 1 ? "product" : "producten"} opgevraagd${b.kadaster.laatst ? `, het laatst op ${datumTijd(b.kadaster.laatst)}` : ""}. `
                            : "Nog geen betaald product opgevraagd. "}
                          Het adres, de kadastrale aanduiding en het pand zijn gratis. Eigendom, hypotheken en een akte bestel je in het venster van het Kadaster, elke bestelling met een eigen klik en de prijs erbij.
                        </p>
                      </div>
                      <button type="button" data-kadaster-knop onClick={() => terug.current.onKadaster?.()} className={KNOP}>Kadaster openen</button>
                    </div>
                    {b.stukken.map && b.kadaster.laatst !== null && (b.stukken.gelezenOp === null || b.kadaster.laatst > b.stukken.gelezenOp) && !leest && (
                      <p data-kadaster-nieuw className="text-[13px] font-sans text-amber-700 mt-2">Er is iets bij het Kadaster opgevraagd nadat de stukken voor het laatst zijn gelezen. Lees de stukken om het in de lijst te krijgen.</p>
                    )}
                  </div>
                )}

                <div data-bron="later" className="px-5 py-3 bg-gray-50/60">
                  <p className="text-xs font-sans text-gray-500">
                    Komt later als bron: het handelsregister van de KvK en zoeken op internet (de AI staat uit). De punten die daarop rusten staan op nog niet bekend en kun je zelf invullen.
                  </p>
                  {b?.achtergrondcheck && (
                    <p data-bron="achtergrondcheck" className="text-xs font-sans text-gray-500 mt-1.5">
                      Bij deze aanvraag is een eerdere achtergrondcheck bewaard{b.achtergrondcheck.op ? ` van ${datum(b.achtergrondcheck.op)}` : ""}{b.achtergrondcheck.zonderAi ? " (alleen de registers)" : ""}.{" "}
                      <button type="button" data-achtergrondcheck-knop onClick={() => terug.current.onAchtergrondcheck?.()} className="text-[#1E3A5F] font-medium underline underline-offset-2 hover:no-underline">Bekijken</button>
                    </p>
                  )}
                </div>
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
                Een collega beslist. De lijst keurt niets goed of af en verandert niets aan de status of de gegevens van de aanvraag. Het portaal vult in wat het zelf kan nagaan, met de bron en de datum erbij. Een waarschuwing van het portaal kun je aftekenen met een toelichting; weghalen kan niet. Elke uitkomst en elke aftekening wordt bewaard.
              </p>
            </>
          )}
        </div>

        <div className="px-6 py-4 border-t border-gray-200 bg-white shrink-0 flex justify-end gap-2">
          {data && (
            <button type="button" data-checklijst-bijwerken onClick={() => bijwerken()} disabled={bezig !== ""} title="Loopt de regels opnieuw na met de gegevens die het portaal nu heeft. Dit is gratis." className="mr-auto px-4 py-2 text-sm font-medium font-sans rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 transition-colors disabled:opacity-50">
              {bezig === "bijwerken" ? "Bezig met bijwerken" : "Opnieuw bijwerken"}
            </button>
          )}
          {data && (
            <button type="button" data-checklijst-pdf onClick={rapport} disabled={bezig !== ""} title="De lijst zoals hij nu staat, als pdf voor in het dossier" className={KNOP}>
              {bezig === "pdf" ? "De pdf wordt gemaakt" : "Rapport als pdf"}
            </button>
          )}
          <button type="button" onClick={onClose} className="px-4 py-2 text-sm font-medium font-sans rounded-lg bg-[#1E3A5F] text-white hover:bg-[#2a4d7a] transition-colors">Sluiten</button>
        </div>
      </div>
    </div>
  )
}
