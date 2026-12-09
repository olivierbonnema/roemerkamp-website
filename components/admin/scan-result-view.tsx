// Shared presentation of a reputation/background-check result.
// Used by both the enquiry detail (admin-aanvragen) and the Checks tab (admin-checks).

import { sanctieUitkomst } from "@/lib/register-tekst"

export interface ScanResult {
  scanStatus: string
  killSignal: boolean
  /** Made from the registers alone: the search on the internet by the AI was off (lib/register-rapport.ts). */
  zonderAi?: boolean
  adverseHits: number
  overallAssessment: string
  topFindings: { severity: string; summary: string; source: string }[]
  detailedFindings: { severity: string; category: string; subjectMatched: string; matchConfidence: string; facts: string; sourceUrl: string; sourceOutlet: string; sourceDate: string; paywalled: boolean }[]
  cleanProfile: string
  searchAuditTrail: { query: string; tier: string; hitsReviewed: number; usefulHits: number }[]
  gapsAndManualChecks: string[]
  sanctionsScreening?: { performed?: boolean; checkedAt?: string; candidates?: number; hasSanctionTopic?: boolean; hasPepTopic?: boolean; hasRcaTopic?: boolean; hasWantedTopic?: boolean; hasRegulatoryTopic?: boolean }
  curateleCheck?: { performed?: boolean; checkedAt?: string; treffers?: number; actieveRegistratie?: boolean }
  insolventieCheck?: { performed?: boolean; checkedAt?: string; publicaties?: number; actieveInsolventie?: boolean }
}

// Which registers were queried automatically, as opposed to found through a web
// search. Without this the reader cannot tell an authoritative register answer
// from something the model happened to read on a website.
function RegisterStatus({ result }: { result: ScanResult }) {
  const rows: { naam: string; uitkomst: string; geraakt: boolean }[] = []

  const s = result.sanctionsScreening
  if (s?.performed) {
    const uit = sanctieUitkomst(s)
    rows.push({ naam: "Sanctie- en PEP-lijsten (OpenSanctions)", uitkomst: uit.tekst, geraakt: uit.geraakt })
  }

  const c = result.curateleCheck
  if (c?.performed) {
    rows.push({
      naam: "Centraal Curatele- en Bewindregister",
      uitkomst: c.actieveRegistratie
        ? "lopende registratie gevonden"
        : c.treffers
          ? `${c.treffers} treffer(s), geen lopende registratie op naam en geboortedatum`
          : "geen registratie",
      geraakt: !!c.actieveRegistratie,
    })
  }

  const i = result.insolventieCheck
  if (i?.performed) {
    rows.push({
      naam: "Centraal Insolventieregister",
      uitkomst: i.actieveInsolventie
        ? "lopende insolventie gevonden"
        : i.publicaties
          ? `${i.publicaties} registratie(s), geen lopende insolventie`
          : "geen registratie",
      geraakt: !!i.actieveInsolventie,
    })
  }

  if (!rows.length) return null

  return (
    <div className="border border-neutral-200 rounded-xl p-4 mb-6">
      <h3 className="text-sm font-semibold font-sans text-neutral-900 mb-2">
        Automatisch geraadpleegde registers
      </h3>
      <ul className="space-y-1.5 text-[13px] font-sans text-neutral-700">
        {rows.map((r, i) => (
          <li key={i} className="flex items-start gap-2">
            <span className={`mt-[6px] w-1.5 h-1.5 rounded-full flex-shrink-0 ${r.geraakt ? "bg-red-500" : "bg-emerald-500"}`} />
            <span><span className="font-medium text-neutral-900">{r.naam}</span> — {r.uitkomst}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

// One subject's result inside a multi-subject background check.
export interface SubjectResult {
  subjectName: string
  subjectType: string
  result: ScanResult | null
  error: string | null
}

// The scan returns fixed enum values (stable machine values); everything the
// user reads is labelled in Dutch here.
export const SEVERITY_LABELS: Record<string, string> = {
  CRITICAL: "Kritiek",
  HIGH: "Hoog",
  MEDIUM: "Middel",
  LOW: "Laag",
  INFO: "Informatief",
}

export const MATCH_CONFIDENCE_LABELS: Record<string, string> = {
  HIGH: "hoog",
  MEDIUM: "middel",
  LOW: "laag",
  AMBIGUOUS: "onduidelijk",
}

export const CATEGORY_LABELS: Record<string, string> = {
  strafrechtelijk: "strafrechtelijk",
  faillissement: "faillissement",
  civiel: "civiel",
  toezichthouder: "toezichthouder",
  sanctie_pep: "sancties / PEP",
  adverse_media: "negatieve pers",
  netwerk: "netwerk",
  sector: "sector",
}

export const SCAN_RESULT_LABELS: Record<string, { label: string; color: string; bg: string }> = {
  CLEAR:              { label: "Schoon (open bronnen)", color: "#065F46", bg: "#ECFDF5" },
  ADVERSE_FOUND:      { label: "Bevindingen",      color: "#991B1B", bg: "#FEF2F2" },
  AMBIGUOUS:          { label: "Onduidelijk",       color: "#92400E", bg: "#FFFBEB" },
  INSUFFICIENT_DATA:  { label: "Onvoldoende data",  color: "#6B7280", bg: "#F3F4F6" },
  // Only the registers were asked and they have nothing. Not "schoon": the internet was not searched.
  REGISTERS_ONLY:     { label: "Registers: geen treffer", color: "#1E3A5F", bg: "#EFF6FF" },
}

// Combine a multi-subject check into ONE summary for a badge/preview: a kill
// signal from ANY subject counts, the worst status wins, and adverse hits are
// summed. The summary text comes from a kill-signal subject when there is one,
// so the ⛔ reason is what gets shown. Falls back to a legacy single result.
const SCAN_STATUS_ORDER = ["CLEAR", "REGISTERS_ONLY", "INSUFFICIENT_DATA", "AMBIGUOUS", "ADVERSE_FOUND"]

export function overallScan(results?: SubjectResult[], fallback?: ScanResult): ScanResult | undefined {
  const list = (results || []).map((r) => r.result).filter(Boolean) as ScanResult[]
  if (!list.length) return fallback
  const killers = list.filter((r) => r.killSignal)
  const pool = killers.length ? killers : list
  const base = pool.reduce((w, r) =>
    SCAN_STATUS_ORDER.indexOf(r.scanStatus) > SCAN_STATUS_ORDER.indexOf(w.scanStatus) ? r : w, pool[0])
  return {
    ...base,
    killSignal: list.some((r) => r.killSignal),
    adverseHits: list.reduce((sum, r) => sum + (r.adverseHits || 0), 0),
  }
}

export function ScanResultView({ result, subjectName }: { result: ScanResult; subjectName: string }) {
  return (
    <div className="border border-gray-200 rounded-2xl p-6 bg-white">
      <div className="flex items-center justify-between mb-4">
        <h2 className="font-serif text-2xl text-[#1E3A5F]">Achtergrondcheck - {subjectName}</h2>
        <span className={`px-3 py-1 rounded-full text-xs font-medium font-sans ${
          result.killSignal ? "bg-red-100 text-red-800" :
          result.scanStatus === "CLEAR" ? "bg-emerald-100 text-emerald-800" :
          result.scanStatus === "ADVERSE_FOUND" ? "bg-red-100 text-red-800" :
          result.scanStatus === "REGISTERS_ONLY" ? "bg-blue-50 text-[#1E3A5F]" :
          "bg-amber-100 text-amber-800"
        }`}>
          {result.killSignal && "⛔ Stopsignaal - "}{SCAN_RESULT_LABELS[result.scanStatus]?.label || result.scanStatus}
        </span>
      </div>

      {result.zonderAi ? (
        <p data-zonder-ai className="text-[12px] font-sans text-gray-500 mb-4 leading-relaxed">
          Voor deze check zijn <strong>alleen de registers</strong> geraadpleegd: sanctie- en PEP-lijsten,
          het curateleregister en het insolventieregister. De zoekopdrachten op internet door de AI
          staan uit. Nieuws, rechtszaken en toezichthouders zijn <strong>niet</strong> doorzocht.
        </p>
      ) : (
        <p className="text-[12px] font-sans text-gray-500 mb-4 leading-relaxed">
          Deze uitkomst is gebaseerd op <strong>openbare bronnen</strong> (pers en openbaar
          doorzoekbare registers). Registers die alleen via een formulier of aansluiting
          te raadplegen zijn (BKR, insolventieregister, curatele/bewind, AFM en DNB)
          zijn hierin <strong>niet</strong> meegenomen. Zie &ldquo;Nog handmatig te controleren&rdquo;.
        </p>
      )}

      <p className="text-sm font-sans text-gray-700 mb-6">{result.overallAssessment}</p>

      {result.gapsAndManualChecks?.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 mb-6">
          <h3 className="text-sm font-semibold font-sans text-amber-900 mb-2">
            Nog handmatig te controleren ({result.gapsAndManualChecks.length})
          </h3>
          <ul className="space-y-1.5 text-[13px] font-sans text-amber-900">
            {result.gapsAndManualChecks.map((g, i) => (
              <li key={i} className="flex items-start gap-2">
                <span className="mt-[3px] w-3 h-3 border border-amber-500 rounded-[3px] flex-shrink-0" />
                <span>{g}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <RegisterStatus result={result} />

      {result.cleanProfile && (
        <div className="bg-emerald-50 rounded-xl p-4 mb-6">
          <h3 className="text-sm font-medium font-sans text-emerald-800 mb-1">Schoon profiel</h3>
          <p className="text-sm font-sans text-gray-700">{result.cleanProfile}</p>
        </div>
      )}

      {result.detailedFindings?.length > 0 && (
        <div className="mb-6">
          <h3 className="font-serif text-lg text-[#1E3A5F] mb-3">Bevindingen</h3>
          <div className="space-y-3">
            {result.detailedFindings.map((f, i) => (
              <div key={i} className="border border-gray-100 rounded-xl p-4">
                <div className="flex items-center gap-2 mb-2">
                  <span className={`inline-block w-2.5 h-2.5 rounded-full ${
                    f.severity === "CRITICAL" ? "bg-red-600" :
                    f.severity === "HIGH" ? "bg-orange-500" :
                    f.severity === "MEDIUM" ? "bg-yellow-500" :
                    f.severity === "LOW" ? "bg-blue-400" : "bg-gray-400"
                  }`} />
                  <span className="text-xs font-medium font-sans text-gray-800">{SEVERITY_LABELS[f.severity] || f.severity}</span>
                  <span className="text-xs font-sans text-gray-400">- {CATEGORY_LABELS[f.category] || f.category}</span>
                  <span className="text-xs font-sans text-gray-400 ml-auto">Betrouwbaarheid match: {MATCH_CONFIDENCE_LABELS[f.matchConfidence] || f.matchConfidence}</span>
                </div>
                <p className="text-sm font-sans text-gray-700 mb-1">{f.facts}</p>
                <div className="flex items-center gap-3 text-xs font-sans text-gray-400">
                  {f.sourceOutlet && <span>{f.sourceOutlet}</span>}
                  {f.sourceDate && <span>{f.sourceDate}</span>}
                  {f.sourceUrl && (
                    <a href={f.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-[#311E86] hover:underline truncate max-w-[200px]">
                      Bron
                    </a>
                  )}
                  {f.paywalled && <span className="text-amber-600">achter betaalmuur</span>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {result.searchAuditTrail?.length > 0 && (
        <details className="text-sm font-sans">
          <summary className="cursor-pointer text-gray-500 hover:text-gray-700 mb-2">
            Zoekprotocol ({result.searchAuditTrail.length} {result.searchAuditTrail.length === 1 ? "zoekopdracht" : "zoekopdrachten"})
          </summary>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-gray-400 border-b">
                  <th className="pb-1 pr-4">Query</th>
                  <th className="pb-1 pr-4">Tier</th>
                  <th className="pb-1 pr-4">Hits</th>
                  <th className="pb-1">Nuttig</th>
                </tr>
              </thead>
              <tbody>
                {result.searchAuditTrail.map((s, i) => (
                  <tr key={i} className="border-b border-gray-50">
                    <td className="py-1 pr-4 text-gray-700 max-w-[300px] truncate">{s.query}</td>
                    <td className="py-1 pr-4 text-gray-500">{s.tier}</td>
                    <td className="py-1 pr-4 text-gray-500">{s.hitsReviewed}</td>
                    <td className="py-1 text-gray-500">{s.usefulHits}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  )
}
