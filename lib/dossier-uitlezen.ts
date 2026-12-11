// "Gegevens extraheren": reads every document in the dossier folder of an
// aanvraag and keeps, per document, which kind it is and what its fields say.
//
// Until 2026-12-08 a separate service did this (lfa-backend on Railway). It
// has been switched off since June 2026, it looked in the wrong drive, and it
// kept the fields only inside a pdf, so nothing else could use them. Here the
// result is kept with the aanvraag, one record per document:
//
//   aanvragen/{id}/stukken/{id of the file in SharePoint}
//
// What makes this safe to press twice:
//   - a document that was read before and has not changed is not read again
//     (same file, same size, same STUK_VERSIE), so a second run costs nothing
//     for it;
//   - every document is written the moment it is read, so a run that is cut
//     off keeps what it had;
//   - a run stops taking on new documents when its time is nearly up and says
//     how many are left; the next run picks those up.
//
// THE LAYERS OF ONE DOCUMENT (the plan is on the wiki page Tech/Beoordeling Aanvraag)
//   1. Measure: is there text, how much, how many pages (a pdf without text is a scan).
//   2. Recognise: which kind of document, by fixed rules on the text and the
//      file name (lib/stuk-herkennen.ts). A colleague can set the kind by hand.
//   3. Read by rule, for the kinds that have a rule reader, without the model:
//        akte van levering        lib/akte-omschrijving.ts
//        hypotheekinformatie      lib/kadaster-hypotheek.ts
//        jaarrekening             lib/jaarrekening-lezen.ts (2026-12-11)
//      A rule reader checks its own answer where it can (a jaarrekening by
//      its sums) and says what it is not sure of (`letOp` on the record).
//   4. Read by the model, for everything else, when that is switched on
//      (lib/ai-lezen.ts). Switched off: the document is named as not read.

import { adminDb } from "@/lib/firebase-admin"
import { downloadFile, getMsToken, listFolderFiles } from "@/lib/onedrive-direct"
import { AI_ONBEREIKBAAR } from "@/lib/ai"
import { aiLezenAan } from "@/lib/ai-lezen"
import { pdfTekst } from "@/lib/pdf-tekst"
import { afbeeldingType, kiesBestanden, MIN_TEKENS_TEKST, NIET_GELEZEN_TEKST, type DossierBestand, type Leessoort, type NietGelezenReden } from "@/lib/dossier-lezen"
import { akteOmschrijvingen, isAkteVanLevering } from "@/lib/akte-omschrijving"
import { isHypotheekinformatie, leesHypotheekinformatie } from "@/lib/kadaster-hypotheek"
import { gevuld, leesStuk, schoonVelden, soortUitNaam, MAX_AFBEELDING_BYTES, MAX_SCAN_BYTES, MAX_SCAN_PAGINAS, STUK_VERSIE, type Bron, type StukUitkomst } from "@/lib/stuk-lezen"
import { STUKSOORT, toonLijst, toonWaarde, type Veldwaarde } from "@/lib/stuksoorten"
import { herkenStuk } from "@/lib/stuk-herkennen"
import { JAARREKENING_VERSIE, jaarrekeningVelden, leesJaarrekening } from "@/lib/jaarrekening-lezen"

export const STUKKEN = "stukken"
export const MAX_STUKKEN = 60
// A request may run for 300 seconds (maxDuration of the route). No new
// document is taken on after this long, so the ones that are busy can finish.
export const BUDGET_MS = 200_000
const TEGELIJK = 4
// After this many documents in a row the model could not read, with none read, the run gives up.
const OPGEVEN_NA = 3

// "regel": cut out of the text by a fixed rule, without the model (lib/akte-omschrijving.ts).
export type Leeswijze = "tekst" | "scan" | "afbeelding" | "naam" | "regel"

// What was measured when the file was opened: what kind of file it is, how
// much text it holds and how many pages. A pdf with (next to) no text is a
// scan. Kept with every document that is opened, read or not, so the office
// can count which share of the documents rules can work on at all
// (lib/stukken-meting.ts). Nothing of the content is in here.
export interface StukMeting {
  vorm: Leessoort
  tekens: number
  paginas?: number
}

// Which kind of document it is, apart from `soort`, which says what it was
// READ as. "regel": by the rules on its text (lib/stuk-herkennen.ts). "naam":
// by its file name alone, a weak sign. "hand": a colleague set it in the
// window; that stays when the dossier is read again. An empty `soort` by hand
// means: a colleague looked and it is none of the kinds.
export interface StukHerkend {
  soort: string
  wijze: "regel" | "naam" | "hand"
  score?: number
  treffers?: string[]
  door?: string
  op?: number
}

/** One document as it is kept with the aanvraag. */
export interface StukRecord {
  itemId: string
  naam: string
  grootte: number
  versie: number
  status: "gelezen" | "niet_gelezen"
  // gelezen
  soort?: string
  zekerheid?: number
  velden?: Record<string, Veldwaarde>
  wijze?: Leeswijze
  ingekort?: boolean
  // Read by rule, and this is what the rule was not sure of.
  letOp?: string[]
  // Read by rule: things to know about the document that are no doubt about
  // the reading ("only a balance sheet", "amounts were in thousands").
  opmerkingen?: string[]
  // Read by a rule reader that has versions of its own (the jaarrekening): the
  // version that read it. A record of an older version is read again.
  regelVersie?: number
  model?: string
  // niet_gelezen
  reden?: NietGelezenReden
  uitleg?: string
  gelezenOp: number
  // Read or not: what was measured and which kind it is (see above).
  meting?: StukMeting
  herkend?: StukHerkend
}

export function leesRecord(id: string, d: Record<string, unknown> | undefined): StukRecord | null {
  if (!d || typeof d.naam !== "string" || (d.status !== "gelezen" && d.status !== "niet_gelezen")) return null
  return { ...(d as unknown as StukRecord), itemId: id }
}

// The id of a file in SharePoint as the id of a record. A slash cannot be in
// an id of Firestore.
export const recordId = (itemId: string) => itemId.replace(/\//g, "_")

type Keuze = DossierBestand & { soort: Leessoort }

// What one document is read from: its text, or the document itself when it
// has none. `reden` when it cannot be read at all.
async function bronVan(buffer: Buffer, file: Keuze): Promise<({ bron: Bron; wijze: Leeswijze } | { reden: NietGelezenReden }) & { meting?: StukMeting }> {
  const tekens = (t: string) => t.replace(/\s/g, "").length
  if (file.soort === "afbeelding") {
    const meting: StukMeting = { vorm: "afbeelding", tekens: 0 }
    if (buffer.length > MAX_AFBEELDING_BYTES) return { reden: "te_groot", meting }
    return { bron: { naam: file.name, bijlage: { soort: "afbeelding", mediaType: afbeeldingType(file.name), data: buffer } }, wijze: "afbeelding", meting }
  }
  if (file.soort === "pdf") {
    const uit = await pdfTekst(buffer)
    if (!uit.ok) return { reden: "fout" }
    const meting: StukMeting = { vorm: "pdf", tekens: tekens(uit.tekst), paginas: uit.paginas }
    if (meting.tekens >= MIN_TEKENS_TEKST) return { bron: { naam: file.name, tekst: uit.tekst }, wijze: "tekst", meting }
    // A scan: pictures of pages. The model looks at the pages themselves.
    if (buffer.length > MAX_SCAN_BYTES || uit.paginas > MAX_SCAN_PAGINAS) return { reden: "te_groot", meting }
    return { bron: { naam: file.name, bijlage: { soort: "pdf", mediaType: "application/pdf", data: buffer } }, wijze: "scan", meting }
  }
  let tekst = ""
  if (file.soort === "docx") {
    const mammoth = await import("mammoth")
    tekst = (await mammoth.extractRawText({ buffer })).value || ""
  } else {
    tekst = buffer.toString("utf-8")
  }
  const meting: StukMeting = { vorm: file.soort, tekens: tekens(tekst) }
  return tekst.trim() ? { bron: { naam: file.name, tekst }, wijze: "tekst", meting } : { reden: "fout", meting }
}

export interface Lezer {
  // Fetches one file of the dossier.
  haal: (itemId: string) => Promise<Buffer>
  lees?: (bron: Bron) => Promise<StukUitkomst>
  nu?: () => number
  // Never ask the model in this run, also when reading with the model is
  // switched on: a run that only measures and recognises (Beheer > Instellingen).
  zonderAi?: boolean
}

/**
 * Reads one file and returns its record. Never throws. `stop` is set when the
 * model cannot be asked at all, so the caller does not try the next document.
 * `metDeHand`: the kind a colleague set for this document by hand ("" for
 * "none of the kinds"). It decides which rule reader gets the document, over
 * what the rules recognise.
 */
export async function leesBestandUit(file: Keuze, lezer: Lezer, metDeHand?: string): Promise<{ record: StukRecord; stop?: string; aiFout?: boolean }> {
  const nu = lezer.nu ?? Date.now
  // `extra`: what was measured and which kind it is. Filled as soon as the
  // file is open and kept with whatever the record becomes.
  let extra: Pick<StukRecord, "meting" | "herkend"> = {}
  const basis = { itemId: file.id, naam: file.name, grootte: file.size, versie: STUK_VERSIE }
  const niet = (reden: NietGelezenReden, uitleg = NIET_GELEZEN_TEKST[reden]): StukRecord => ({ ...basis, status: "niet_gelezen", reden, uitleg, gelezenOp: nu(), ...extra })

  const bekend = soortUitNaam(file.name)
  // Known by its name and nothing to read: a map, or the summary of the
  // application, whose content the aanvraag already has.
  if (bekend && STUKSOORT[bekend].velden.length === 0) {
    return { record: { ...basis, status: "gelezen", soort: bekend, zekerheid: 1, velden: {}, wijze: "naam", gelezenOp: nu() } }
  }
  let bron: Awaited<ReturnType<typeof bronVan>>
  try {
    bron = await bronVan(await lezer.haal(file.id), file)
  } catch (err) {
    console.error("[dossier-uitlezen] a document could not be opened:", err instanceof Error ? err.message.slice(0, 200) : "unknown")
    return { record: niet("fout") }
  }
  // The first layer (lib/stuk-herkennen.ts): which kind of document is it, by
  // rules on its text, without the model. A file the portal named itself is
  // known by that name. A scan or a photo has only its name to go on.
  {
    const tekst = "bron" in bron && "tekst" in bron.bron ? bron.bron.tekst : ""
    const gevonden = bekend ? { soort: bekend, wijze: "naam" as const, score: 0, treffers: [] } : herkenStuk(tekst, file.name)
    extra = {
      ...(bron.meting ? { meting: bron.meting } : {}),
      ...(gevonden ? { herkend: { soort: gevonden.soort, wijze: gevonden.wijze, ...(gevonden.score ? { score: gevonden.score } : {}), ...(gevonden.treffers.length ? { treffers: gevonden.treffers } : {}) } } : {}),
    }
  }
  if ("reden" in bron) return { record: niet(bron.reden) }
  // A deed of transfer with text: the description of the registergoed is cut
  // out by rule. No model, nothing to pay, and the same answer every time.
  // Koper, verkoper and koopsom are not read this way.
  if ("tekst" in bron.bron && (bekend === "akte_levering" || isAkteVanLevering(bron.bron.tekst))) {
    const items = akteOmschrijvingen(bron.bron.tekst)
    // Only when the rule is sure of every item. A deed with an unusual shape goes to the model.
    if (items.length > 0 && items.every((x) => x.zeker)) {
      const velden = schoonVelden(STUKSOORT.akte_levering, { property_descriptions: items.map((x) => ({ description: x.tekst, cadastral_designation: x.aanduiding })) })
      return { record: { ...basis, status: "gelezen", soort: "akte_levering", zekerheid: 1, velden, wijze: "regel", gelezenOp: nu(), ...extra } }
    }
  }
  // Hypotheekinformatie of the Kadaster has a fixed shape and is read by rule
  // as well (lib/kadaster-hypotheek.ts). What the rule is not sure of, a
  // beslag for one, is kept with the record for the screen to say.
  if ("tekst" in bron.bron && (bekend === "kadaster_hypotheek" || isHypotheekinformatie(bron.bron.tekst))) {
    const info = leesHypotheekinformatie(bron.bron.tekst)
    if (info) {
      const velden = schoonVelden(STUKSOORT.kadaster_hypotheek, {
        cadastral_designation: info.aanduiding,
        property_address: [info.locatie, info.plaats].filter(Boolean).join(", "),
        mortgages: info.hypotheken.map((h) => ({ lender: h.hypotheekhouder, amount: h.bedrag || null, date: h.datum, deed: h.stuk, right: h.recht, also_on: h.ookOp.join(", ") })),
        attachments: info.beslagen.map((b) => ({ claimant: b.beslaglegger, amount: b.bedrag || null, date: b.datum, deed: b.stuk })),
        reference_date: info.geleverdOp,
      })
      return { record: { ...basis, status: "gelezen", soort: "kadaster_hypotheek", zekerheid: 1, velden, wijze: "regel", ...(info.zeker ? {} : { letOp: info.waarom }), gelezenOp: nu(), ...extra } }
    }
  }
  // A jaarrekening with text is read by rule (lib/jaarrekening-lezen.ts): the
  // figures by the names of their lines, checked by the sums of the bookkeeping
  // itself. Sure of its sums: that is the reading. Not sure: the model reads
  // the document when it is there to ask; otherwise what the rule found is
  // kept and the record says what does not add up. null: the rule found no
  // statements at all, and the document goes on as any other.
  {
    const soort = metDeHand !== undefined ? metDeHand : bekend || extra.herkend?.soort
    if ("tekst" in bron.bron && soort === "annual_accounts") {
      // The rules are new and jaarrekeningen come in many shapes: whatever goes
      // wrong in them, this document goes on as one the rule could not read.
      let jr: ReturnType<typeof leesJaarrekening> = null
      try { jr = leesJaarrekening(bron.bron.tekst) } catch (err) {
        console.error("[dossier-uitlezen] the rule reader for the jaarrekening failed:", err instanceof Error ? err.message.slice(0, 200) : "unknown")
      }
      if (jr && (jr.zeker || lezer.zonderAi || !aiLezenAan())) {
        const velden = schoonVelden(STUKSOORT.annual_accounts, jaarrekeningVelden(jr))
        return {
          record: {
            ...basis, status: "gelezen", soort: "annual_accounts", zekerheid: 1, velden, wijze: "regel", regelVersie: JAARREKENING_VERSIE,
            ...(jr.waarom.length ? { letOp: jr.waarom } : {}), ...(jr.opmerkingen.length ? { opmerkingen: jr.opmerkingen } : {}), gelezenOp: nu(), ...extra,
          },
        }
      }
    }
  }
  // Everything else needs the model. Switched off (lib/ai-lezen.ts): the
  // document is named as not read, which is no failure, and a run after the
  // switch is on again reads it.
  if (lezer.zonderAi || !aiLezenAan()) return { record: niet("ai_uit") }
  const uit = await (lezer.lees ?? leesStuk)(bron.bron)
  if (!uit.ok) {
    return { record: niet("ai", uit.uitleg), stop: AI_ONBEREIKBAAR.has(uit.reden) ? uit.uitleg : undefined, aiFout: uit.reden === "fout" }
  }
  return {
    record: { ...basis, status: "gelezen", soort: uit.soort, zekerheid: uit.zekerheid, velden: uit.velden, wijze: bron.wijze, ingekort: uit.ingekort, model: uit.model, gelezenOp: nu(), ...extra },
  }
}

/**
 * Whether a record still stands for this file: read, with these kinds, and the
 * file has not changed. A jaarrekening read by an older version of its rules
 * does not stand: reading it again costs nothing.
 */
export function nogGeldig(r: StukRecord | null | undefined, file: { name: string; size: number }): r is StukRecord {
  if (!r || r.status !== "gelezen" || r.versie !== STUK_VERSIE || r.grootte !== file.size || r.naam !== file.name) return false
  if (r.wijze === "regel" && r.soort === "annual_accounts" && r.regelVersie !== JAARREKENING_VERSIE) return false
  return true
}

/**
 * What was read from a document as lines of text: the kind, then every field
 * that holds something under its Dutch name. This is how a scan takes part in
 * the pre-fill of a termsheet, which works on text.
 */
export function stukAlsTekst(r: StukRecord): string {
  const soort = STUKSOORT[r.soort || ""]
  if (!soort || !r.velden) return ""
  const regels = [`Soort stuk: ${soort.naam}`]
  for (const v of soort.velden) {
    const w = r.velden[v.sleutel]
    if (v.soort === "lijst") {
      if (!Array.isArray(w)) continue
      const rijen = toonLijst(v, w)
      regels.push(rijen.length ? `${v.naam}:\n${rijen.map((x) => `  - ${x}`).join("\n")}` : `${v.naam}: geen`)
    } else {
      const t = toonWaarde(v, w)
      if (t) regels.push(`${v.naam}: ${t}`)
    }
  }
  return regels.join("\n")
}

export interface Uitkomst {
  ok: boolean
  // How many documents there are, how many of them hold fields, how many were
  // read in this run, how many are left for a next run.
  totaal: number
  metGegevens: number
  nieuwGelezen: number
  over: number
  fout?: string
}

/**
 * Reads the dossier of an aanvraag and sets the status on the aanvraag. Never
 * throws: whatever goes wrong ends as a status the screen can show.
 */
export async function leesDossierUit(aanvraagId: string, opties: { nu?: () => number; budgetMs?: number; lees?: Lezer["lees"]; opnieuw?: boolean; zonderAi?: boolean } = {}): Promise<Uitkomst> {
  const nu = opties.nu ?? Date.now
  const start = nu()
  const aanvraag = adminDb.collection("aanvragen").doc(aanvraagId)
  const klaar = async (uit: Uitkomst): Promise<Uitkomst> => {
    try {
      await aanvraag.update(uit.ok
        ? {
            analysisStatus: "data_ready",
            analysisError: null,
            documentsProcessed: uit.totaal,
            documentsExtracted: uit.metGegevens,
            analysisRest: uit.over,
            analysisProcessingTime: Math.round((nu() - start) / 100) / 10,
            analysisReadyAt: nu(),
            // The Gegevensoverzicht is now a window in the portal, not a pdf of the old service.
            dossierUrl: null,
            dossierFile: null,
          }
        : { analysisStatus: "error", analysisError: uit.fout || "Het uitlezen van de stukken is niet gelukt." })
    } catch (err) {
      console.error("[dossier-uitlezen] the status could not be written:", err instanceof Error ? err.message : "unknown")
    }
    return uit
  }
  const mislukt = (fout: string, deel: Partial<Uitkomst> = {}) => klaar({ ok: false, totaal: 0, metGegevens: 0, nieuwGelezen: 0, over: 0, ...deel, fout })

  try {
    const snap = await aanvraag.get()
    if (!snap.exists) return { ok: false, totaal: 0, metGegevens: 0, nieuwGelezen: 0, over: 0, fout: "Aanvraag niet gevonden." }
    const folderId = String(snap.data()?.driveFolderId || "")
    if (!folderId) return mislukt("Deze aanvraag heeft geen dossiermap.")

    let token: string
    let keuze: ReturnType<typeof kiesBestanden>
    try {
      token = await getMsToken()
      keuze = kiesBestanden(await listFolderFiles(token, folderId), MAX_STUKKEN)
    } catch (err) {
      console.error("[dossier-uitlezen] the dossier folder could not be listed:", err instanceof Error ? err.message.slice(0, 200) : "unknown")
      return mislukt("De dossiermap in SharePoint kon niet worden geopend. Probeer het later opnieuw.")
    }
    if (keuze.lezen.length === 0 && keuze.nietGelezen.length === 0) return mislukt("Er staan geen stukken in de dossiermap.")

    const stukken = aanvraag.collection(STUKKEN)
    const bestaand = new Map<string, StukRecord>()
    for (const d of (await stukken.get()).docs) {
      const r = leesRecord(d.id, d.data())
      if (r) bestaand.set(d.id, r)
    }

    const records = new Map<string, StukRecord>()
    // The files nothing can be done with are recorded too, so the overview
    // names them instead of leaving them out.
    const namen = new Map(keuze.lezen.map((f) => [f.name, f.id]))
    const lezer: Lezer = { haal: (id) => downloadFile(token, id), lees: opties.lees, nu, zonderAi: opties.zonderAi }
    const teLezen: Keuze[] = []
    for (const f of keuze.lezen) {
      const oud = bestaand.get(recordId(f.id))
      if (!opties.opnieuw && nogGeldig(oud, f)) records.set(recordId(f.id), oud)
      else teLezen.push(f)
    }

    let nieuwGelezen = 0
    let stop = ""
    let volgende = 0
    const af = new Set<string>()
    let aiFouten = 0
    let aiGelezen = 0
    const werker = async () => {
      while (volgende < teLezen.length) {
        if (stop || nu() - start > (opties.budgetMs ?? BUDGET_MS)) return
        const file = teLezen[volgende++]
        // The kind a colleague set by hand stays, whatever the rules say now, and decides which rule reader reads it.
        const eerder = bestaand.get(recordId(file.id))?.herkend
        const uit = await leesBestandUit(file, lezer, eerder?.wijze === "hand" ? eerder.soort : undefined)
        // "The model cannot be asked at all" says nothing about this
        // document: it is not recorded, so the next run tries it again.
        if (uit.stop) { stop = uit.stop; continue }
        // The model fails on one document after another and has not read a
        // single one: that is not about the documents. Stop, say what it
        // answered, and leave the documents for a next run.
        if (uit.aiFout) {
          aiFouten++
          if (aiFouten >= OPGEVEN_NA && aiGelezen === 0) { stop = uit.record.uitleg || NIET_GELEZEN_TEKST.ai; continue }
        } else if (uit.record.wijze === "tekst" || uit.record.wijze === "scan" || uit.record.wijze === "afbeelding") aiGelezen++
        af.add(file.id)
        if (eerder?.wijze === "hand") uit.record.herkend = eerder
        records.set(recordId(file.id), uit.record)
        if (uit.record.status === "gelezen") nieuwGelezen++
        // Written at once: a run that is cut off keeps what it had.
        try { await stukken.doc(recordId(file.id)).set(uit.record) } catch (err) {
          console.error("[dossier-uitlezen] a record could not be written:", err instanceof Error ? err.message : "unknown")
        }
      }
    }
    await Promise.all(Array.from({ length: TEGELIJK }, werker))
    const over = teLezen.filter((f) => !af.has(f.id)).length

    // Files that were left out by kiesBestanden (a kind the portal cannot
    // read, too large, too many). They have no id here: recorded under their name.
    const overig = keuze.nietGelezen.filter((n) => !namen.has(n.naam))
    for (const n of overig) {
      const id = `naam-${Buffer.from(n.naam).toString("hex").slice(0, 120)}`
      const record: StukRecord = { itemId: id, naam: n.naam, grootte: 0, versie: STUK_VERSIE, status: "niet_gelezen", reden: n.reden, uitleg: NIET_GELEZEN_TEKST[n.reden], gelezenOp: nu() }
      records.set(id, record)
      try { await stukken.doc(id).set(record) } catch { /* shown next time */ }
    }

    // A record of a file that is no longer in the folder goes away.
    {
      const blijft = new Set([...keuze.lezen.map((f) => recordId(f.id)), ...overig.map((n) => `naam-${Buffer.from(n.naam).toString("hex").slice(0, 120)}`)])
      for (const id of bestaand.keys()) {
        if (!blijft.has(id)) { try { await stukken.doc(id).delete() } catch { /* next time */ } }
      }
    }

    const alle = [...records.values()]
    const metGegevens = alle.filter((r) => r.status === "gelezen" && r.velden && gevuld(r.velden) > 0).length
    const totaal = keuze.lezen.length + overig.length
    if (stop) return klaar({ ok: false, totaal, metGegevens, nieuwGelezen, over, fout: nieuwGelezen ? `${stop} ${nieuwGelezen} ${nieuwGelezen === 1 ? "stuk is" : "stukken zijn"} wel gelezen.` : stop })
    return klaar({ ok: true, totaal, metGegevens, nieuwGelezen, over })
  } catch (err) {
    console.error("[dossier-uitlezen] failed:", err instanceof Error ? err.message.slice(0, 300) : "unknown")
    return mislukt("Het uitlezen van de stukken is niet gelukt. Probeer het opnieuw.")
  }
}
