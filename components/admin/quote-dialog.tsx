"use client"

// "Quote-mail" — form + live preview of the short indicative e-mail that precedes
// a termsheet. Pre-filled from the aanvraag record (or from the quote saved on
// it); the admin adds the loan terms, saves, and copies the text into their mail
// client. Wording: lib/generators/quote-generator.ts.

import { useEffect, useMemo, useState } from "react"
import { X, Copy, Check, RotateCcw, Plus, Trash2, Pencil, AlertTriangle, Save } from "lucide-react"
import { HYPOTHEEK_RANKS, RANK_LABELS } from "@/lib/generators/zekerheden"
import { fmtEuro } from "@/lib/generators/docx-helpers"
import {
  type QuoteData,
  type QuoteParty,
  type QuoteAanvraagSource,
  type SavedQuote,
  type SavedQuoteInput,
  OBJECT_NOUNS,
  QUOTE_TEXT,
  buildQuoteEmail,
  buildQuoteZekerheden,
  buildObjectAdres,
  effectiveObjectAdres,
  computeMaandbedrag,
  computeAdminkosten,
  effectiveMaandbedrag,
  newQuoteObject,
  quoteDefaultsFromAanvraag,
  QUOTE_GELDIG_DAGEN,
  quoteLtv,
  quoteTextToHtml,
  savedQuoteToData,
  totalObjectWaarde,
  fmtMoney,
} from "@/lib/generators/quote-generator"

interface Props {
  aanvraag: QuoteAanvraagSource & { id: string }
  // The quote saved on this aanvraag earlier, if any: the dialog opens with it.
  savedQuote?: SavedQuote | null
  // Persists the quote (PATCH /api/admin/aanvragen/[id]); resolves to the stored
  // version with the server's savedAt/savedBy, or null when saving failed.
  onSave: (input: SavedQuoteInput) => Promise<SavedQuote | null>
  // Removes the saved quote from the aanvraag; resolves to true when it is gone.
  // Without it the dialog offers no "Verwijderen".
  onDelete?: () => Promise<boolean>
  onClose: () => void
}

// "2 nov 2026 11:30"
export function fmtSavedAt(iso: string): string {
  const t = new Date(iso)
  if (isNaN(t.getTime())) return ""
  return t.toLocaleString("nl-NL", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
}

// "olivier" from "olivier@langefa.nl"
export function shortUser(email: string): string {
  return (email || "").split("@")[0] || email || ""
}

/* ---------- small building blocks ---------- */

const INPUT =
  "h-10 border border-gray-200 rounded-lg px-3 text-sm font-sans text-gray-800 bg-white focus:outline-none focus:border-[#1E3A5F] focus:ring-2 focus:ring-[#1E3A5F]/10 transition-colors"
const FULL = `w-full ${INPUT}`
const LINK = "text-xs font-medium text-[#1E3A5F] hover:underline font-sans inline-flex items-center gap-1"

function Field({ label, children, className = "" }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="block text-xs font-medium text-gray-500 font-sans mb-1.5">{label}</span>
      {children}
    </label>
  )
}

function Section({ n, title, hint, children }: { n: number; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="bg-white border border-gray-200 rounded-xl p-5">
      <div className="flex items-baseline gap-3 mb-4">
        <span className="w-6 h-6 rounded-full bg-[#1E3A5F] text-white text-[11px] font-semibold flex items-center justify-center flex-none font-sans">{n}</span>
        <div>
          <h4 className="font-serif text-base text-[#1E3A5F] leading-tight">{title}</h4>
          {hint && <p className="text-xs text-gray-400 font-sans mt-0.5">{hint}</p>}
        </div>
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  )
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex items-center gap-2.5 cursor-pointer select-none">
      <span
        onClick={() => onChange(!checked)}
        className={`relative inline-block w-9 h-5 rounded-full transition-colors ${checked ? "bg-[#1E3A5F]" : "bg-gray-300"}`}
      >
        <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${checked ? "translate-x-4" : "translate-x-0.5"}`} />
      </span>
      <span className="text-sm text-gray-700 font-sans" onClick={() => onChange(!checked)}>{label}</span>
    </label>
  )
}

// € input that shows 400.000 while idle and accepts plain digits while typing.
function MoneyInput({ value, onChange, readOnly }: { value: number; onChange?: (n: number) => void; readOnly?: boolean }) {
  const [focus, setFocus] = useState(false)
  const [raw, setRaw] = useState("")
  const shown = focus ? raw : value ? Math.round(value).toLocaleString("nl-NL") : ""
  return (
    <div className="relative">
      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-gray-400 font-sans pointer-events-none">€</span>
      <input
        type="text"
        inputMode="numeric"
        value={shown}
        placeholder="0"
        readOnly={readOnly}
        onFocus={() => { setRaw(value ? String(Math.round(value)) : ""); setFocus(true) }}
        onBlur={() => setFocus(false)}
        onChange={(e) => { const digits = e.target.value.replace(/[^\d]/g, ""); setRaw(digits); onChange?.(parseInt(digits, 10) || 0) }}
        className={`${FULL} pl-7 ${readOnly ? "bg-gray-50 text-gray-500" : ""}`}
      />
    </div>
  )
}

function NumberInput({ value, onChange, suffix, step }: { value: number; onChange: (n: number) => void; suffix: string; step?: string }) {
  return (
    <div className="relative">
      <input
        type="number"
        step={step}
        value={value || ""}
        placeholder="0"
        onChange={(e) => onChange(parseFloat(e.target.value) || 0)}
        className={`${FULL} pr-12`}
      />
      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400 font-sans pointer-events-none">{suffix}</span>
    </div>
  )
}

function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[] }) {
  return (
    <div className="inline-flex h-10 rounded-lg border border-gray-200 bg-gray-50 p-0.5 w-full">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={`flex-1 rounded-md text-sm font-sans transition-colors ${value === o.value ? "bg-white text-[#1E3A5F] shadow-sm font-medium" : "text-gray-500 hover:text-gray-700"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

function PartyRows({ parties, onChange, addLabel }: { parties: QuoteParty[]; onChange: (p: QuoteParty[]) => void; addLabel: string }) {
  const upd = (i: number, patch: Partial<QuoteParty>) => onChange(parties.map((p, j) => (j === i ? { ...p, ...patch } : p)))
  return (
    <div className="space-y-2">
      {parties.map((p, i) => (
        <div key={i} className="grid grid-cols-[112px_1fr_36px] gap-2 items-center">
          <Segmented value={p.type} onChange={(v) => upd(i, { type: v })} options={[{ value: "prive", label: "Privé" }, { value: "bv", label: "B.V." }]} />
          <div className="flex gap-2">
            {p.type === "prive" && (
              <select value={p.salut} onChange={(e) => upd(i, { salut: e.target.value as QuoteParty["salut"] })} className={`${INPUT} w-[112px] flex-none`}>
                <option value="de heer">de heer</option>
                <option value="mevrouw">mevrouw</option>
              </select>
            )}
            <input value={p.name} onChange={(e) => upd(i, { name: e.target.value })} placeholder={p.type === "bv" ? "Naam B.V." : "Voor- en achternaam"} className={`${INPUT} flex-1 min-w-0`} />
          </div>
          <button type="button" onClick={() => onChange(parties.filter((_, j) => j !== i))} title="Verwijderen" className="h-10 flex items-center justify-center text-gray-300 hover:text-red-500 transition-colors"><Trash2 size={15} /></button>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...parties, { type: "prive", salut: "de heer", name: "" }])} className={LINK}><Plus size={13} /> {addLabel}</button>
    </div>
  )
}

/* ---------- clipboard ---------- */

// Rich copy: one clipboard entry carrying both HTML and plain text.
async function copyRich(html: string, text: string): Promise<boolean> {
  try {
    if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) throw new Error("no rich clipboard")
    await navigator.clipboard.write([
      new ClipboardItem({
        "text/html": new Blob([html], { type: "text/html" }),
        "text/plain": new Blob([text], { type: "text/plain" }),
      }),
    ])
    return true
  } catch {
    // Selection-based fallback: still preserves the bold headings.
    try {
      const holder = document.createElement("div")
      holder.innerHTML = html
      holder.setAttribute("contenteditable", "true")
      holder.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0"
      document.body.appendChild(holder)
      const range = document.createRange()
      range.selectNodeContents(holder)
      const sel = window.getSelection()
      sel?.removeAllRanges()
      sel?.addRange(range)
      const ok = document.execCommand("copy")
      sel?.removeAllRanges()
      document.body.removeChild(holder)
      return ok
    } catch {
      return false
    }
  }
}

async function copyPlain(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    try {
      const ta = document.createElement("textarea")
      ta.value = text
      ta.style.cssText = "position:fixed;left:-9999px;top:0"
      document.body.appendChild(ta)
      ta.select()
      const ok = document.execCommand("copy")
      document.body.removeChild(ta)
      return ok
    } catch {
      return false
    }
  }
}

/* ---------- dialog ---------- */

// Everything that is persisted; compared as JSON to know whether there are
// unsaved changes.
function snapshot(d: QuoteData, text: string, textManual: boolean): string {
  return JSON.stringify({ d, text, textManual })
}

export default function QuoteDialog({ aanvraag, savedQuote, onSave, onDelete, onClose }: Props) {
  // Open with the saved quote when there is one, otherwise with the aanvraag
  // defaults. A saved quote is merged over the defaults so an older saved
  // shape still opens.
  const [d, setD] = useState<QuoteData>(() => savedQuoteToData(savedQuote, quoteDefaultsFromAanvraag(aanvraag, new Date())))
  const up = (patch: Partial<QuoteData>) => setD((prev) => ({ ...prev, ...patch }))

  const [editing, setEditing] = useState(false)
  const [stukInput, setStukInput] = useState("")

  // Auto-zekerheden until hand-edited (same pattern as the termsheet form).
  const autoZekerheden = useMemo(() => buildQuoteZekerheden(d), [d])
  useEffect(() => {
    if (!d.zekerhedenManual) setD((prev) => (prev.zekerhedenText === autoZekerheden ? prev : { ...prev, zekerhedenText: autoZekerheden }))
  }, [autoZekerheden, d.zekerhedenManual])

  // Same for the "op ..." part of the LTV sentence: follows the onderpanden
  // until typed over.
  const autoObjectAdres = useMemo(() => buildObjectAdres(d), [d])
  useEffect(() => {
    if (!d.objectAdresManual) setD((prev) => (prev.objectAdres === autoObjectAdres ? prev : { ...prev, objectAdres: autoObjectAdres }))
  }, [autoObjectAdres, d.objectAdresManual])

  const generated = useMemo(() => buildQuoteEmail(d), [d])
  const [text, setText] = useState(() => (savedQuote?.textManual && savedQuote.text ? savedQuote.text : generated))
  const [textManual, setTextManual] = useState(() => !!(savedQuote?.textManual && savedQuote.text))
  useEffect(() => { if (!textManual) setText(generated) }, [generated, textManual])

  // ---- saving ----
  const [lastSaved, setLastSaved] = useState<SavedQuote | null>(savedQuote ?? null)
  // The snapshot that matches what is stored; null = never saved.
  const [savedSnap, setSavedSnap] = useState<string | null>(() =>
    savedQuote ? snapshot(savedQuoteToData(savedQuote, quoteDefaultsFromAanvraag(aanvraag)), savedQuote.textManual && savedQuote.text ? savedQuote.text : generated, !!(savedQuote.textManual && savedQuote.text)) : null
  )
  const currentSnap = snapshot(d, text, textManual)
  const dirty = savedSnap !== currentSnap
  const [saving, setSaving] = useState(false)
  const [saveState, setSaveState] = useState<"idle" | "saved" | "failed">("idle")
  const [closeGuard, setCloseGuard] = useState(false)

  const save = async (): Promise<boolean> => {
    if (saving) return false
    setSaving(true)
    setSaveState("idle")
    try {
      const stored = await onSave({ data: d, text, textManual })
      if (!stored) { setSaveState("failed"); return false }
      setLastSaved(stored)
      setSavedSnap(currentSnap)
      setSaveState("saved")
      setTimeout(() => setSaveState("idle"), 2500)
      return true
    } finally {
      setSaving(false)
    }
  }

  // ---- removing the saved quote ----
  // Asked first in the footer, like closing with unsaved changes. Once it is
  // gone the dialog closes: the card shows "Quote-mail" again.
  const [deleteGuard, setDeleteGuard] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteFailed, setDeleteFailed] = useState(false)
  const remove = async () => {
    if (!onDelete || deleting) return
    setDeleting(true)
    setDeleteFailed(false)
    try {
      if (await onDelete()) onClose()
      else setDeleteFailed(true)
    } finally {
      setDeleting(false)
    }
  }

  // Closing with unsaved changes asks first; a plain click outside the panel
  // used to throw the whole form away silently.
  const requestClose = () => {
    if (deleting) return
    setDeleteGuard(false)
    if (dirty) setCloseGuard(true)
    else onClose()
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); requestClose() } }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dirty, deleting])

  // Copy as rich text so Outlook keeps the bold headings, with a plain-text
  // alternative in the same clipboard entry for editors that want it.
  const [copied, setCopied] = useState(false)
  const [copyFailed, setCopyFailed] = useState(false)
  const copy = async () => {
    const html = quoteTextToHtml(text)
    const ok = (await copyRich(html, text)) || (await copyPlain(text))
    setCopyFailed(!ok)
    setCopied(ok)
    setTimeout(() => { setCopied(false); setCopyFailed(false) }, ok ? 2000 : 4000)
    // The text that is copied is the quote that goes out, so it is saved with
    // it (Olivier, 2026-12-04). Before this a quote that was only copied was
    // not kept: the termsheet and the overview of loans then went by the
    // aanvraag instead of the quote. When saving fails the footer says so and
    // the text is on the clipboard all the same.
    if (ok && (dirty || !lastSaved)) void save()
  }

  const updObject = (i: number, patch: Partial<QuoteData["objects"][number]>) =>
    up({ objects: d.objects.map((o, j) => (j === i ? { ...o, ...patch } : o)) })
  const changeRank = (i: number, rank: string) => {
    const n = Math.max(HYPOTHEEK_RANKS.indexOf(rank), 0)
    const o = d.objects[i]
    updObject(i, { hypotheekRank: rank, priorLienholders: Array.from({ length: n }, (_, k) => o.priorLienholders[k] || { name: "", inschrijving: 0, currentOwed: 0 }) })
  }
  const addStuk = (s: string) => {
    const v = s.trim()
    if (!v || d.benodigdeStukken.includes(v)) return
    up({ benodigdeStukken: [...d.benodigdeStukken, v] })
  }

  const maandAuto = computeMaandbedrag(d)
  const maand = effectiveMaandbedrag(d)
  const admin = computeAdminkosten(d)
  const ltv = quoteLtv(d)
  const totaalWaarde = totalObjectWaarde(d)
  const ltvObjects = d.objects.filter((o) => o.address.trim() || o.waarde > 0)

  return (
    <div className="fixed inset-0 bg-black/30 z-50 flex items-center justify-center p-4" onClick={requestClose}>
      <div className="bg-white rounded-xl border border-gray-200 shadow-xl w-full max-w-[1400px] h-[92vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <div>
            <h3 className="font-serif text-xl text-[#1E3A5F]">Quote-mail</h3>
            <p className="text-sm text-gray-400 font-sans mt-0.5">
              Vul links de condities in; rechts staat de e-mail klaar om te kopiëren.
              {lastSaved && (
                <span className="text-gray-500"> · Laatst opgeslagen op {fmtSavedAt(lastSaved.savedAt)} door {shortUser(lastSaved.savedBy)}</span>
              )}
              {dirty && <span className="text-amber-600"> · niet-opgeslagen wijzigingen</span>}
            </p>
          </div>
          <button onClick={requestClose} className="p-2 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors"><X size={18} /></button>
        </div>

        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[560px_1fr]">
          {/* ===== FORM ===== */}
          <div className="overflow-y-auto bg-gray-50/70 px-6 py-5 space-y-4 border-r border-gray-100">

            <Section n={1} title="Ontvanger en partijen">
              <div className="grid grid-cols-[1fr_auto] gap-4 items-end">
                <Field label="Voornaam ontvanger">
                  <input value={d.recipientFirstName} onChange={(e) => up({ recipientFirstName: e.target.value })} placeholder="Bijv. Mark" className={FULL} />
                </Field>
                <div className="pb-2.5"><Toggle checked={d.includeGreeting} onChange={(v) => up({ includeGreeting: v })} label="Aanhef en afsluiting" /></div>
              </div>

              <Field label="Geldnemer(s)"><PartyRows parties={d.geldnemers} onChange={(p) => up({ geldnemers: p })} addLabel="Geldnemer toevoegen" /></Field>

              <div className="pt-1 border-t border-gray-100">
                <div className="pt-3">
                  <Toggle checked={d.hypotheekgeverAfwijkend} onChange={(v) => up({ hypotheekgeverAfwijkend: v, hypotheekgevers: v && !d.hypotheekgevers.length ? [{ type: "prive", salut: "de heer", name: "" }] : d.hypotheekgevers })} label="Eigenaar van het pand is niet de geldnemer" />
                </div>
                {d.hypotheekgeverAfwijkend && (
                  <div className="mt-3">
                    <Field label="Hypotheekgever(s) — eigenaar van het onderpand"><PartyRows parties={d.hypotheekgevers} onChange={(p) => up({ hypotheekgevers: p })} addLabel="Hypotheekgever toevoegen" /></Field>
                  </div>
                )}
              </div>
            </Section>

            <Section n={2} title="Lening">
              <div className="grid grid-cols-2 gap-4">
                <Field label="Leenbedrag"><MoneyInput value={d.loanAmount} onChange={(n) => up({ loanAmount: n })} /></Field>
                <Field label="Aflossingsvorm" className="col-span-2">
                  <Segmented value={d.aflossingsvorm} onChange={(v) => up({ aflossingsvorm: v })} options={[{ value: "aflossingsvrij", label: "Aflossingsvrij" }, { value: "annuïtair", label: "Annuïtair" }, { value: "lineair", label: "Lineair" }]} />
                </Field>
                <Field label="Looptijd"><NumberInput value={d.looptijdMaanden} onChange={(n) => up({ looptijdMaanden: n })} suffix="maanden" /></Field>
                <Field label="Rente per jaar"><NumberInput value={d.rentePct} onChange={(n) => up({ rentePct: n })} suffix="%" step="0.01" /></Field>
                <Field label="Rentedepot"><MoneyInput value={d.rentedepot} onChange={(n) => up({ rentedepot: n })} /></Field>
                <Field label="Bouwdepot"><MoneyInput value={d.bouwdepot} onChange={(n) => up({ bouwdepot: n })} /></Field>
                {d.aflossingsvorm !== "aflossingsvrij" && (
                  <Field label="Berekening op basis van"><NumberInput value={d.berekeningJaren} onChange={(n) => up({ berekeningJaren: n })} suffix="jaar" /></Field>
                )}
              </div>
              <div>
                <Toggle checked={d.showLtv} onChange={(v) => up({ showLtv: v })} label="Waarde en LTV vermelden" />
                {d.showLtv && (
                  <div className="mt-3 space-y-3">
                    {/* One row per onderpand: the LTV covers them all together. Addresses are edited in step 5. */}
                    {d.objects.length === 0 && (
                      <p className="text-xs text-gray-400 font-sans">Nog geen onderpand. Voeg er een toe bij stap 5; de waarde vul je hier in.</p>
                    )}
                    {d.objects.map((o, i) => (
                      <div key={i} className="grid grid-cols-[140px_1fr_150px] gap-2 items-end">
                        <Field label={i === 0 ? "Soort" : ""}>
                          <select value={OBJECT_NOUNS.includes(o.noun as (typeof OBJECT_NOUNS)[number]) ? o.noun : "het object"} onChange={(e) => updObject(i, { noun: e.target.value })} className={FULL}>
                            {OBJECT_NOUNS.map((n) => <option key={n} value={n}>{n}</option>)}
                          </select>
                        </Field>
                        <Field label={i === 0 ? "Onderpand (adres via stap 5)" : ""}>
                          <div className={`${FULL} flex items-center bg-gray-50 text-gray-600 truncate`} title={o.address}>{o.address.trim() || <span className="text-gray-400">Onderpand {i + 1}, nog geen adres</span>}</div>
                        </Field>
                        <Field label={i === 0 ? "Waarde" : ""}><MoneyInput value={o.waarde} onChange={(n) => updObject(i, { waarde: n })} /></Field>
                      </div>
                    ))}
                    {d.objects.length > 0 && (
                      <div className={`rounded-lg border px-3 py-2.5 text-xs font-sans flex items-center justify-between gap-3 ${ltv && ltv.pct !== null && ltv.pct > 100 ? "border-amber-300 bg-amber-50 text-amber-800" : "border-gray-200 bg-gray-50 text-gray-600"}`}>
                        <span>
                          {ltvObjects.length > 1 ? "Totale waarde" : "Waarde"} <strong className="text-gray-800">{totaalWaarde > 0 ? fmtEuro(totaalWaarde) : "-"}</strong>
                          {ltvObjects.length > 1 && totaalWaarde > 0 && <span className="text-gray-400"> ({ltvObjects.map((o) => fmtEuro(o.waarde)).join(" + ")})</span>}
                        </span>
                        <span>
                          LTV <strong className="text-gray-800">{ltv && ltv.pct !== null ? `circa ${Math.round(ltv.pct)}%` : "-"}</strong>
                          {ltv && ltv.voorgaand > 0 && <span className="text-gray-400"> incl. voorgaande hypotheek {fmtEuro(ltv.voorgaand)}</span>}
                          {ltv && ltv.pct !== null && ltv.pct > 100 && <span> · boven 100%</span>}
                        </span>
                      </div>
                    )}
                    <div>
                      <Field label={d.objectAdresManual ? "Omschrijving in de zin (handmatig)" : "Omschrijving in de zin (automatisch)"}>
                        <input value={effectiveObjectAdres(d)} onChange={(e) => up({ objectAdres: e.target.value, objectAdresManual: true })} placeholder="de woning aan de Molenstraat 20, 3252 BE Goedereede" className={FULL} />
                      </Field>
                      {d.objectAdresManual && (
                        <button type="button" onClick={() => up({ objectAdresManual: false, objectAdres: autoObjectAdres })} className={`${LINK} mt-1.5`}><RotateCcw size={12} /> Terug naar automatische omschrijving</button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </Section>

            <Section n={3} title="Maandbedrag" hint="Berekend uit leenbedrag, rente en aflossingsvorm. Administratiekosten zijn 0,07% van de hoofdsom.">
              <div className="grid grid-cols-3 gap-3">
                {[
                  { label: d.aflossingsvorm === "aflossingsvrij" ? "Rente p/m" : "Rente + aflossing p/m", value: maand },
                  { label: "Administratiekosten p/m", value: admin },
                  { label: "Totaal p/m", value: maand + admin, strong: true },
                ].map((t) => (
                  <div key={t.label} className={`rounded-lg border px-3 py-2.5 ${t.strong ? "border-[#1E3A5F]/30 bg-[#1E3A5F]/5" : "border-gray-200 bg-gray-50"}`}>
                    <div className="text-[11px] text-gray-500 font-sans">{t.label}</div>
                    <div className={`text-sm font-sans mt-0.5 ${t.strong ? "font-semibold text-[#1E3A5F]" : "text-gray-800"}`}>{fmtMoney(t.value)}</div>
                  </div>
                ))}
              </div>
              {d.maandbedragManual ? (
                <div className="grid grid-cols-[1fr_auto] gap-3 items-end">
                  <Field label="Handmatig maandbedrag (excl. administratiekosten)">
                    <NumberInput value={d.maandbedrag} onChange={(n) => up({ maandbedrag: n })} suffix="€ p/m" step="0.01" />
                  </Field>
                  <button type="button" onClick={() => up({ maandbedragManual: false })} className={`${LINK} pb-3`}><RotateCcw size={12} /> Terug naar berekend ({fmtMoney(maandAuto)})</button>
                </div>
              ) : (
                <button type="button" onClick={() => up({ maandbedragManual: true, maandbedrag: Math.round(maandAuto) })} className={LINK}>Maandbedrag handmatig aanpassen</button>
              )}
            </Section>

            <Section n={4} title="Kosten">
              <div className="grid grid-cols-3 gap-4">
                <Field label="Behandelingskosten"><MoneyInput value={d.behandelingskosten} onChange={(n) => up({ behandelingskosten: n })} /></Field>
                <Field label="Waarvan opstartkosten"><MoneyInput value={d.opstartkosten} onChange={(n) => up({ opstartkosten: n })} /></Field>
                <Field label="Annuleringskosten"><MoneyInput value={d.annuleringskosten} onChange={(n) => up({ annuleringskosten: n })} /></Field>
              </div>
              <div>
                <Toggle checked={d.bereidstelling} onChange={(v) => up({ bereidstelling: v })} label="Bereidstellingsprovisie opnemen" />
                {d.bereidstelling && (
                  <div className="grid grid-cols-2 gap-4 mt-3">
                    <Field label="Provisie per maand"><NumberInput value={d.bereidstellingPct} onChange={(n) => up({ bereidstellingPct: n })} suffix="%" step="0.01" /></Field>
                    <Field label="Maximale periode"><NumberInput value={d.bereidstellingMaxMaanden} onChange={(n) => up({ bereidstellingMaxMaanden: n })} suffix="maanden" /></Field>
                  </div>
                )}
              </div>
            </Section>

            <Section n={5} title="Onderpanden en zekerheden" hint="Adres en recht van hypotheek per onderpand. De waarde per onderpand staat bij stap 2 (LTV).">
              <div className="space-y-3">
                {d.objects.map((o, i) => (
                  <div key={i} className="rounded-lg border border-gray-200 p-3 space-y-3">
                    <div className="grid grid-cols-[1fr_150px_36px] gap-2 items-end">
                      <Field label={`Onderpand ${i + 1}`}><input value={o.address} onChange={(e) => updObject(i, { address: e.target.value })} placeholder="Herenstraat 34, 2312 AA Leiden" className={FULL} /></Field>
                      <Field label="Recht van hypotheek">
                        <select value={o.hypotheekRank} onChange={(e) => changeRank(i, e.target.value)} className={FULL}>
                          {HYPOTHEEK_RANKS.map((r) => <option key={r} value={r}>{RANK_LABELS[r]} recht</option>)}
                        </select>
                      </Field>
                      <button type="button" onClick={() => up({ objects: d.objects.filter((_, j) => j !== i) })} title="Verwijderen" className="h-10 flex items-center justify-center text-gray-300 hover:text-red-500 transition-colors"><Trash2 size={15} /></button>
                    </div>
                    {o.priorLienholders.map((pl, k) => (
                      <div key={k} className="grid grid-cols-[1fr_130px_130px] gap-2 items-end">
                        <Field label={`Bestaand ${RANK_LABELS[`${k + 1}e`]} recht — hypotheekhouder`}><input value={pl.name} placeholder="Bijv. ING Bank N.V." onChange={(e) => updObject(i, { priorLienholders: o.priorLienholders.map((x, m) => m === k ? { ...x, name: e.target.value } : x) })} className={FULL} /></Field>
                        <Field label="Inschrijving"><MoneyInput value={pl.inschrijving} onChange={(n) => updObject(i, { priorLienholders: o.priorLienholders.map((x, m) => m === k ? { ...x, inschrijving: n } : x) })} /></Field>
                        <Field label="Actuele hoofdsom"><MoneyInput value={pl.currentOwed} onChange={(n) => updObject(i, { priorLienholders: o.priorLienholders.map((x, m) => m === k ? { ...x, currentOwed: n } : x) })} /></Field>
                      </div>
                    ))}
                  </div>
                ))}
                <button type="button" onClick={() => up({ objects: [...d.objects, newQuoteObject()] })} className={LINK}><Plus size={13} /> Onderpand toevoegen</button>
              </div>
              <Field label={d.zekerhedenManual ? "Tekst zekerheden (handmatig)" : "Tekst zekerheden (automatisch)"}>
                <textarea value={d.zekerhedenText} onChange={(e) => up({ zekerhedenText: e.target.value, zekerhedenManual: true })} rows={4} className={`${FULL} h-auto py-2 leading-relaxed`} />
              </Field>
              {d.zekerhedenManual && (
                <button type="button" onClick={() => up({ zekerhedenManual: false, zekerhedenText: autoZekerheden })} className={LINK}><RotateCcw size={12} /> Terug naar automatische tekst</button>
              )}
            </Section>

            <Section n={6} title="Benodigde stukken" hint={`Leeg laten geeft "${QUOTE_TEXT.benodigdeStukken}". Anders verschijnen de stukken als opsomming.`}>
              {d.benodigdeStukken.length > 0 && (
                <ul className="space-y-1.5">
                  {d.benodigdeStukken.map((s, i) => (
                    <li key={i} className="flex items-center gap-2 text-sm font-sans text-gray-800">
                      <span className="text-gray-400">•</span>
                      <span className="flex-1">{s}</span>
                      <button type="button" onClick={() => up({ benodigdeStukken: d.benodigdeStukken.filter((_, j) => j !== i) })} className="text-gray-300 hover:text-red-500 transition-colors"><X size={14} /></button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex gap-2">
                <input
                  value={stukInput}
                  onChange={(e) => setStukInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addStuk(stukInput); setStukInput("") } }}
                  placeholder="Stuk toevoegen en Enter"
                  className={FULL}
                />
                <button type="button" onClick={() => { addStuk(stukInput); setStukInput("") }} className="h-10 px-3 rounded-lg border border-gray-200 text-sm font-sans hover:bg-gray-50 flex-none inline-flex items-center gap-1"><Plus size={13} /> Toevoegen</button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {QUOTE_TEXT.stukkenSuggesties.filter((s) => !d.benodigdeStukken.includes(s)).map((s) => (
                  <button key={s} type="button" onClick={() => addStuk(s)} className="px-2.5 py-1 rounded-full border border-gray-200 bg-white text-xs font-sans text-gray-600 hover:border-[#1E3A5F] hover:text-[#1E3A5F] transition-colors">+ {s}</button>
                ))}
              </div>
            </Section>

            <Section n={7} title="Geldigheid" hint={`Een nieuwe quote is standaard ${QUOTE_GELDIG_DAGEN} dagen geldig. Leeg laten laat de regel uit de mail.`}>
              <div className="flex flex-wrap items-end gap-4">
                <Field label="Geldig tot en met">
                  <input type="date" value={d.geldigTot} onChange={(e) => up({ geldigTot: e.target.value })} className={`${FULL} w-48`} />
                </Field>
                {d.geldigTot && (
                  <div className="pb-2.5"><button type="button" onClick={() => up({ geldigTot: "" })} className={LINK}><X size={12} /> Geen vervaldatum</button></div>
                )}
              </div>
            </Section>
          </div>

          {/* ===== PREVIEW ===== */}
          <div className="flex flex-col min-h-0 px-6 py-5">
            <div className="flex items-center justify-between mb-2 h-6">
              <span className="text-xs font-medium text-gray-500 font-sans">
                E-mailtekst{textManual && <span className="text-amber-600 font-normal"> · handmatig bewerkt, volgt de velden niet meer</span>}
              </span>
              <div className="flex items-center gap-4">
                {textManual && (
                  <button type="button" onClick={() => { setTextManual(false); setText(generated) }} className={LINK}><RotateCcw size={12} /> Opnieuw genereren uit velden</button>
                )}
                <button type="button" onClick={() => setEditing((v) => !v)} className={LINK}>
                  {editing ? <><Check size={12} /> Klaar met bewerken</> : <><Pencil size={12} /> Tekst bewerken</>}
                </button>
              </div>
            </div>
            {editing ? (
              <textarea
                value={text}
                autoFocus
                onChange={(e) => { setText(e.target.value); setTextManual(true) }}
                spellCheck={false}
                className="flex-1 min-h-0 w-full border border-gray-200 rounded-lg px-5 py-4 text-[13px] leading-relaxed font-sans text-gray-800 focus:outline-none focus:border-[#1E3A5F] resize-none whitespace-pre-wrap"
              />
            ) : (
              <div
                className="flex-1 min-h-0 w-full overflow-y-auto border border-gray-200 rounded-lg px-5 py-4 text-[13px] leading-relaxed font-sans text-gray-800 bg-white [&_strong]:font-semibold [&_strong]:text-[#1E3A5F]"
                dangerouslySetInnerHTML={{ __html: quoteTextToHtml(text) }}
              />
            )}
            <p className="text-[11px] text-gray-400 font-sans mt-2">
              De kopjes worden vetgedrukt meegekopieerd; plakken in Outlook behoudt de opmaak.
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-t border-gray-100">
          <div className="text-xs font-sans min-h-[1rem]">
            {deleteGuard ? (
              <span className="inline-flex items-center gap-3 text-red-700">
                <AlertTriangle size={14} className="flex-none" />
                <span>{deleteFailed ? "Verwijderen mislukt. Probeer het opnieuw." : "Deze opgeslagen quote-mail verwijderen? Dat kan niet ongedaan worden gemaakt."}</span>
                <button type="button" onClick={remove} disabled={deleting} className="flex-none whitespace-nowrap font-medium underline hover:no-underline disabled:opacity-50">{deleting ? "Verwijderen..." : "Ja, verwijderen"}</button>
                <button type="button" onClick={() => { setDeleteGuard(false); setDeleteFailed(false) }} disabled={deleting} className="flex-none text-gray-500 hover:text-gray-700 disabled:opacity-50">Annuleren</button>
              </span>
            ) : closeGuard ? (
              <span className="inline-flex items-center gap-3 text-amber-700">
                <AlertTriangle size={14} className="flex-none" />
                <span>Je hebt niet-opgeslagen wijzigingen.</span>
                <button type="button" onClick={async () => { if (await save()) onClose() }} disabled={saving} className="font-medium underline hover:no-underline disabled:opacity-50">Opslaan en sluiten</button>
                <button type="button" onClick={onClose} className="font-medium underline hover:no-underline text-gray-600">Sluiten zonder opslaan</button>
                <button type="button" onClick={() => setCloseGuard(false)} className="text-gray-500 hover:text-gray-700">Annuleren</button>
              </span>
            ) : saveState === "failed" ? (
              <span className="text-red-600 inline-flex items-center gap-1.5"><AlertTriangle size={13} /> Opslaan mislukt. Probeer het opnieuw.</span>
            ) : lastSaved && !dirty ? (
              <span className="text-gray-400">Opgeslagen op de aanvraag; opnieuw openen laadt deze versie.</span>
            ) : (
              <span className="text-gray-400">Niet opgeslagen. Sluiten zonder opslaan gooit de ingevulde condities weg.</span>
            )}
          </div>
          <div className="flex gap-2 flex-none">
            {onDelete && lastSaved && !deleteGuard && !closeGuard && (
              <button
                onClick={() => { setCloseGuard(false); setDeleteFailed(false); setDeleteGuard(true) }}
                disabled={deleting || saving}
                className="px-4 py-2.5 text-sm font-medium font-sans border border-gray-200 text-gray-500 rounded-lg hover:border-red-300 hover:text-red-600 transition-colors inline-flex items-center gap-2 disabled:opacity-50"
              >
                <Trash2 size={14} /> Verwijderen
              </button>
            )}
            <button onClick={requestClose} className="px-4 py-2.5 text-sm font-medium font-sans border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors">Sluiten</button>
            <button
              onClick={save}
              disabled={saving || (!dirty && !!lastSaved)}
              className={`px-4 py-2.5 text-sm font-medium font-sans rounded-lg border transition-colors inline-flex items-center gap-2 ${saveState === "saved" ? "border-green-600 text-green-700 bg-green-50" : "border-[#1E3A5F] text-[#1E3A5F] hover:bg-[#1E3A5F]/5"} disabled:opacity-50 disabled:hover:bg-transparent`}
            >
              {saving ? <>Opslaan...</> : saveState === "saved" ? <><Check size={14} /> Opgeslagen</> : <><Save size={14} /> Opslaan</>}
            </button>
            <button onClick={copy} className={`px-5 py-2.5 text-sm font-medium font-sans text-white rounded-lg transition-colors inline-flex items-center gap-2 ${copyFailed ? "bg-red-600 hover:bg-red-700" : "bg-[#1E3A5F] hover:bg-[#2a4d7a]"}`}>
              {copied ? <><Check size={14} /> Gekopieerd</> : copyFailed ? <><AlertTriangle size={14} /> Kopiëren mislukt</> : <><Copy size={14} /> Kopieer e-mailtekst</>}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
