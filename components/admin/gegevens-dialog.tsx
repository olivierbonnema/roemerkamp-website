"use client"

import { useEffect, useState } from "react"
import { auth } from "@/lib/firebase"
import type { StukRecord } from "@/lib/dossier-uitlezen"
import { DISCLAIMER, overzicht, type StukBlok } from "@/lib/stukken-weergave"

// Beheer > Aanvragen: what "Gegevens extraheren" read of the documents of an
// aanvraag, per document. Route: /api/admin/aanvragen/[id]/stukken. How the
// reading works: lib/dossier-uitlezen.ts. This window took the place of the
// Gegevensoverzicht pdf the old service put in the dossier; the same overview
// can be downloaded as a pdf from here.

interface Antwoord {
  stukken: StukRecord[]
  gelezenOp: number | null
  over: number
}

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

export function GegevensDialog({ aanvraagId, naam, onClose }: { aanvraagId: string; naam: string; onClose: () => void }) {
  const [data, setData] = useState<Antwoord | null>(null)
  const [fout, setFout] = useState("")
  const [bezig, setBezig] = useState(false)

  useEffect(() => {
    let weg = false
    ;(async () => {
      try {
        const token = await auth.currentUser?.getIdToken()
        const res = await fetch(`/api/admin/aanvragen/${aanvraagId}/stukken`, { headers: { Authorization: `Bearer ${token}` } })
        let body: Record<string, unknown> = {}
        try { body = await res.json() } catch { /* handled below */ }
        if (weg) return
        if (res.ok && Array.isArray(body.stukken)) setData(body as unknown as Antwoord)
        else setFout(typeof body.error === "string" ? body.error : "De gegevens uit de stukken ophalen is niet gelukt.")
      } catch {
        if (!weg) setFout("De gegevens uit de stukken ophalen is niet gelukt.")
      }
    })()
    return () => { weg = true }
  }, [aanvraagId])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose() }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])

  const o = data ? overzicht(data.stukken) : null

  // The same overview as a pdf, made in the browser like the pdf of a check.
  async function download() {
    if (!data || !o) return
    setBezig(true)
    try {
      const [{ pdf }, { GegevensPDF }] = await Promise.all([import("@react-pdf/renderer"), import("@/lib/generators/gegevens-pdf")])
      const blob = await pdf(<GegevensPDF naam={naam} overzicht={o} gelezenOp={data.gelezenOp} />).toBlob()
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
                  {data.over === 1 ? "Eén stuk is" : `${data.over} stukken zijn`} nog niet aan de beurt gekomen. Kies opnieuw Gegevens extraheren om verder te lezen. Wat al gelezen is, wordt niet opnieuw gelezen.
                </p>
              )}
              {o.blokken.map((b) => <Blok key={b.id} blok={b} />)}
              {o.herkend.length > 0 && (
                <section data-herkend className="border border-gray-200 rounded-xl bg-white px-5 py-4">
                  <h4 className="text-[15px] font-semibold font-sans text-[#1E3A5F] mb-1.5">Herkend, zonder gegevens om te lezen</h4>
                  <ul className="text-[13px] font-sans text-gray-700 space-y-1">
                    {o.herkend.map((h) => <li key={h.naam} className="break-words">{h.naam} <span className="text-gray-400">({h.soort})</span></li>)}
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
          {o && o.blokken.length > 0 && (
            <button type="button" data-gegevens-pdf onClick={download} disabled={bezig} className="px-4 py-2 text-sm font-medium font-sans rounded-lg border border-[#1E3A5F] text-[#1E3A5F] hover:bg-[#1E3A5F] hover:text-white transition-colors disabled:opacity-50">
              {bezig ? "De pdf wordt gemaakt" : "Download als pdf"}
            </button>
          )}
          <button type="button" onClick={onClose} className="px-4 py-2 text-sm font-medium font-sans rounded-lg bg-[#1E3A5F] text-white hover:bg-[#2a4d7a] transition-colors">Sluiten</button>
        </div>
      </div>
    </div>
  )
}
