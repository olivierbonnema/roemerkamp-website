"use client"

import { useState, useRef, useCallback, useEffect, useLayoutEffect, useMemo } from "react"
import { useAuth } from "@/contexts/auth-context"
import { useRouter, useSearchParams } from "next/navigation"
import { Download, Save, ArrowLeft, Eye } from "lucide-react"
import TermsheetForm, { type TermsheetFormHandle } from "@/components/admin/termsheet-form"
import PitchForm, { type PitchFormHandle } from "@/components/admin/pitch-form"
import { generateTermsheet } from "@/lib/generators/termsheet-generator"
import { generatePitch } from "@/lib/generators/pitch-generator"
import DocxPreviewModal from "@/components/admin/docx-preview-modal"
import Link from "next/link"
import { useAutosave } from "@/lib/use-autosave"
import { AutosaveRegel, KEEPALIVE_MAX } from "@/components/admin/autosave-regel"
import { PrefillVerslag } from "@/components/admin/prefill-verslag"
import type { Leesverslag } from "@/lib/dossier-lezen"

// A new document that saved itself is remembered in this tab, so loading the
// page again (the wrong key, the button of the browser) opens the saved
// document instead of an empty form. See the effect in the page.
const NIEUW_BEWAARD = "doc-nieuw-bewaard"
const NIEUW_BEWAARD_MAX_MS = 12 * 60 * 60 * 1000

export default function NieuwDocumentPage() {
  const { user } = useAuth()
  const router = useRouter()
  const searchParams = useSearchParams()
  const docType = searchParams.get("type") === "pitch" ? "pitch" : "termsheet"
  const isPrefill = searchParams.get("prefill") === "1"

  const prefillData = useMemo(() => {
    if (!isPrefill) return undefined
    try {
      const raw = sessionStorage.getItem("doc-prefill")
      if (raw) {
        sessionStorage.removeItem("doc-prefill")
        return JSON.parse(raw)
      }
    } catch {
      // ignore
    }
    return undefined
  }, [isPrefill])

  // Where the pre-fill came from: when the aanvraag had a saved quote, the
  // extract route laid it over the pre-fill and says so here (banner below).
  const prefillSource = useMemo<PrefillSource | null>(() => {
    if (!isPrefill) return null
    try {
      const raw = sessionStorage.getItem("doc-prefill-source")
      if (raw) {
        sessionStorage.removeItem("doc-prefill-source")
        return JSON.parse(raw) as PrefillSource
      }
    } catch {
      // ignore
    }
    return null
  }, [isPrefill])

  // Link a prefilled document back to its source aanvraag (enables "Maak pitch" later).
  const prefillAanvraagId = useMemo(() => {
    if (!isPrefill) return null
    try {
      const v = sessionStorage.getItem("doc-aanvraagId")
      if (v) {
        sessionStorage.removeItem("doc-aanvraagId")
        return v
      }
    } catch {
      // ignore
    }
    return null
  }, [isPrefill])

  // The id this document gets when it is saved, by itself or with the button:
  // one id, so the two never make two documents.
  const docId = useRef("")
  if (!docId.current) docId.current = crypto.randomUUID()
  const [terugNaarBewaard, setTerugNaarBewaard] = useState(false)

  const [saving, setSaving] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [showPreview, setShowPreview] = useState(false)
  const [settings, setSettings] = useState<Record<string, string>>({})
  const [settingsLoaded, setSettingsLoaded] = useState(false)

  const termsheetRef = useRef<TermsheetFormHandle>(null)
  const pitchRef = useRef<PitchFormHandle>(null)

  const loadSettings = useCallback(async () => {
    if (settingsLoaded || !user) return
    try {
      const token = await user.getIdToken()
      const res = await fetch("/api/admin/settings", { headers: { Authorization: `Bearer ${token}` } })
      if (res.ok) {
        const data = await res.json()
        setSettings(data.settings || {})
      }
    } catch {
      // silent
    }
    setSettingsLoaded(true)
  }, [user, settingsLoaded])

  if (!settingsLoaded && user) loadSettings()

  const getFormData = () => {
    if (docType === "termsheet") return termsheetRef.current?.getData()
    return pitchRef.current?.getData()
  }

  // The form saves by itself, a second after the first change (lib/autosave.ts).
  // That first save makes the document; from then on it is in the list of
  // documents, also when this page is left without the button Opslaan.
  const autosave = useAutosave<unknown>({
    actief: settingsLoaded && !terugNaarBewaard,
    lees: getFormData,
    bewaar: async (formData, { laatste }) => {
      if (!user) return false
      const token = await user.getIdToken()
      const body = JSON.stringify({ id: docId.current, type: docType, name: deriveDocName(docType, formData), data: formData, status: "concept", auto: true, ...(prefillAanvraagId ? { aanvraagId: prefillAanvraagId } : {}) })
      const res = await fetch("/api/admin/documents", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body,
        keepalive: laatste && body.length < KEEPALIVE_MAX,
      })
      // Not when the page is being left: the note is for a reload of this page.
      if (res.ok && !laatste) {
        try { sessionStorage.setItem(NIEUW_BEWAARD, JSON.stringify({ id: docId.current, type: docType, op: Date.now() })) } catch { /* the document is saved all the same */ }
      }
      return res.ok
    },
  })

  // This page was loaded again in the same tab after the new document had
  // saved itself: open that document. Only when the browser loaded this very
  // address (a reload), not when a colleague starts a new document from
  // another page of Beheer.
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(NIEUW_BEWAARD)
      if (!raw) return
      const bewaard = JSON.parse(raw) as { id?: unknown; type?: unknown; op?: unknown }
      const geladen = (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined)?.name
      const vers = typeof bewaard.op === "number" && Date.now() - bewaard.op < NIEUW_BEWAARD_MAX_MS
      if (typeof bewaard.id === "string" && /^[0-9a-f-]{36}$/.test(bewaard.id) && bewaard.type === docType && vers && geladen === window.location.href && !prefillData) {
        sessionStorage.removeItem(NIEUW_BEWAARD)
        setTerugNaarBewaard(true)
        router.replace(`/admin/documenten/${bewaard.id}`)
      }
    } catch {
      // an empty form is what there was before
    }
    // Once, when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Another page of Beheer is opened: the note is not needed any more. A
  // reload does not come here, which is why the note is still there after it.
  useLayoutEffect(() => () => { try { sessionStorage.removeItem(NIEUW_BEWAARD) } catch { /* nothing to remove */ } }, [])

  const handleSave = async () => {
    if (!user) return
    setSaving(true)
    try {
      const formData = getFormData()
      const name = deriveDocName(docType, formData)
      const token = await user.getIdToken()
      const res = await fetch("/api/admin/documents", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ id: docId.current, type: docType, name, data: formData, status: "concept", ...(prefillAanvraagId ? { aanvraagId: prefillAanvraagId } : {}) }),
      })
      if (res.ok) {
        autosave.opgeslagen()
        const result = await res.json()
        router.push(`/admin/documenten/${result.id}`)
      } else {
        alert("Opslaan mislukt.")
      }
    } catch {
      alert("Opslaan mislukt.")
    } finally {
      setSaving(false)
    }
  }

  const handleGenerate = async () => {
    setGenerating(true)
    try {
      const formData = getFormData()
      if (!formData) { alert("Vul eerst het formulier in."); return }

      let blob: Blob
      if (docType === "termsheet") {
        blob = await generateTermsheet(formData as Parameters<typeof generateTermsheet>[0], {
          logoDataUrl: settings.logoDataUrl,
          advisorName: settings.advisorName,
          companyName: settings.companyName,
        })
      } else {
        blob = await generatePitch(formData as Parameters<typeof generatePitch>[0], {
          logoDataUrl: settings.logoDataUrl,
          companyName: settings.companyName,
        })
      }

      const name = deriveDocName(docType, formData)
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = `${name}.docx`
      a.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      alert("Genereren mislukt: " + (err instanceof Error ? err.message : "onbekende fout"))
    } finally {
      setGenerating(false)
    }
  }

  const handleSaveAndGenerate = async () => {
    await handleSave()
    await handleGenerate()
  }

  const handlePreview = () => {
    const formData = getFormData()
    if (!formData) { alert("Vul eerst het formulier in."); return }
    setShowPreview(true)
  }

  const isTermsheet = docType === "termsheet"

  return (
    <div className="px-8 py-8">
      {/* Header with actions */}
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-4">
          <Link
            href="/admin/documenten"
            className="p-2 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors"
          >
            <ArrowLeft size={18} />
          </Link>
          <div>
            <h1 className="font-serif text-2xl text-[#1E3A5F]">
              {isTermsheet ? "Nieuwe termsheet" : "Nieuwe pitch"}
            </h1>
            <p className="text-sm text-gray-400 font-sans mt-0.5">
              {isTermsheet ? "Leningsvoorwaarden en condities" : "Investeerderspresentatie"}
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <button
            onClick={handleSave}
            disabled={saving}
            className="flex items-center gap-2 px-4 py-2.5 border border-gray-200 bg-white rounded-lg text-sm font-medium hover:bg-gray-50 disabled:opacity-50 transition-colors"
          >
            <Save size={14} />
            {saving ? "Opslaan..." : "Opslaan"}
          </button>
          <button
            onClick={handlePreview}
            className="hidden items-center gap-2 px-4 py-2.5 border border-gray-200 bg-white rounded-lg text-sm font-medium hover:bg-gray-50 transition-colors"
          >
            <Eye size={14} />
            Preview
          </button>
          <button
            onClick={handleGenerate}
            disabled={generating}
            className="flex items-center gap-2 px-4 py-2.5 border border-gray-200 bg-white rounded-lg text-sm font-medium hover:bg-gray-50 disabled:opacity-50 transition-colors"
          >
            <Download size={14} />
            {generating ? "Genereren..." : "Download .docx"}
          </button>
          <button
            onClick={handleSaveAndGenerate}
            disabled={saving || generating}
            className={`flex items-center gap-2 px-4 py-2.5 text-white rounded-lg text-sm font-medium disabled:opacity-50 transition-colors ${
              isTermsheet
                ? "bg-[#1E3A5F] hover:bg-[#2a4d7a]"
                : "bg-[#311E86] hover:bg-[#26175e]"
            }`}
          >
            Opslaan & download
          </button>
        </div>
      </div>

      {prefillData && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-3 mb-5 space-y-1">
          <PrefillVerslag lezen={prefillSource?.lezen} />
          {prefillSource?.fromQuote && (
            <p className="text-emerald-800 text-sm font-sans">
              <strong>Condities overgenomen uit de opgeslagen quote</strong>
              {prefillSource.fromQuote.savedAt ? ` van ${fmtDateTime(prefillSource.fromQuote.savedAt)}` : ""}
              {prefillSource.fromQuote.savedBy ? ` door ${prefillSource.fromQuote.savedBy.split("@")[0]}` : ""}
              {prefillSource.fromQuote.summary ? ` (${prefillSource.fromQuote.summary})` : ""}
              {prefillSource.fromQuote.applied?.length ? `: ${prefillSource.fromQuote.applied.join(", ")}.` : "."}
            </p>
          )}
          {prefillSource?.fromQuote?.notTransferred?.length ? (
            <p className="text-amber-700 text-sm font-sans">
              Let op: {prefillSource.fromQuote.notTransferred.join(" ")}
            </p>
          ) : null}
        </div>
      )}

      <AutosaveRegel status={autosave.status} nieuw extra="Het document staat bij Documenten" />

      {/* Form */}
      <div className="bg-white rounded-xl border border-gray-200 p-5" {...autosave.vangAanraking}>
        {docType === "termsheet" ? (
          <TermsheetForm ref={termsheetRef} initialData={prefillData} settings={settings} />
        ) : (
          <PitchForm ref={pitchRef} initialData={prefillData} settings={settings} />
        )}
      </div>

      {/* Preview modal */}
      {showPreview && (
        <DocxPreviewModal
          docType={docType as "termsheet" | "pitch"}
          formData={getFormData() as Record<string, unknown>}
          settings={settings}
          fileName={`${deriveDocName(docType, getFormData())}.docx`}
          onClose={() => setShowPreview(false)}
          onDownload={() => {
            handleGenerate()
            setShowPreview(false)
          }}
        />
      )}
    </div>
  )
}

interface PrefillSource {
  // What the pre-fill read of the dossier (lib/dossier-lezen.ts).
  lezen?: Leesverslag
  fromQuote?: {
    savedAt?: string
    savedBy?: string
    summary?: string
    applied?: string[]
    notTransferred?: string[]
  } | null
}

function fmtDateTime(iso: string): string {
  const d = new Date(iso)
  if (isNaN(d.getTime())) return ""
  return d.toLocaleString("nl-NL", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
}

function deriveDocName(type: string, data: unknown): string {
  const prefix = type === "termsheet" ? "Termsheet" : "Pitch"
  if (!data || typeof data !== "object") return prefix
  const d = data as Record<string, unknown>
  // Termsheet bewaart "borrowers", pitch bewaart "geldnemers".
  const parties = (type === "termsheet" ? d.borrowers : d.geldnemers) as { name?: string }[] | undefined
  const name = parties?.[0]?.name || ""
  return name ? `${prefix} - ${name}` : prefix
}
