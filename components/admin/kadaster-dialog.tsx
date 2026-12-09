"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { auth } from "@/lib/firebase"
import type { BagResultaat, KadasterAdres, KadasterPerceel } from "@/lib/kadaster"
import { KadasterInloggen, KadasterProducten, KadasterTest, useKadasterGedeeld, type KadasterGedeeld } from "@/components/admin/kadaster-producten"
import { KadasterAkte } from "@/components/admin/kadaster-akte"
import { KIK_PRODUCTEN, type KikProduct } from "@/lib/kik-producten"
import { NODIG, nogOpTeVragen, standTekst, standVan } from "@/lib/kadaster-overzicht"

// Beheer > Aanvragen: what the Kadaster knows about the onderpanden of an
// aanvraag. The address as registered, the kadastrale aanduiding and the
// building: read only, free. Route: /api/admin/aanvragen/[id]/kadaster, once
// per onderpand. How it works: lib/kadaster.ts.
// The owner, the mortgages and the kadastrale kaart are paid products, ordered
// per parcel (components/admin/kadaster-producten.tsx). The window is opened
// from the checklist of an aanvraag (components/admin/checklijst-dialog.tsx)
// and lies on top of it. `klaarzetten`: paid products whose question is opened
// beforehand; the window "Checks uitvoeren" used it until 2026-12-09 and
// nothing passes it now.
//
// Every onderpand has its own card, one under the other (Olivier, 2026-12-08:
// "Vaak hebben we 2 of meer onderpanden dus hier moeten we ook de gegevens
// makkelijk en overzichtelijk kunnen opvragen", and on the proposal: "Ja doe
// dat maar hou de stijl waarin het nu is opgemaakt"). With more than one
// onderpand an overview on top says per onderpand which documents are there
// and which are still to order. Logging in at the Kadaster and ordering an
// akte are there once, for the whole aanvraag: the portal does not know which
// akte belongs to which onderpand.

interface Antwoord {
  objecten: string[]
  object: number
  zoekterm: string
  adressen: { nummeraanduidingId: string; weergavenaam: string }[]
  adres: KadasterAdres | null
  percelen: KadasterPerceel[]
  bag: BagResultaat | null
}

const BAG_UITLEG: Record<string, string> = {
  geen_sleutel: "De sleutel van het Kadaster is nog niet ingesteld. Zodra dat is gebeurd, staan hier het bouwjaar, de oppervlakte en het gebruik van het pand.",
  sleutel_geweigerd: "Het Kadaster accepteert de sleutel niet. Controleer of de sleutel goed is ingesteld.",
  niet_gevonden: "Het Kadaster heeft bij dit adres geen pand in gebruik staan.",
  limiet: "Het Kadaster heeft vandaag te veel verzoeken van ons gekregen. Probeer het later opnieuw.",
  fout: "De gegevens van het pand konden niet worden opgehaald. Probeer het later opnieuw.",
}

const nl = (n: number) => n.toLocaleString("nl-NL")
const hoofdletter = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s)

function Rij({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-4 py-1.5 text-[13px] font-sans">
      <dt className="w-44 shrink-0 text-gray-500">{label}</dt>
      <dd className="text-gray-900 min-w-0 break-words">{children}</dd>
    </div>
  )
}

// A part of the card of an onderpand, under a thin line.
function Deel({ titel, children }: { titel: string; children: React.ReactNode }) {
  return (
    <div className="mt-3 pt-3 border-t border-gray-100">
      <p className="text-[12px] font-medium font-sans text-gray-600 mb-1">{titel}</p>
      {children}
    </div>
  )
}

// More onderpanden than this are not looked up in one window.
const MAX_ONDERPANDEN = 12

const ankerVan = (index: number) => `kadaster-onderpand-${index}`

/** What the window knows of one onderpand: undefined while it is fetched, null when that failed. */
type Stand = Antwoord | null | undefined

function Onderpand({ aanvraagId, index, aantal, label, klaarzetten, gedeeld, onAntwoord }: { aanvraagId: string; index: number; aantal: number; label: string; klaarzetten?: KikProduct[]; gedeeld: KadasterGedeeld; onAntwoord: (index: number, antwoord: Antwoord | null) => void }) {
  // "" = the best match; otherwise the address the colleague picked.
  const [gekozen, setGekozen] = useState("")
  const [data, setData] = useState<Antwoord | null>(null)
  const [laden, setLaden] = useState(true)
  const [fout, setFout] = useState("")
  // null = as the window decides: open with one onderpand, closed with more.
  const [pandOpen, setPandOpen] = useState<boolean | null>(null)
  const volgnummer = useRef(0)

  useEffect(() => {
    const mine = ++volgnummer.current
    setLaden(true)
    setFout("")
    ;(async () => {
      const mislukt = (tekst: string) => { setFout(tekst); onAntwoord(index, null) }
      try {
        const token = await auth.currentUser?.getIdToken()
        const query = `object=${index}${gekozen ? `&adres=${gekozen}` : ""}`
        const res = await fetch(`/api/admin/aanvragen/${aanvraagId}/kadaster?${query}`, { headers: { Authorization: `Bearer ${token}` } })
        let body: Record<string, unknown> = {}
        try { body = await res.json() } catch { /* handled below */ }
        if (mine !== volgnummer.current) return
        if (res.ok) { setData(body as unknown as Antwoord); onAntwoord(index, body as unknown as Antwoord) }
        else mislukt(typeof body.error === "string" ? body.error : "De gegevens van het Kadaster ophalen is niet gelukt.")
      } catch {
        if (mine === volgnummer.current) mislukt("De gegevens van het Kadaster ophalen is niet gelukt.")
      } finally {
        if (mine === volgnummer.current) setLaden(false)
      }
    })()
  }, [aanvraagId, index, gekozen, onAntwoord])

  const adres = data?.adres ?? null
  const bag = data?.bag ?? null
  const echt = !!gedeeld.koppeling && gedeeld.koppeling.ingesteld && gedeeld.koppeling.omgeving === "productie"
  const toonPand = pandOpen ?? aantal === 1

  return (
    <section id={ankerVan(index)} data-onderpand={index} className={`border border-gray-200 rounded-xl bg-white px-5 py-4 transition-opacity ${laden && data ? "opacity-60" : ""}`}>
      <h4 className="font-serif text-[15px] text-[#1E3A5F]">{aantal > 1 ? `Onderpand ${index + 1}` : "Onderpand"}</h4>
      {label && <p className="text-[13px] font-sans text-gray-500 mt-0.5" data-onderpand-adres>{label}</p>}

      {fout ? (
        <p role="alert" className="text-sm font-sans text-red-600 mt-2">{fout}</p>
      ) : !data ? (
        <p className="text-sm font-sans text-gray-400 mt-2">Gegevens worden opgehaald...</p>
      ) : data.objecten.length === 0 ? (
        <p className="text-sm font-sans text-gray-600 mt-2" data-leeg>Bij deze aanvraag is geen adres van een onderpand ingevuld.</p>
      ) : !adres ? (
        <p className="text-sm font-sans text-gray-600 mt-2" data-leeg>
          Het Kadaster kent geen adres dat past bij &quot;{data.zoekterm}&quot;. Controleer het adres en de postcode van het onderpand in de aanvraag.
        </p>
      ) : (
        <>
          <Deel titel="Adres volgens het Kadaster">
            {data.adressen.length > 1 ? (
              <>
                <select aria-label="Adres" value={adres.nummeraanduidingId} onChange={(e) => setGekozen(e.target.value)} className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm font-sans text-gray-900 bg-white focus:outline-none focus:border-[#1E3A5F]">
                  {data.adressen.map((a) => <option key={a.nummeraanduidingId} value={a.nummeraanduidingId}>{a.weergavenaam}</option>)}
                </select>
                <p className="text-[12px] font-sans text-gray-400 mt-1.5">Gezocht op &quot;{data.zoekterm}&quot;. Kies een ander adres als dit niet het juiste is.</p>
              </>
            ) : (
              <p className="text-sm font-sans text-gray-900">{adres.weergavenaam}</p>
            )}
            <dl className="mt-1">
              <Rij label="Gemeente">{[adres.gemeente, adres.provincie].filter(Boolean).join(", ") || "-"}</Rij>
              {(adres.wijk || adres.buurt) && <Rij label="Wijk en buurt">{[adres.wijk, adres.buurt].filter(Boolean).join(", ")}</Rij>}
            </dl>
          </Deel>

          <Deel titel={echt ? "Kadastrale aanduiding en documenten" : "Kadastrale aanduiding"}>
            <div data-percelen>
              <KadasterProducten aanvraagId={aanvraagId} object={index} adresId={adres.nummeraanduidingId} percelen={data.percelen} klaarzetten={klaarzetten} gedeeld={gedeeld} />
            </div>
          </Deel>

          <Deel titel="Pand">
            {!bag || !bag.ok ? (
              <p className="text-[13px] font-sans text-gray-600" data-bag-uitleg>{BAG_UITLEG[bag?.reden ?? "fout"]}</p>
            ) : (
              <>
                <p className="text-[13px] font-sans text-gray-900" data-pand-kort>
                  {[
                    bag.pand.bouwjaren.length > 0 ? `Bouwjaar ${bag.pand.bouwjaren.join(", ")}` : "",
                    bag.pand.oppervlakte !== null ? `${nl(bag.pand.oppervlakte)} m²` : "",
                    bag.pand.gebruiksdoelen.map(hoofdletter).join(", "),
                  ].filter(Boolean).join(", ") || "Geen gegevens"}{" "}
                  <button type="button" data-pand-knop aria-expanded={toonPand} onClick={() => setPandOpen(!toonPand)} className="text-[12px] font-sans text-[#1E3A5F] underline underline-offset-2 hover:no-underline">
                    {toonPand ? "Minder tonen" : "Alles tonen"}
                  </button>
                </p>
                {toonPand && (
                  <dl data-pand className="mt-1">
                    <Rij label="Bouwjaar">{bag.pand.bouwjaren.length > 0 ? bag.pand.bouwjaren.join(", ") : "-"}</Rij>
                    <Rij label="Gebruiksoppervlakte">{bag.pand.oppervlakte !== null ? `${nl(bag.pand.oppervlakte)} m²` : "-"}</Rij>
                    <Rij label="Gebruik">{bag.pand.gebruiksdoelen.length > 0 ? bag.pand.gebruiksdoelen.map(hoofdletter).join(", ") : "-"}</Rij>
                    <Rij label="Status">{[bag.pand.status, ...bag.pand.pandStatussen].filter(Boolean).filter((s, n, all) => all.indexOf(s) === n).join(", ") || "-"}</Rij>
                    {bag.pand.soort && bag.pand.soort !== "Verblijfsobject" && <Rij label="Soort object">{bag.pand.soort}</Rij>}
                    {bag.pand.nevenadres && <Rij label="Let op">Dit is een nevenadres van het object.</Rij>}
                    {bag.pand.inOnderzoek && <Rij label="Let op">De gemeente onderzoekt of deze gegevens kloppen.</Rij>}
                    <Rij label="BAG-nummer adres">{adres.nummeraanduidingId}</Rij>
                    {adres.adresseerbaarObjectId && <Rij label="BAG-nummer object">{adres.adresseerbaarObjectId}</Rij>}
                    {bag.pand.pandIds.length > 0 && <Rij label="BAG-nummer pand">{bag.pand.pandIds.join(", ")}</Rij>}
                  </dl>
                )}
              </>
            )}
          </Deel>
        </>
      )}
    </section>
  )
}

// With more than one onderpand: per onderpand which of the needed documents
// are there. A click on an onderpand brings its card into view.
function Overzicht({ objecten, standen, gedeeld }: { objecten: string[]; standen: Record<number, Stand>; gedeeld: KadasterGedeeld }) {
  const geladen = objecten.every((_, n) => standen[n] !== undefined) && gedeeld.productenGeladen
  const open = objecten.filter((_, n) => { const s = standen[n]; return !!s && !!s.adres && nogOpTeVragen(s.percelen, gedeeld.producten).length > 0 }).length
  return (
    <section className="border border-gray-200 rounded-xl bg-white px-5 py-4" data-overzicht>
      <h4 className="font-serif text-[15px] text-[#1E3A5F] mb-1.5">Overzicht</h4>
      {geladen && (
        <p className="text-[13px] font-sans text-gray-600" data-overzicht-nog>
          {open === 0
            ? "Er staat niets meer open: van elk onderpand dat het Kadaster kent zijn de eigendomsinformatie en de hypotheekinformatie opgevraagd."
            : `Bij ${open} van de ${objecten.length} onderpanden is nog iets op te vragen.`}
        </p>
      )}
      <table className="w-full mt-2 text-[13px] font-sans">
        <thead>
          <tr className="text-left text-[12px] text-gray-600">
            <th scope="col" className="font-medium py-1.5 pr-4">Onderpand</th>
            {NODIG.map((p) => <th key={p} scope="col" className="font-medium py-1.5 pr-4">{KIK_PRODUCTEN[p].naam}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100 border-t border-gray-100">
          {objecten.map((o, n) => {
            const s = standen[n]
            const zonder = s === undefined ? "Wordt opgehaald..." : s === null ? "Niet opgehaald" : !s.adres ? "Adres niet gevonden" : !gedeeld.productenGeladen ? "Wordt opgehaald..." : ""
            return (
              <tr key={n} data-overzicht-rij={n} className="align-baseline">
                <td className="py-2 pr-4">
                  <button type="button" onClick={() => document.getElementById(ankerVan(n))?.scrollIntoView({ behavior: "smooth", block: "start" })} className="text-left text-[#1E3A5F] underline underline-offset-2 hover:no-underline">
                    {`${n + 1}. ${o}`}
                  </button>
                </td>
                {NODIG.map((p) => {
                  if (zonder || !s) return <td key={p} className="py-2 pr-4 text-gray-500">{zonder}</td>
                  const t = standTekst(standVan(s.percelen, gedeeld.producten, p))
                  return <td key={p} data-stand={p} data-open={t.open ? "ja" : "nee"} className={`py-2 pr-4 ${t.open ? "font-medium text-gray-900" : "text-gray-600"}`}>{t.tekst}</td>
                })}
              </tr>
            )
          })}
        </tbody>
      </table>
    </section>
  )
}

export function KadasterDialog({ aanvraagId, naam, klaarzetten, onClose }: { aanvraagId: string; naam: string; klaarzetten?: KikProduct[]; onClose: () => void }) {
  const gedeeld = useKadasterGedeeld(aanvraagId)
  // What the Kadaster answered per onderpand. The first answer names the onderpanden of the aanvraag.
  const [standen, setStanden] = useState<Record<number, Stand>>({})
  const meld = useCallback((index: number, antwoord: Antwoord | null) => setStanden((v) => ({ ...v, [index]: antwoord })), [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose() }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])

  const alle = standen[0]?.objecten ?? []
  const objecten = alle.slice(0, MAX_ONDERPANDEN)
  const aantal = Math.max(objecten.length, 1)
  const koppeling = gedeeld.koppeling
  const echt = !!koppeling && koppeling.ingesteld && koppeling.omgeving === "productie"

  return (
    <div className="fixed inset-0 bg-black/30 z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="kadaster-title" className="bg-[#F7F7F9] rounded-xl border border-gray-200 shadow-xl w-full max-w-4xl max-h-[calc(100vh-2rem)] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="px-6 pt-6 pb-4 border-b border-gray-200 bg-white shrink-0">
          <h3 id="kadaster-title" className="font-serif text-xl text-[#1E3A5F]">Kadaster</h3>
          <p className="text-sm font-sans text-gray-500 mt-1">{naam}</p>
        </div>

        <div className="p-6 space-y-4 overflow-y-auto min-h-0">
          <KadasterInloggen gedeeld={gedeeld} />
          <KadasterTest aanvraagId={aanvraagId} gedeeld={gedeeld} />

          {echt && objecten.length > 1 && <Overzicht objecten={objecten} standen={standen} gedeeld={gedeeld} />}

          {Array.from({ length: aantal }, (_, n) => (
            <Onderpand key={n} aanvraagId={aanvraagId} index={n} aantal={aantal} label={aantal > 1 ? objecten[n] ?? "" : ""} klaarzetten={klaarzetten} gedeeld={gedeeld} onAntwoord={meld} />
          ))}
          {alle.length > MAX_ONDERPANDEN && (
            <p className="text-[13px] font-sans text-gray-600" data-meer>
              Deze aanvraag heeft {alle.length} onderpanden. Dit venster toont de eerste {MAX_ONDERPANDEN}.
            </p>
          )}

          {/* An akte from the public registers, such as the akte van levering. Only in the real environment:
              an akte goes into the dossier of a client, and the test environment has no dossier. */}
          {echt && koppeling?.gekoppeld && <KadasterAkte aanvraagId={aanvraagId} />}

          {standen[0] && standen[0].objecten.length > 0 && (
            <p className="text-[12px] font-sans text-gray-400 leading-relaxed">
              Bron van het adres, de kadastrale aanduiding en het pand: de Basisregistratie Adressen en Gebouwen en de kadastrale kaart van het Kadaster.
            </p>
          )}
        </div>

        <div className="px-6 py-4 border-t border-gray-200 bg-white flex justify-end shrink-0">
          <button onClick={onClose} className="px-5 py-2 text-[13px] font-medium font-sans rounded-full bg-[#1E3A5F] text-white hover:bg-[#162c49]">Sluiten</button>
        </div>
      </div>
    </div>
  )
}
