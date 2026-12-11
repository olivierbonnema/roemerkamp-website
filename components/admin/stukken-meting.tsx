"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { auth } from "@/lib/firebase"
import type { Meting } from "@/lib/stukken-meting"

// Beheer > Instellingen: the measurement over the documents of all dossiers.
// Route: /api/admin/stukken-meting. What is counted: lib/stukken-meting.ts.
//
// Why (Olivier, 2026-12-09, wiki: Tech/Beoordeling Aanvraag): the portal
// recognises and reads documents with fixed rules, and rules only work on
// documents with text. This block says which share of the documents that is,
// and of how many the kind is known. It decides whether text recognition for
// scans is worth building, and it shows how the rules do on real dossiers.
//
// "Alle dossiers nalopen" reads the dossier folder of every aanvraag again,
// one after the other, without the model (also when reading with the model is
// on): it measures and recognises, and reads by rule what it can. It costs
// nothing. It is the same run as "Stukken lezen" in the checklist of one
// aanvraag, so the cards show it while it runs.

interface Antwoord {
  aanvragen: number
  metMap: number
  gemeten: number
  meting: Meting
  dossiers: { id: string; bezig: boolean }[]
}

const KIJK_MS = 4000
const KIJK_MAX = 90
const pct = (deel: number, geheel: number) => (geheel > 0 ? `${Math.round((deel / geheel) * 100)}%` : "0%")

export function StukkenMeting() {
  const [data, setData] = useState<Antwoord | null>(null)
  const [fout, setFout] = useState("")
  // How far the run over all dossiers is; null when none is on its way.
  const [loop, setLoop] = useState<{ nu: number; van: number } | null>(null)
  const stop = useRef(false)
  const weg = useRef(false)

  const haal = useCallback(async () => {
    try {
      const token = await auth.currentUser?.getIdToken()
      if (!token) return
      const res = await fetch("/api/admin/stukken-meting", { headers: { Authorization: `Bearer ${token}` } })
      let body: Record<string, unknown> = {}
      try { body = await res.json() } catch { /* handled below */ }
      if (weg.current) return
      if (res.ok && body.meting) { setData(body as unknown as Antwoord); setFout("") }
      else setFout(typeof body.error === "string" ? body.error : "De meting ophalen is niet gelukt.")
    } catch {
      if (!weg.current) setFout("De meting ophalen is niet gelukt.")
    }
  }, [])

  useEffect(() => {
    weg.current = false
    // The login is not always there on the first draw.
    const af = auth.onAuthStateChanged((u) => { if (u) haal() })
    return () => { weg.current = true; stop.current = true; af() }
  }, [haal])

  // One dossier: start the run, then look until it is done.
  async function leesEen(id: string): Promise<void> {
    const token = await auth.currentUser?.getIdToken()
    const res = await fetch("/api/admin/trigger-analysis", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ aanvraagId: id, zonderAi: true }),
    })
    let body: Record<string, unknown> = {}
    try { body = await res.json() } catch { /* a refusal is not followed */ }
    // 409 "bezig": a run is already on its way; follow that one.
    if (!res.ok && body.code !== "bezig") return
    for (let keer = 0; keer < KIJK_MAX && !stop.current; keer++) {
      await new Promise((r) => setTimeout(r, KIJK_MS))
      try {
        const t = await auth.currentUser?.getIdToken()
        const kijk = await fetch(`/api/admin/aanvragen/${id}/stukken`, { headers: { Authorization: `Bearer ${t}` } })
        if (kijk.ok && (await kijk.json()).status !== "analyzing") return
      } catch { /* look again */ }
    }
  }

  async function alle() {
    if (!data || loop) return
    stop.current = false
    setFout("")
    const lijst = data.dossiers
    for (let i = 0; i < lijst.length && !stop.current; i++) {
      setLoop({ nu: i + 1, van: lijst.length })
      try { await leesEen(lijst[i].id) } catch { /* the next dossier */ }
    }
    if (weg.current) return
    setLoop(null)
    await haal()
  }

  const m = data?.meting
  const zonderTekst = m ? m.vorm.scan + m.vorm.foto : 0
  const soortBekend = m ? m.stukken - m.bekend.onbekend : 0

  return (
    <div data-stukken-meting className="bg-white rounded-lg border border-gray-200 p-6 mt-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-gray-700 uppercase tracking-wide">Stukken in de dossiers</h2>
          <p className="text-sm font-sans text-gray-500 mt-1 max-w-2xl">
            Het portaal herkent de soort van een stuk met vaste regels, zonder AI. Dat kan alleen als het stuk tekst heeft. Hier staat hoeveel stukken dat zijn, en van hoeveel de soort bekend is. Er wordt alleen geteld.
          </p>
        </div>
        <div className="flex gap-2">
          {loop && (
            <button type="button" onClick={() => { stop.current = true }} className="px-4 py-2 text-sm font-medium rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 transition-colors">Stoppen</button>
          )}
          <button
            type="button"
            data-meting-alle
            onClick={alle}
            disabled={!data || !!loop || data.dossiers.length === 0}
            title="Leest de dossiermap van elke aanvraag opnieuw na, zonder AI. Dit kost niets. De stukken worden gemeten en herkend, en een jaarrekening met tekst wordt gelezen. Aan de stukken zelf verandert niets."
            className="px-4 py-2 text-sm font-medium rounded-lg border border-[#1E3A5F] text-[#1E3A5F] hover:bg-[#1E3A5F] hover:text-white transition-colors disabled:opacity-50"
          >
            {loop ? `Dossier ${loop.nu} van ${loop.van}` : "Alle dossiers nalopen"}
          </button>
        </div>
      </div>

      {fout && <p role="alert" className="text-sm font-sans text-red-600 mt-3">{fout}</p>}
      {!data && !fout && <p className="text-sm font-sans text-gray-500 mt-3">De meting wordt opgehaald.</p>}
      {loop && (
        <p role="status" className="text-sm font-sans text-amber-700 mt-3 flex items-center gap-2">
          <span className="w-3 h-3 border-2 border-amber-600 border-t-transparent rounded-full animate-spin shrink-0" />
          De dossiers worden een voor een nagelopen. Laat deze pagina open; per dossier duurt het hooguit een paar minuten.
        </p>
      )}

      {data && m && (
        <>
          <p className="text-sm font-sans text-gray-600 mt-4" data-meting-dossiers={data.gemeten} data-meting-met-map={data.metMap}>
            {data.gemeten} van de {data.metMap} {data.metMap === 1 ? "aanvraag" : "aanvragen"} met een dossiermap {data.gemeten === 1 ? "is" : "zijn"} nagelopen.
            {m.stukken === 0 ? " Er is nog niets gemeten. Kies Alle dossiers nalopen." : ""}
          </p>
          {m.stukken > 0 && (
            <>
              <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4" data-meting-stukken={m.stukken} data-meting-tekst={m.vorm.tekst} data-meting-scan={m.vorm.scan} data-meting-foto={m.vorm.foto} data-meting-vorm-onbekend={m.vorm.onbekend}>
                {([
                  ["Stukken", String(m.stukken), ""],
                  ["Met tekst", String(m.vorm.tekst), pct(m.vorm.tekst, m.stukken)],
                  ["Scan of foto", String(zonderTekst), pct(zonderTekst, m.stukken)],
                  ["Soort bekend", String(soortBekend), pct(soortBekend, m.stukken)],
                ] as const).map(([naam, getal, deel]) => (
                  <div key={naam} className="border border-gray-200 rounded-lg px-4 py-3">
                    <dt className="text-xs font-sans text-gray-500">{naam}</dt>
                    <dd className="text-xl font-semibold font-sans text-[#1E3A5F]">{getal} {deel && <span className="text-sm font-normal text-gray-400">{deel}</span>}</dd>
                  </div>
                ))}
              </dl>
              <p className="text-sm font-sans text-gray-600 mt-3" data-meting-regel={m.bekend.regel} data-meting-naam={m.bekend.naam} data-meting-hand={m.bekend.hand} data-meting-gelezen={m.bekend.gelezen} data-meting-onbekend={m.bekend.onbekend} data-meting-onbekend-tekst={m.onbekend.metTekst}>
                Soort bekend door: een regel op de tekst {m.bekend.regel}, de bestandsnaam {m.bekend.naam}, een collega {m.bekend.hand}, gelezen {m.bekend.gelezen}.
                {" "}Niet bekend: {m.bekend.onbekend}, waarvan {m.onbekend.metTekst} met tekst.
                {m.vorm.onbekend > 0 ? ` Van ${m.vorm.onbekend} ${m.vorm.onbekend === 1 ? "stuk" : "stukken"} is niet gemeten of er tekst in staat.` : ""}
              </p>
              {m.perSoort.length > 0 && (
                <table className="w-full max-w-2xl text-sm font-sans mt-4" data-meting-soorten={m.perSoort.length}>
                  <thead>
                    <tr className="text-left text-xs text-gray-500 border-b border-gray-200">
                      <th className="py-1.5 font-medium">Soort stuk</th>
                      <th className="py-1.5 font-medium text-right w-24">Aantal</th>
                      <th className="py-1.5 font-medium text-right w-40">Waarvan scan of foto</th>
                      <th className="py-1.5 font-medium text-right w-44">Gelezen met regels</th>
                    </tr>
                  </thead>
                  <tbody>
                    {m.perSoort.map((s) => (
                      <tr key={s.soort} className="border-b border-gray-100">
                        <td className="py-1.5 text-gray-900">{s.naam}</td>
                        <td className="py-1.5 text-right text-gray-900">{s.aantal}</td>
                        <td className="py-1.5 text-right text-gray-600">{s.zonderTekst}</td>
                        <td className="py-1.5 text-right text-gray-600" data-meting-gelezen={s.gelezen || 0} data-meting-niet-zeker={s.nietZeker || 0}>{s.gelezen ? `${s.gelezen}${s.nietZeker ? `, waarvan ${s.nietZeker} niet zeker` : ""}` : ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <p className="text-xs font-sans text-gray-400 mt-3">
                De regels zijn een eerste versie. Een verkeerde soort verbeter je per aanvraag in de Checklijst, bij Stukken, Gegevens bekijken. Gelezen met regels: het portaal heeft de gegevens zelf uit het stuk gehaald, zonder AI. Niet zeker: de regel zegt erbij wat niet klopt, lees dat stuk zelf.
              </p>
            </>
          )}
        </>
      )}
    </div>
  )
}
