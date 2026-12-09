"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { auth } from "@/lib/firebase"
import type { KadasterPerceel } from "@/lib/kadaster"
import { isKikObject, kikAanduiding, KIK_PRODUCT_VOLGORDE, KIK_PRODUCTEN, leesAanduiding, type KikGekocht, type KikObject, type KikOmgeving, type KikProduct } from "@/lib/kik-producten"
import { nogOpTeVragen, opsomming } from "@/lib/kadaster-overzicht"

// The part of the Kadaster dialog that orders eigendomsinformatie,
// hypotheekinformatie and the kadastrale kaart (KIK Inzage). Every order in the
// real environment is charged by the Kadaster, so each one is asked for with
// the price named, and a product that is already there is shown instead of
// ordered again.
//
// A product that is in the dossier can be read in the window itself
// (Olivier, 2026-12-07, after the first real orders: "zou je ook kunnen zorgen
// dat je direct kan zien in het portaal wat de gegevens zijn dat in de
// opgevraagde documenten staat"): the pdf of the Kadaster is shown under the
// product, right after it is ordered and with the button "Bekijken" later.
// The screen also says under which name the pdf stands in the dossier folder.
//
// `klaarzetten`: products whose question is opened beforehand (until
// 2026-12-09 the ones a colleague ticked in the window "Checks uitvoeren";
// nothing passes it now). For those the question with the price stands open for every
// parcel as soon as the colleague is logged in at the Kadaster. Nothing is
// ordered by ticking: each order still takes its own click on "Opvragen en
// betalen".
//
// Several onderpanden (Olivier, 2026-12-08: "Vaak hebben we 2 of meer
// onderpanden dus hier moeten we ook de gegevens makkelijk en overzichtelijk
// kunnen opvragen"): the window shows every onderpand, so what is shared
// between them lives in one place, `useKadasterGedeeld`: whether the colleague
// is logged in at the Kadaster, what was ordered before, and which order is on
// its way (one at a time, whatever the onderpand). `KadasterInloggen` is the
// one block for logging in, `KadasterProducten` the parcels of one onderpand
// with their products, `KadasterTest` the test environment.
// Routes: /api/admin/kadaster/koppeling and
// /api/admin/aanvragen/[id]/kadaster/product. How it works: lib/kadaster-kik.ts.

interface Koppeling { ingesteld: boolean; omgeving: KikOmgeving | null; gekoppeld: boolean; geldigTot: number }

// One object that can be ordered for: a parcel of the onderpand, or in the
// test environment the test case that was typed. `code` and `soort` are what
// the kadastrale kaart says of a parcel, shown behind its name.
interface Rij { sleutel: string; aanduiding: string; object: KikObject | null; perceel: string; code?: string; soort?: string }

/** What the onderpanden of one window share. */
export interface KadasterGedeeld {
  koppeling: Koppeling | null
  producten: KikGekocht[]
  productenGeladen: boolean
  laadKoppeling: () => Promise<void>
  laadProducten: () => Promise<void>
  // The product and object an order is on its way for, "" when none.
  bezig: string
  setBezig: (sleutel: string) => void
}

interface Vraag { rij: Rij; product: KikProduct; opnieuw: boolean }

const PRODUCTEN = KIK_PRODUCT_VOLGORDE
const TEST_VOORBEELD = "Midwolda M 1752"

const dag = (ms: number) => new Date(ms).toLocaleDateString("nl-NL", { day: "numeric", month: "long", year: "numeric" })
const moment = (ms: number) => new Date(ms).toLocaleString("nl-NL", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })

const KNOP = "px-3.5 py-1.5 text-[12px] font-medium font-sans rounded-full border border-[#1E3A5F] text-[#1E3A5F] hover:bg-[#1E3A5F]/5 disabled:opacity-40 disabled:hover:bg-transparent"
const KNOP_VOL = "px-3.5 py-1.5 text-[12px] font-medium font-sans rounded-full bg-[#1E3A5F] text-white hover:bg-[#162c49] disabled:opacity-40"
const LINK = "text-[12px] font-sans text-[#1E3A5F] underline underline-offset-2 hover:no-underline disabled:opacity-40"

async function bearer(): Promise<Record<string, string>> {
  const token = await auth.currentUser?.getIdToken()
  return { Authorization: `Bearer ${token}` }
}

/** Loads what the onderpanden of one window share, and keeps it fresh. */
export function useKadasterGedeeld(aanvraagId: string): KadasterGedeeld {
  const [koppeling, setKoppeling] = useState<Koppeling | null>(null)
  const [producten, setProducten] = useState<KikGekocht[]>([])
  const [productenGeladen, setProductenGeladen] = useState(false)
  const [bezig, setBezig] = useState("")

  const laadKoppeling = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/kadaster/koppeling", { headers: await bearer() })
      if (res.ok) setKoppeling(await res.json())
    } catch { /* the block then stays as it was */ }
  }, [])

  const laadProducten = useCallback(async () => {
    try {
      const res = await fetch(`/api/admin/aanvragen/${aanvraagId}/kadaster/product`, { headers: await bearer() })
      if (res.ok) {
        setProducten(((await res.json()) as { producten: KikGekocht[] }).producten)
        setProductenGeladen(true)
      }
    } catch { /* an order then says so itself when the product is already there */ }
  }, [aanvraagId])

  useEffect(() => { void laadKoppeling(); void laadProducten() }, [laadKoppeling, laadProducten])

  // Logging in at the Kadaster happens in another tab: look again on return.
  useEffect(() => {
    const kijk = () => { if (document.visibilityState === "visible") void laadKoppeling() }
    window.addEventListener("focus", kijk)
    document.addEventListener("visibilitychange", kijk)
    return () => { window.removeEventListener("focus", kijk); document.removeEventListener("visibilitychange", kijk) }
  }, [laadKoppeling])

  return { koppeling, producten, productenGeladen, laadKoppeling, laadProducten, bezig, setBezig }
}

/** The one block of the window for logging in at the Kadaster. */
export function KadasterInloggen({ gedeeld }: { gedeeld: KadasterGedeeld }) {
  const { koppeling, laadKoppeling } = gedeeld
  const [koppelFout, setKoppelFout] = useState("")

  if (!koppeling) return null

  if (!koppeling.ingesteld) {
    return (
      <section className="border border-gray-200 rounded-xl bg-white px-5 py-4" data-kik="niet-ingesteld">
        <h4 className="font-serif text-[15px] text-[#1E3A5F] mb-1.5">Eigendom, hypotheken en kaart</h4>
        <p className="text-[13px] font-sans text-gray-600">
          De eigenaar, de ingeschreven hypotheken en de kadastrale kaart kunnen hier worden opgevraagd zodra de koppeling met KIK Inzage van het Kadaster is ingesteld.
        </p>
      </section>
    )
  }

  async function inloggen() {
    setKoppelFout("")
    // Opened at the click itself, or the browser blocks it as a pop-up.
    const tab = window.open("", "_blank")
    try {
      const res = await fetch("/api/admin/kadaster/koppeling", {
        method: "POST",
        headers: { ...(await bearer()), "Content-Type": "application/json" },
        body: JSON.stringify({ actie: "start" }),
      })
      let body: Record<string, unknown> = {}
      try { body = await res.json() } catch { /* handled below */ }
      if (!res.ok || typeof body.url !== "string") {
        tab?.close()
        setKoppelFout(typeof body.error === "string" ? body.error : "Inloggen bij het Kadaster is niet gelukt.")
        return
      }
      if (tab) tab.location.href = body.url
      else window.location.href = body.url
    } catch {
      tab?.close()
      setKoppelFout("Inloggen bij het Kadaster is niet gelukt. Controleer de verbinding.")
    }
  }

  async function uitloggen() {
    setKoppelFout("")
    try {
      await fetch("/api/admin/kadaster/koppeling", { method: "DELETE", headers: await bearer() })
    } catch { /* the status below shows what is true */ }
    void laadKoppeling()
  }

  return (
    <section className="border border-gray-200 rounded-xl bg-white px-5 py-4" data-kik={koppeling.omgeving === "eto" ? "test" : "echt"}>
      <h4 className="font-serif text-[15px] text-[#1E3A5F] mb-1.5">Eigendom, hypotheken en kaart</h4>
      {koppeling.gekoppeld ? (
        <p className="text-[13px] font-sans text-gray-600" data-gekoppeld>
          U bent ingelogd bij het Kadaster tot {moment(koppeling.geldigTot)}.{" "}
          <button type="button" onClick={uitloggen} className={LINK}>Uitloggen</button>
        </p>
      ) : (
        <div data-niet-gekoppeld>
          <p className="text-[13px] font-sans text-gray-600">
            Log in bij het Kadaster om de eigenaar, de hypotheken en de kadastrale kaart op te vragen. Dat gaat met eHerkenning, in een nieuw tabblad, en blijft 7 dagen geldig.
          </p>
          <button type="button" onClick={inloggen} className={`${KNOP_VOL} mt-2.5`}>Inloggen bij het Kadaster</button>
        </div>
      )}
      {koppelFout && <p role="alert" className="text-[13px] font-sans text-red-600 mt-2">{koppelFout}</p>}
    </section>
  )
}

/**
 * The parcels of one onderpand, each with the products of the Kadaster: what
 * was ordered and when, and the buttons to order. Without the koppeling only
 * the parcels are listed.
 */
export function KadasterProducten({ aanvraagId, object, adresId, percelen, klaarzetten, gedeeld }: { aanvraagId: string; object: number; adresId: string; percelen: KadasterPerceel[]; klaarzetten?: KikProduct[]; gedeeld: KadasterGedeeld }) {
  const { koppeling, producten } = gedeeld
  const echt = !!koppeling && koppeling.ingesteld && koppeling.omgeving === "productie"
  const rijen: Rij[] = percelen.map((p) => {
    const kandidaat = { gemeente: p.gemeente, sectie: p.sectie, perceelnummer: p.perceelnummer, appartementsindex: p.appartementsindex }
    return {
      sleutel: p.identificatie, aanduiding: p.aanduiding, object: isKikObject(kandidaat) ? kandidaat : null, perceel: p.identificatie,
      code: p.aanduidingCode,
      soort: p.soort === "appartementsrecht" ? "Appartementsrecht" : p.grootte !== null ? `Perceel van ${p.grootte.toLocaleString("nl-NL")} m²` : "Perceel",
    }
  })

  if (rijen.length === 0) return <p className="text-[13px] font-sans text-gray-600">Bij dit adres is geen perceel gekoppeld.</p>

  const nog = echt && gedeeld.productenGeladen ? nogOpTeVragen(percelen, producten) : null

  return (
    <>
      {nog && (
        <p className="text-[13px] font-sans text-gray-600" data-nog>
          {nog.length === 0
            ? "De eigendomsinformatie en de hypotheekinformatie zijn opgevraagd."
            : `Nog op te vragen: ${opsomming(nog.map((p) => KIK_PRODUCTEN[p].naam.toLowerCase()))}.`}
        </p>
      )}
      <Rijen aanvraagId={aanvraagId} object={object} adresId={adresId} rijen={rijen} test={false} producten={echt} klaarzetten={klaarzetten} gedeeld={gedeeld} />
    </>
  )
}

/** The test environment of the Kadaster: made-up objects, not the onderpand. */
export function KadasterTest({ aanvraagId, gedeeld }: { aanvraagId: string; gedeeld: KadasterGedeeld }) {
  const [testAanduiding, setTestAanduiding] = useState(TEST_VOORBEELD)
  const testObject = leesAanduiding(testAanduiding)
  const rijen: Rij[] = [{ sleutel: "test", aanduiding: testObject ? kikAanduiding(testObject) : testAanduiding.trim(), object: testObject, perceel: "" }]
  if (!gedeeld.koppeling || !gedeeld.koppeling.ingesteld || gedeeld.koppeling.omgeving !== "eto") return null
  return (
    <section className="border border-gray-200 rounded-xl bg-white px-5 py-4" data-kik-test>
      <div className="rounded-lg bg-amber-50 border border-amber-200 px-3.5 py-2.5" data-testomgeving>
        <p className="text-[13px] font-sans text-amber-900">
          Dit is de testomgeving van het Kadaster. De gegevens zijn verzonnen en een bevraging kost niets. De onderpanden van deze aanvraag worden niet opgevraagd.
        </p>
        <label className="block mt-2">
          <span className="block text-[12px] font-medium font-sans text-amber-900 mb-1">Kadastrale aanduiding uit de testgevallen</span>
          <input
            value={testAanduiding}
            onChange={(e) => setTestAanduiding(e.target.value)}
            className="w-full border border-amber-200 rounded-lg px-3 py-1.5 text-sm font-sans text-gray-900 bg-white focus:outline-none focus:border-[#1E3A5F]"
          />
        </label>
      </div>
      {/* A new aanduiding is a new object: questions that stood open for the old one go with it. */}
      <Rijen key={rijen[0].aanduiding} aanvraagId={aanvraagId} object={0} adresId="" rijen={rijen} test producten gedeeld={gedeeld} />
    </section>
  )
}

function Rijen({ aanvraagId, object, adresId, rijen, test, producten: metProducten, klaarzetten, gedeeld }: { aanvraagId: string; object: number; adresId: string; rijen: Rij[]; test: boolean; producten: boolean; klaarzetten?: KikProduct[]; gedeeld: KadasterGedeeld }) {
  const { koppeling, producten, productenGeladen, laadKoppeling, laadProducten, bezig, setBezig } = gedeeld
  // The questions that stand open, per product and object: true when the
  // product was ordered before and would be paid for again.
  const [vragen, setVragen] = useState<Record<string, boolean>>({})
  const klaarGezet = useRef("")
  // What happened last, per product and object: an error, or the pdf to save.
  const [uitkomst, setUitkomst] = useState<Record<string, { fout?: string; regels?: string[]; pdfUrl?: string; bestandsnaam?: string }>>({})
  // The pdf that is shown in the window, per product and object.
  const [getoond, setGetoond] = useState<Record<string, string>>({})
  const [ophalen, setOphalen] = useState("")
  const urls = useRef<string[]>([])

  useEffect(() => () => { urls.current.forEach((u) => URL.revokeObjectURL(u)) }, [])

  // The products that were passed in as `klaarzetten`: their questions are opened
  // once per address, for the parcels that do not have the product yet. Only
  // when it is known what was ordered before, so nothing is offered twice.
  const sleutels = rijen.map((r) => r.sleutel).join("|")
  useEffect(() => {
    if (test || !klaarzetten || klaarzetten.length === 0 || !productenGeladen) return
    if (!koppeling || !koppeling.ingesteld || !koppeling.gekoppeld || koppeling.omgeving !== "productie") return
    const merk = `${object}:${adresId}`
    if (klaarGezet.current === merk) return
    klaarGezet.current = merk
    const open: Record<string, boolean> = {}
    for (const rij of rijen) {
      if (!rij.object) continue
      for (const product of klaarzetten) {
        const er = producten.some((g) => g.product === product && g.omgeving === koppeling.omgeving && g.aanduiding === kikAanduiding(rij.object as KikObject))
        if (!er) open[`${product}:${rij.sleutel}`] = false
      }
    }
    setVragen(open)
    // `rijen` is a new list on every render; `sleutels` says when it really changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [klaarzetten, productenGeladen, koppeling, object, adresId, sleutels, producten, test])

  if (!koppeling) return null
  const gekoppeld = koppeling.gekoppeld

  const gekocht = (rij: Rij, product: KikProduct) =>
    rij.object ? producten.find((p) => p.product === product && p.omgeving === koppeling.omgeving && p.aanduiding === kikAanduiding(rij.object as KikObject)) : undefined

  const sluitVraag = (sleutel: string) => setVragen((v) => { const over = { ...v }; delete over[sleutel]; return over })

  async function opvragen(v: Vraag) {
    const sleutel = `${v.product}:${v.rij.sleutel}`
    sluitVraag(sleutel)
    setBezig(sleutel)
    setUitkomst((u) => ({ ...u, [sleutel]: {} }))
    try {
      const res = await fetch(`/api/admin/aanvragen/${aanvraagId}/kadaster/product`, {
        method: "POST",
        headers: { ...(await bearer()), "Content-Type": "application/json" },
        body: JSON.stringify({
          product: v.product, object, adres: adresId, perceel: v.rij.perceel, bevestigd: true, opnieuw: v.opnieuw,
          ...(test ? { testAanduiding: v.rij.aanduiding } : {}),
        }),
      })
      let body: Record<string, unknown> = {}
      try { body = await res.json() } catch { /* handled below */ }
      if (res.ok) {
        let pdfUrl: string | undefined
        if (typeof body.pdf === "string") {
          const bytes = Uint8Array.from(atob(body.pdf), (c) => c.charCodeAt(0))
          pdfUrl = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }))
          urls.current.push(pdfUrl)
        }
        setUitkomst((u) => ({ ...u, [sleutel]: { pdfUrl, bestandsnaam: typeof body.bestandsnaam === "string" ? body.bestandsnaam : "kadaster.pdf" } }))
        void laadProducten()
        // Delivered: show it at once. From the dossier when it is there, otherwise the copy the browser got.
        const nieuw = body.product as { id?: unknown; bewaard?: unknown } | undefined
        if (pdfUrl) setGetoond((g) => ({ ...g, [sleutel]: pdfUrl as string }))
        else if (nieuw && typeof nieuw.id === "string" && nieuw.bewaard === true) void toon(nieuw.id, sleutel, true)
        return
      }
      if (body.code === "niet_gekoppeld") void laadKoppeling()
      if (body.code === "bestaat") void laadProducten()
      setUitkomst((u) => ({
        ...u,
        [sleutel]: {
          fout: typeof body.error === "string" ? body.error : "Het product opvragen is niet gelukt.",
          regels: Array.isArray(body.meldingen) ? body.meldingen.filter((m): m is string => typeof m === "string") : [],
        },
      }))
    } catch {
      setUitkomst((u) => ({ ...u, [sleutel]: { fout: "Er kwam geen antwoord. Het is niet zeker of het product is geleverd. Sluit dit venster, open het opnieuw en kijk of het product er staat voordat u het opnieuw opvraagt." } }))
    } finally {
      setBezig("")
    }
  }

  // Shows the pdf of a product in the window, or hides it again.
  // `opnieuw`: fetch and show it whatever is shown now (a product was just delivered).
  async function toon(productId: string, sleutel: string, opnieuw = false) {
    if (getoond[sleutel] && !opnieuw) { setGetoond((g) => { const over = { ...g }; delete over[sleutel]; return over }); return }
    if (ophalen && !opnieuw) return
    setOphalen(sleutel)
    try {
      const res = await fetch(`/api/admin/aanvragen/${aanvraagId}/kadaster/product/${encodeURIComponent(productId)}`, { headers: await bearer() })
      if (!res.ok) {
        let body: Record<string, unknown> = {}
        try { body = await res.json() } catch { /* handled below */ }
        setUitkomst((u) => ({ ...u, [sleutel]: { ...u[sleutel], fout: typeof body.error === "string" ? body.error : "Het bestand ophalen is niet gelukt." } }))
        return
      }
      const url = URL.createObjectURL(new Blob([await res.arrayBuffer()], { type: "application/pdf" }))
      urls.current.push(url)
      setGetoond((g) => ({ ...g, [sleutel]: url }))
    } catch {
      setUitkomst((u) => ({ ...u, [sleutel]: { ...u[sleutel], fout: "Het bestand ophalen is niet gelukt. Controleer de verbinding." } }))
    } finally {
      setOphalen("")
    }
  }

  async function openen(p: KikGekocht, sleutel: string) {
    const tab = window.open("", "_blank")
    try {
      const res = await fetch(`/api/admin/aanvragen/${aanvraagId}/kadaster/product/${encodeURIComponent(p.id)}`, { headers: await bearer() })
      if (!res.ok) {
        tab?.close()
        let body: Record<string, unknown> = {}
        try { body = await res.json() } catch { /* handled below */ }
        setUitkomst((u) => ({ ...u, [sleutel]: { fout: typeof body.error === "string" ? body.error : "Het bestand openen is niet gelukt." } }))
        return
      }
      const url = URL.createObjectURL(await res.blob())
      urls.current.push(url)
      if (tab) tab.location.href = url
      else window.location.href = url
    } catch {
      tab?.close()
      setUitkomst((u) => ({ ...u, [sleutel]: { fout: "Het bestand openen is niet gelukt. Controleer de verbinding." } }))
    }
  }

  return (
    <>
      {rijen.map((rij, n) => (
        <div key={rij.sleutel} className={n === 0 && !test ? "mt-2" : "mt-3 pt-3 border-t border-gray-100"} data-kik-rij={rij.sleutel}>
          <p className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 text-[13px] font-sans">
            <span className="font-medium text-gray-900">{rij.aanduiding || "Geen aanduiding"}</span>
            {rij.code && <span className="text-gray-500">{rij.code}</span>}
            {rij.soort && <span className="ml-auto text-gray-600">{rij.soort}</span>}
          </p>
          {!metProducten ? null : !rij.object ? (
            <p className="text-[13px] font-sans text-gray-600 mt-1">
              {test ? "Dit is geen kadastrale aanduiding. Vul er een in zoals Midwolda M 1752." : "Dit object kan niet vanuit het portaal worden opgevraagd. Vraag het op in Mijn Kadaster."}
            </p>
          ) : PRODUCTEN.map((product) => {
            const sleutel = `${product}:${rij.sleutel}`
            const er = gekocht(rij, product)
            const u = uitkomst[sleutel] || {}
            const gevraagd: Vraag | null = gekoppeld && vragen[sleutel] !== undefined ? { rij, product, opnieuw: vragen[sleutel] } : null
            return (
              <div key={product} className="mt-2" data-kik-product={product}>
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1.5">
                  <span className="text-[13px] font-sans text-gray-900 w-40 shrink-0">{KIK_PRODUCTEN[product].naam}</span>
                  {bezig === sleutel ? (
                    <span className="text-[13px] font-sans text-gray-500">Wordt opgevraagd bij het Kadaster...</span>
                  ) : er ? (
                    <div className="min-w-0">
                      <p className="text-[12px] font-sans text-gray-500" data-gekocht>Opgevraagd op {dag(er.gekochtOp)}{er.doorNaam ? ` door ${er.doorNaam}` : ""}</p>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 mt-1.5">
                        {er.bewaard && <button type="button" data-bekijken disabled={ophalen === sleutel} onClick={() => toon(er.id, sleutel)} className={KNOP}>{ophalen === sleutel ? "Wordt opgehaald..." : getoond[sleutel] ? "Verbergen" : "Bekijken"}</button>}
                        {er.bewaard && <button type="button" onClick={() => openen(er, sleutel)} className={LINK}>In een nieuw tabblad</button>}
                        {gekoppeld && !gevraagd && <button type="button" disabled={!!bezig} onClick={() => setVragen((v) => ({ ...v, [sleutel]: true }))} className={LINK}>Opnieuw opvragen</button>}
                      </div>
                    </div>
                  ) : !gekoppeld ? (
                    <span className="text-[12px] font-sans text-gray-500" data-niet-opgevraagd>Nog niet opgevraagd</span>
                  ) : (
                    !gevraagd && (
                      <>
                        <button type="button" disabled={!!bezig} onClick={() => setVragen((v) => ({ ...v, [sleutel]: false }))} className={KNOP}>Opvragen</button>
                        {!test && <span className="text-[12px] font-sans text-gray-500" data-prijs>€ {KIK_PRODUCTEN[product].prijs} exclusief btw</span>}
                      </>
                    )
                  )}
                </div>

                {gevraagd && (
                  <div className="mt-2 rounded-lg bg-[#F7F7F9] border border-gray-200 px-3.5 py-3" data-bevestig>
                    <p className="text-[13px] font-sans text-gray-900">
                      {KIK_PRODUCTEN[product].naam} van {rij.aanduiding} opvragen bij het Kadaster?{" "}
                      {test
                        ? "Dit is de testomgeving: het kost niets."
                        : `Het Kadaster brengt hiervoor € ${KIK_PRODUCTEN[product].prijs} exclusief btw in rekening${product === "hypotheekinformatie" ? ", ook als er geen hypotheek is ingeschreven" : ""}.`}
                      {gevraagd.opnieuw && !test ? " Dit product is al eerder opgevraagd, dus u betaalt opnieuw." : ""}
                    </p>
                    <div className="flex gap-2 mt-2.5">
                      <button type="button" disabled={!!bezig} onClick={() => opvragen(gevraagd)} className={KNOP_VOL}>{test ? "Opvragen" : "Opvragen en betalen"}</button>
                      <button type="button" onClick={() => sluitVraag(sleutel)} className={KNOP}>Annuleren</button>
                    </div>
                  </div>
                )}

                {er && er.bewaard && (
                  <p className="text-[12px] font-sans text-gray-500 mt-1" data-in-dossier>
                    Staat in de dossiermap van de aanvraag in SharePoint{er.bestandsnaam ? `, als "${er.bestandsnaam}"` : ""}.
                  </p>
                )}
                {getoond[sleutel] && (
                  <iframe
                    data-pdf-weergave
                    src={`${getoond[sleutel]}#view=FitH`}
                    title={`${KIK_PRODUCTEN[product].naam} van ${rij.aanduiding}`}
                    className="mt-2 w-full h-[70vh] min-h-[420px] rounded-lg border border-gray-200 bg-white"
                  />
                )}
                {er && !er.bewaard && !u.pdfUrl && !test && (
                  <p className="text-[12px] font-sans text-gray-500 mt-1">Het pdf-bestand staat niet in het dossier van de aanvraag. U vindt het in Mijn Kadaster.</p>
                )}
                {er && er.meldingen.length > 0 && (
                  <ul className="mt-1 text-[12px] font-sans text-gray-500 list-disc pl-5">{er.meldingen.map((m) => <li key={m}>{m}</li>)}</ul>
                )}
                {u.pdfUrl && (
                  <p className="text-[13px] font-sans text-gray-900 mt-1.5" data-pdf>
                    {test ? "Geleverd." : "Geleverd, maar het bestand kon niet in het dossier van de aanvraag worden gezet. Sla het nu zelf op."}{" "}
                    <a href={u.pdfUrl} target="_blank" rel="noreferrer" download={u.bestandsnaam} className="text-[#1E3A5F] underline underline-offset-2 hover:no-underline">Pdf-bestand opslaan</a>
                  </p>
                )}
                {u.fout && (
                  <div role="alert" className="mt-1.5 text-[13px] font-sans text-red-600" data-fout>
                    <p>{u.fout}</p>
                    {u.regels && u.regels.length > 0 && <ul className="list-disc pl-5 mt-0.5">{u.regels.map((r) => <li key={r}>{r}</li>)}</ul>}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      ))}
    </>
  )
}
