"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { auth } from "@/lib/firebase"
import { AKTE_REGISTERS, akteNaam, leesAkte, type AkteRegister, type KikAkte, type KikAkteGekocht } from "@/lib/kik-producten"

// The block of the Kadaster window that orders an akte from the public
// registers, such as the akte van levering (Olivier, 2026-12-07: "is het ook
// mogelijk om vanuit het portaal de akte van levering op te vragen?", and the
// next day: "Bouw 3 ook in").
//
// The colleague types the register, the deel and the nummer, which the
// eigendomsinformatie names. An order costs money, so it is asked for first,
// as with the other products. The portal does not know the price of an akte:
// the question says so instead of naming an amount it cannot stand for.
// An akte that is in the dossier is listed with the day it was ordered and can
// be read in the window.
//
// The block stands once in the window, for the whole aanvraag, also when there
// are several onderpanden: one akte can cover more than one onderpand, and the
// portal does not know which akte belongs to which onderpand.
//
// Route: /api/admin/aanvragen/[id]/kadaster/akte. How it works: lib/kadaster-kik.ts.

const KNOP = "px-3.5 py-1.5 text-[12px] font-medium font-sans rounded-full border border-[#1E3A5F] text-[#1E3A5F] hover:bg-[#1E3A5F]/5 disabled:opacity-40"
const KNOP_VOL = "px-3.5 py-1.5 text-[12px] font-medium font-sans rounded-full bg-[#1E3A5F] text-white hover:bg-[#162c49] disabled:opacity-40"
const LINK = "text-[12px] font-sans text-[#1E3A5F] underline underline-offset-2 hover:no-underline disabled:opacity-40"
const VELD = "w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-[13px] font-sans text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/20 focus:border-[#1E3A5F]"

const dag = (ms: number) => new Date(ms).toLocaleDateString("nl-NL", { day: "numeric", month: "long", year: "numeric" })

async function bearer(): Promise<Record<string, string>> {
  const token = await auth.currentUser?.getIdToken()
  return token ? { Authorization: `Bearer ${token}` } : {}
}

export function KadasterAkte({ aanvraagId }: { aanvraagId: string }) {
  const [akten, setAkten] = useState<KikAkteGekocht[]>([])
  const [register, setRegister] = useState<AkteRegister>(4)
  const [deel, setDeel] = useState("")
  const [nummer, setNummer] = useState("")
  const [reeks, setReeks] = useState("")
  // The akte the question is open for, and whether it was ordered before.
  const [vraag, setVraag] = useState<{ akte: KikAkte; opnieuw: boolean } | null>(null)
  const [bezig, setBezig] = useState(false)
  const [fout, setFout] = useState<{ tekst: string; regels: string[] } | null>(null)
  // A delivered file that could not be put in the dossier: the browser holds it to save.
  const [los, setLos] = useState<{ url: string; bestandsnaam: string } | null>(null)
  const [getoond, setGetoond] = useState<Record<string, string>>({})
  const [ophalen, setOphalen] = useState("")
  const urls = useRef<string[]>([])

  const laad = useCallback(async () => {
    try {
      const res = await fetch(`/api/admin/aanvragen/${aanvraagId}/kadaster/akte`, { headers: await bearer() })
      if (res.ok) setAkten(((await res.json()) as { akten: KikAkteGekocht[] }).akten)
    } catch { /* the list then stays as it was */ }
  }, [aanvraagId])

  useEffect(() => { void laad() }, [laad])
  useEffect(() => () => { urls.current.forEach((u) => URL.revokeObjectURL(u)) }, [])

  const ingevuld = leesAkte({ register, deel, nummer, reeks })
  const alGeleverd = (a: KikAkte) => akten.some((g) => g.akte === akteNaam(a))

  // Shows the file of an akte in the window, or hides it again.
  async function toon(id: string, opnieuw = false) {
    if (getoond[id] && !opnieuw) { setGetoond((g) => { const over = { ...g }; delete over[id]; return over }); return }
    if (ophalen && !opnieuw) return
    setOphalen(id)
    try {
      const res = await fetch(`/api/admin/aanvragen/${aanvraagId}/kadaster/product/${encodeURIComponent(id)}`, { headers: await bearer() })
      if (!res.ok) {
        let body: Record<string, unknown> = {}
        try { body = await res.json() } catch { /* handled below */ }
        setFout({ tekst: typeof body.error === "string" ? body.error : "Het bestand ophalen is niet gelukt.", regels: [] })
        return
      }
      const type = res.headers.get("Content-Type") || "application/pdf"
      const url = URL.createObjectURL(new Blob([await res.arrayBuffer()], { type }))
      urls.current.push(url)
      setGetoond((g) => ({ ...g, [id]: url }))
    } catch {
      setFout({ tekst: "Het bestand ophalen is niet gelukt. Controleer de verbinding.", regels: [] })
    } finally {
      setOphalen("")
    }
  }

  async function opvragen(v: { akte: KikAkte; opnieuw: boolean }) {
    if (bezig) return
    setVraag(null)
    setBezig(true)
    setFout(null)
    setLos(null)
    try {
      const res = await fetch(`/api/admin/aanvragen/${aanvraagId}/kadaster/akte`, {
        method: "POST",
        headers: { ...(await bearer()), "Content-Type": "application/json" },
        body: JSON.stringify({ ...v.akte, bevestigd: true, opnieuw: v.opnieuw }),
      })
      let body: Record<string, unknown> = {}
      try { body = await res.json() } catch { /* handled below */ }
      const geleverd = body.akte as { id?: unknown; bewaard?: unknown; pdf?: unknown } | undefined
      if (res.ok) {
        if (typeof body.bestand === "string") {
          const bytes = Uint8Array.from(atob(body.bestand), (c) => c.charCodeAt(0))
          const url = URL.createObjectURL(new Blob([bytes], { type: typeof body.contentType === "string" ? body.contentType : "application/pdf" }))
          urls.current.push(url)
          setLos({ url, bestandsnaam: typeof body.bestandsnaam === "string" ? body.bestandsnaam : "akte.pdf" })
        }
        setDeel(""); setNummer(""); setReeks("")
        await laad()
        // Delivered and in the dossier: show it at once when it is a pdf.
        if (geleverd && typeof geleverd.id === "string" && geleverd.bewaard === true && geleverd.pdf === true) void toon(geleverd.id, true)
        return
      }
      setFout({
        tekst: typeof body.error === "string" ? body.error : "De akte opvragen is niet gelukt.",
        regels: Array.isArray(body.meldingen) ? body.meldingen.filter((m): m is string => typeof m === "string") : [],
      })
      // Also after a refusal the list can have changed (an akte that was delivered but not fetched).
      void laad()
    } catch {
      // No answer reached the browser: the order may or may not have gone through.
      setFout({ tekst: "Er kwam geen antwoord. Het is niet zeker of de akte is opgevraagd. Kijk hieronder en in Mijn Kadaster voordat u het opnieuw probeert.", regels: [] })
      void laad()
    } finally {
      setBezig(false)
    }
  }

  return (
    <section className="border border-gray-200 rounded-xl bg-white px-5 py-4" data-akte>
      <h4 className="font-serif text-[15px] text-[#1E3A5F] mb-1.5">Akte opvragen</h4>
      <p className="text-[12px] font-sans text-gray-500">
        Een akte uit de openbare registers, zoals de akte van levering. Het deel en het nummer staan in de eigendomsinformatie, bij het stuk waaruit het recht afkomstig is, bijvoorbeeld Hyp4 55027/189.
      </p>

      <div className="mt-2.5 grid grid-cols-2 sm:grid-cols-4 gap-2 items-end">
        <label className="block col-span-2">
          <span className="block text-[11px] font-sans text-gray-500 mb-1">Register</span>
          <select data-akte-register value={register} onChange={(e) => { setRegister(e.target.value === "3" ? 3 : 4); setVraag(null) }} className={VELD}>
            {([4, 3] as AkteRegister[]).map((r) => <option key={r} value={r}>{`${AKTE_REGISTERS[r].naam}: ${AKTE_REGISTERS[r].uitleg}`}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="block text-[11px] font-sans text-gray-500 mb-1">Deel</span>
          <input data-akte-deel value={deel} onChange={(e) => { setDeel(e.target.value); setVraag(null) }} inputMode="numeric" maxLength={5} className={VELD} />
        </label>
        <label className="block">
          <span className="block text-[11px] font-sans text-gray-500 mb-1">Nummer</span>
          <input data-akte-nummer value={nummer} onChange={(e) => { setNummer(e.target.value); setVraag(null) }} inputMode="numeric" maxLength={3} className={VELD} />
        </label>
        <label className="block col-span-2">
          <span className="block text-[11px] font-sans text-gray-500 mb-1">Reeks, alleen bij oude akten</span>
          <input data-akte-reeks value={reeks} onChange={(e) => { setReeks(e.target.value); setVraag(null) }} maxLength={30} className={VELD} />
        </label>
        <button type="button" data-akte-opvragen disabled={!ingevuld || bezig} onClick={() => ingevuld && setVraag({ akte: ingevuld, opnieuw: alGeleverd(ingevuld) })} className={`${KNOP} col-span-2 justify-self-start mb-0.5`}>
          {bezig ? "Bezig..." : "Opvragen"}
        </button>
      </div>

      {vraag && (
        <div className="mt-2 rounded-lg border border-gray-200 bg-gray-50 p-3" data-akte-bevestig>
          <p className="text-[13px] font-sans text-gray-900">
            {`Akte ${akteNaam(vraag.akte)} opvragen bij het Kadaster? `}
            {vraag.opnieuw ? "Deze akte is voor deze aanvraag al opgevraagd. Het Kadaster brengt haar opnieuw in rekening. " : "Het Kadaster brengt hiervoor kosten in rekening. "}
            Het portaal kent het tarief van een akte niet. Het staat in de tarievenlijst van het Kadaster.
          </p>
          <div className="mt-2 flex gap-2">
            <button type="button" disabled={bezig} onClick={() => opvragen(vraag)} className={KNOP_VOL}>Opvragen en betalen</button>
            <button type="button" onClick={() => setVraag(null)} className={KNOP}>Annuleren</button>
          </div>
        </div>
      )}

      {fout && (
        <div role="alert" className="mt-2 text-[13px] font-sans text-red-600" data-akte-fout>
          <p>{fout.tekst}</p>
          {fout.regels.length > 0 && <ul className="list-disc pl-5 mt-0.5">{fout.regels.map((r) => <li key={r}>{r}</li>)}</ul>}
        </div>
      )}
      {los && (
        <p className="text-[13px] font-sans text-gray-900 mt-2" data-akte-los>
          Geleverd, maar het bestand kon niet in het dossier van de aanvraag worden gezet. Sla het nu zelf op.{" "}
          <a href={los.url} target="_blank" rel="noreferrer" download={los.bestandsnaam} className="text-[#1E3A5F] underline underline-offset-2 hover:no-underline">Bestand opslaan</a>
        </p>
      )}

      {akten.length > 0 && (
        <ul className="mt-3 space-y-2.5" data-akten>
          {akten.map((a) => (
            <li key={a.id} data-akte-rij={a.id}>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="text-[13px] font-sans text-gray-900">{`Akte ${a.akte}`}</span>
                <span className="text-[13px] font-sans text-gray-600">{`Opgevraagd op ${dag(a.gekochtOp)}${a.doorNaam ? ` door ${a.doorNaam}` : ""}`}</span>
                {a.bewaard && a.pdf && <button type="button" data-akte-bekijken disabled={ophalen === a.id} onClick={() => toon(a.id)} className={KNOP}>{ophalen === a.id ? "Wordt opgehaald..." : getoond[a.id] ? "Verbergen" : "Bekijken"}</button>}
              </div>
              {a.bewaard ? (
                <p className="text-[12px] font-sans text-gray-500 mt-1" data-akte-in-dossier>
                  Staat in de dossiermap van de aanvraag in SharePoint{a.bestandsnaam ? `, als "${a.bestandsnaam}"` : ""}.{!a.pdf ? " Het Kadaster leverde geen pdf, dus het bestand kan hier niet worden getoond. Open het vanuit de dossiermap." : ""}
                </p>
              ) : (
                <p className="text-[12px] font-sans text-gray-600 mt-1" data-akte-niet-in-dossier>
                  Het bestand staat niet in het dossier van de aanvraag. De akte staat in Mijn Kadaster bij uw bestellingen.
                </p>
              )}
              {a.meldingen.length > 0 && <ul className="mt-1 text-[12px] font-sans text-gray-500 list-disc pl-5">{a.meldingen.map((m) => <li key={m}>{m}</li>)}</ul>}
              {getoond[a.id] && (
                <iframe data-akte-weergave src={`${getoond[a.id]}#view=FitH`} title={`Akte ${a.akte}`} className="mt-2 w-full h-[70vh] min-h-[420px] rounded-lg border border-gray-200 bg-white" />
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
