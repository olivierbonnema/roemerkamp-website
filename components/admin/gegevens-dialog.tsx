"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { auth } from "@/lib/firebase"
import type { StukRecord } from "@/lib/dossier-uitlezen"
import { DISCLAIMER, overzicht, perOnderpand, type StukBlok } from "@/lib/stukken-weergave"

// Beheer > Aanvragen: what "Gegevens extraheren" read of the documents of an
// aanvraag, per document. Route: /api/admin/aanvragen/[id]/stukken. How the
// reading works: lib/dossier-uitlezen.ts. This window took the place of the
// Gegevensoverzicht pdf the old service put in the dossier; the same overview
// can be downloaded as a pdf from here.
//
// "Alles opnieuw lezen" (Olivier, 2026-12-08: an aanvraag whose documents had
// been read once could not be read again to see whether it works now): starts
// a run that reads every document again, also what was read before, and the
// window follows it until it is done. The cheaper run, which only reads what
// is new or changed, is started from the checklist of the aanvraag (Stukken,
// components/admin/checklijst-dialog.tsx). This window is opened from there
// too and lies on top of it.
//
// Several onderpanden (Olivier, 2026-12-08): the documents that are about an
// onderpand stand under that onderpand, the rest after them
// (lib/stukken-weergave.ts perOnderpand). With one onderpand nothing changes.

interface Antwoord {
  stukken: StukRecord[]
  // The addresses of the onderpanden of the aanvraag.
  onderpanden?: string[]
  gelezenOp: number | null
  over: number
  status: string | null
  fout: string | null
}

// How often the window looks whether a run it follows is done, and for how long.
const KIJK_MS = 4000
const KIJK_MAX = 100

const datumTijd = (ms: number) => new Date(ms).toLocaleString("nl-NL", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })

function Blok({ blok }: { blok: StukBlok }) {
  return (
    <section data-stuk={blok.id} className="border border-gray-200 rounded-xl bg-white px-5 py-4">
      <h4 className="text-[15px] font-semibold font-sans text-[#1E3A5F]">{blok.titel}</h4>
      <p className="text-xs font-sans text-gray-400 mb-2 break-words">{blok.bestand}{blok.zonderAi ? ", letterlijk uit het stuk gehaald zonder AI" : ""}</p>
      {blok.opmerkingen.map((o) => (
        <p key={o} data-opmerking className="text-xs font-sans text-amber-700 mb-1.5">{o}</p>
      ))}
      <dl>
        {blok.rijen.map((r) => (
          <div key={r.naam} className="flex gap-4 py-1.5 text-[13px] font-sans border-t border-gray-100 first:border-t-0">
            <dt className="w-52 shrink-0 text-gray-500">{r.naam}</dt>
            <dd className="text-gray-900 min-w-0 break-words whitespace-pre-line">
              {r.regels ? (
                <ul className="space-y-1">
                  {r.regels.map((regel, i) => <li key={i}>{regel}</li>)}
                </ul>
              ) : r.waarde}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

export function GegevensDialog({ aanvraagId, naam, onClose, onGestart }: { aanvraagId: string; naam: string; onClose: () => void; onGestart?: () => void }) {
  const [data, setData] = useState<Antwoord | null>(null)
  const [fout, setFout] = useState("")
  const [bezig, setBezig] = useState(false)
  // A run is on its way: started from this window, or found running when it opened.
  const [leest, setLeest] = useState(false)
  const weg = useRef(false)

  const haal = useCallback(async (): Promise<Antwoord | null> => {
    try {
      const token = await auth.currentUser?.getIdToken()
      const res = await fetch(`/api/admin/aanvragen/${aanvraagId}/stukken`, { headers: { Authorization: `Bearer ${token}` } })
      let body: Record<string, unknown> = {}
      try { body = await res.json() } catch { /* handled below */ }
      if (weg.current) return null
      if (res.ok && Array.isArray(body.stukken)) {
        setData(body as unknown as Antwoord)
        setFout("")
        return body as unknown as Antwoord
      }
      setFout(typeof body.error === "string" ? body.error : "De gegevens uit de stukken ophalen is niet gelukt.")
    } catch {
      if (!weg.current) setFout("De gegevens uit de stukken ophalen is niet gelukt.")
    }
    return null
  }, [aanvraagId])

  useEffect(() => {
    weg.current = false
    haal().then((d) => { if (d?.status === "analyzing") setLeest(true) })
    return () => { weg.current = true }
  }, [haal])

  // While a run is on its way: look every few seconds, until it is done.
  useEffect(() => {
    if (!leest) return
    let keer = 0
    const timer = setInterval(async () => {
      keer++
      const d = await haal()
      if ((d && d.status !== "analyzing") || keer >= KIJK_MAX) { clearInterval(timer); if (!weg.current) setLeest(false) }
    }, KIJK_MS)
    return () => clearInterval(timer)
  }, [leest, haal])

  // Read every document again, also what was read before.
  async function opnieuw() {
    setFout("")
    setLeest(true)
    try {
      const token = await auth.currentUser?.getIdToken()
      const res = await fetch("/api/admin/trigger-analysis", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ aanvraagId, opnieuw: true }),
      })
      let body: Record<string, unknown> = {}
      try { body = await res.json() } catch { /* handled below */ }
      // 409: a run is already on its way; follow that one.
      if (res.ok || body.code === "bezig") { onGestart?.(); return }
      setLeest(false)
      setFout(typeof body.error === "string" ? body.error : "Het opnieuw lezen starten is niet gelukt.")
    } catch {
      setLeest(false)
      setFout("Het opnieuw lezen starten is niet gelukt.")
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose() }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])

  const o = data ? overzicht(data.stukken) : null
  const groepen = data && o ? perOnderpand(data.stukken, o, Array.isArray(data.onderpanden) ? data.onderpanden : []) : null

  // The same overview as a pdf, made in the browser like the pdf of a check.
  async function download() {
    if (!data || !o) return
    setBezig(true)
    try {
      const [{ pdf }, { GegevensPDF }] = await Promise.all([import("@react-pdf/renderer"), import("@/lib/generators/gegevens-pdf")])
      const blob = await pdf(<GegevensPDF naam={naam} overzicht={o} groepen={groepen} gelezenOp={data.gelezenOp} />).toBlob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = `Gegevensoverzicht ${naam.replace(/[^\p{L}\p{N} .-]/gu, "").trim() || "aanvraag"}.pdf`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    } catch {
      setFout("De pdf maken is niet gelukt.")
    } finally {
      setBezig(false)
    }
  }

  return (
    <div className="fixed inset-0 bg-black/30 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="gegevens-title" className="bg-[#F7F7F9] rounded-xl border border-gray-200 shadow-xl w-full max-w-3xl max-h-[calc(100vh-2rem)] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="px-6 pt-6 pb-4 border-b border-gray-200 bg-white shrink-0">
          <h3 id="gegevens-title" className="font-serif text-xl text-[#1E3A5F]">Gegevens uit de stukken</h3>
          <p className="text-sm font-sans text-gray-500 mt-1">{naam}</p>
        </div>

        <div className="p-6 space-y-4 overflow-y-auto min-h-0">
          {!data && !fout && <p className="text-sm font-sans text-gray-500">De gegevens worden opgehaald.</p>}
          {fout && <p role="alert" className="text-sm font-sans text-red-600">{fout}</p>}
          {leest && (
            <p role="status" data-gegevens-leest className="text-sm font-sans text-amber-700 flex items-center gap-2">
              <span className="w-3 h-3 border-2 border-amber-600 border-t-transparent rounded-full animate-spin shrink-0" />
              De stukken worden gelezen. Dat duurt hooguit een paar minuten; dit venster werkt zichzelf bij.
            </p>
          )}
          {data && !leest && data.fout && (
            <p role="alert" data-gegevens-fout className="text-sm font-sans text-red-600">De laatste keer lezen is niet gelukt. {data.fout}</p>
          )}
          {data && o && (
            <>
              <p data-gegevens-samenvatting className="text-sm font-sans text-gray-600">
                {data.gelezenOp ? `Gelezen op ${datumTijd(data.gelezenOp)}. ` : ""}
                {o.blokken.length === 0
                  ? "Er zijn nog geen gegevens uit de stukken gelezen."
                  : `${o.blokken.length} ${o.blokken.length === 1 ? "stuk" : "stukken"} met gegevens.`}
              </p>
              {data.over > 0 && (
                <p data-gegevens-over className="text-sm font-sans text-amber-700">
                  {data.over === 1 ? "Eén stuk is" : `${data.over} stukken zijn`} nog niet aan de beurt gekomen. Kies in de checklijst bij Stukken opnieuw voor lezen om verder te gaan. Wat al gelezen is, wordt niet opnieuw gelezen.
                </p>
              )}
              {groepen ? groepen.map((g) => (
                <div key={g.titel} data-groep={g.onderpand === null ? "overig" : g.onderpand} className="space-y-3">
                  <div className="pt-1">
                    <p className="text-sm font-semibold font-sans text-gray-900">{g.titel}</p>
                    {g.adres && <p className="text-[13px] font-sans text-gray-500">{g.adres}</p>}
                  </div>
                  {g.blokken.length === 0
                    ? <p data-groep-leeg className="text-[13px] font-sans text-gray-600">Over dit onderpand zijn geen gegevens uit de stukken gelezen.</p>
                    : g.blokken.map((b) => <Blok key={b.id} blok={b} />)}
                </div>
              )) : o.blokken.map((b) => <Blok key={b.id} blok={b} />)}
              {o.herkend.length > 0 && (
                <section data-herkend className="border border-gray-200 rounded-xl bg-white px-5 py-4">
                  <h4 className="text-[15px] font-semibold font-sans text-[#1E3A5F] mb-1.5">Herkend, zonder gegevens om te lezen</h4>
                  <ul className="text-[13px] font-sans text-gray-700 space-y-1">
                    {o.herkend.map((h) => <li key={h.naam} className="break-words">{h.naam} <span className="text-gray-400">({h.soort})</span></li>)}
                  </ul>
                </section>
              )}
              {o.aiUit.length > 0 && (
                <section data-ai-uit className="border border-gray-200 rounded-xl bg-white px-5 py-4">
                  <h4 className="text-[15px] font-semibold font-sans text-[#1E3A5F] mb-1.5">Niet gelezen, want het lezen door de AI staat uit</h4>
                  <p className="text-[13px] font-sans text-gray-600 mb-1.5">Zonder AI leest het portaal de akte van levering en de hypotheekinformatie van het Kadaster. Deze stukken hebben de AI nodig.</p>
                  <ul className="text-[13px] font-sans text-gray-700 space-y-1">
                    {o.aiUit.map((naam) => <li key={naam} className="break-words">{naam}</li>)}
                  </ul>
                </section>
              )}
              {o.nietGelezen.length > 0 && (
                <section data-niet-gelezen className="border border-amber-200 rounded-xl bg-amber-50 px-5 py-4">
                  <h4 className="text-[15px] font-semibold font-sans text-amber-800 mb-1.5">Niet gelezen</h4>
                  <ul className="text-[13px] font-sans text-amber-800 space-y-1">
                    {o.nietGelezen.map((n) => <li key={n.naam} className="break-words">{n.naam}: {n.reden}</li>)}
                  </ul>
                </section>
              )}
              <p className="text-xs font-sans text-gray-400">{DISCLAIMER}</p>
            </>
          )}
        </div>

        <div className="px-6 py-4 border-t border-gray-200 bg-white shrink-0 flex justify-end gap-2">
          {data && (
            <button type="button" data-gegevens-opnieuw onClick={opnieuw} disabled={leest} title="Leest alle stukken in de dossiermap opnieuw, ook wat al gelezen was" className="mr-auto px-4 py-2 text-sm font-medium font-sans rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 transition-colors disabled:opacity-50">
              {leest ? "Bezig met lezen" : "Alles opnieuw lezen"}
            </button>
          )}
          {o && o.blokken.length > 0 && (
            <button type="button" data-gegevens-pdf onClick={download} disabled={bezig || leest} className="px-4 py-2 text-sm font-medium font-sans rounded-lg border border-[#1E3A5F] text-[#1E3A5F] hover:bg-[#1E3A5F] hover:text-white transition-colors disabled:opacity-50">
              {bezig ? "De pdf wordt gemaakt" : "Download als pdf"}
            </button>
          )}
          <button type="button" onClick={onClose} className="px-4 py-2 text-sm font-medium font-sans rounded-lg bg-[#1E3A5F] text-white hover:bg-[#2a4d7a] transition-colors">Sluiten</button>
        </div>
      </div>
    </div>
  )
}
