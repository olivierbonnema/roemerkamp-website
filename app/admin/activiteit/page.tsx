"use client"

import { useEffect, useState } from "react"
import { useAuth } from "@/contexts/auth-context"

interface ActivityEntry {
  id: string
  action: string
  userId: string
  userEmail: string
  targetType?: string
  targetId?: string
  targetName?: string
  details?: Record<string, string> | string
  createdAt: string
}

const ACTION_LABELS: Record<string, string> = {
  document_created: "Document aangemaakt",
  document_updated: "Document bijgewerkt",
  document_duplicated: "Document gedupliceerd",
  partner_supervision_updated: "Meekijkrechten gewijzigd",
  invoice_created: "Factuur opgesteld",
  invoice_paid: "Factuur betaald",
  invoice_credited: "Factuur gecrediteerd",
  invoice_deleted: "Factuur verwijderd",
  document_deleted: "Document verwijderd",
  document_downloaded: "Document gedownload",
  status_changed: "Status gewijzigd",
  user_created: "Gebruiker aangemaakt",
  user_deleted: "Gebruiker verwijderd",
  settings_updated: "Instellingen bijgewerkt",
  blogpost_created: "Blogpost aangemaakt",
  blogpost_updated: "Blogpost bijgewerkt",
  blogpost_published: "Blogpost gepubliceerd",
  blogpost_deleted: "Blogpost verwijderd",
  correction_submitted: "Correctie ingediend",
  analysis_triggered: "AI analyse gestart",
  reputation_scan_triggered: "Achtergrondcheck gestart",
  aanvraag_deleted: "Aanvraag verwijderd",
  quote_saved: "Quote-mail opgeslagen",
  quote_deleted: "Quote-mail verwijderd",
  message_sent: "Bericht verzonden",
  document_accessed: "Documenten geopend",
  concept_created: "Concept aangemaakt",
  concept_removed: "Concept door adviseur verwijderd",
  lening_created: "Lening op het overzicht gezet",
  lening_updated: "Lening bijgewerkt",
  lening_archived: "Lening van het overzicht af",
  lening_restored: "Lening terug op het overzicht",
  lening_deleted: "Lening verwijderd",
  kadaster_opgevraagd: "Kadaster opgevraagd",
  kadaster_gekoppeld: "Ingelogd bij het Kadaster",
  kadaster_product_gekocht: "Product van het Kadaster opgevraagd",
  kadaster_product_geopend: "Product van het Kadaster geopend",
  checklijst_registers: "Registers geraadpleegd voor de checklijst",
  checklijst_beoordeeld: "Punt van de checklijst beoordeeld",
  checklijst_afgetekend: "Waarschuwing van de checklijst afgetekend",
  stuk_soort_gezet: "Soort van een stuk gezet",
}

export default function ActiviteitPage() {
  const { user } = useAuth()
  const [entries, setEntries] = useState<ActivityEntry[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!user) return
    const fetchActivity = async () => {
      try {
        const token = await user.getIdToken()
        const res = await fetch("/api/admin/activity?limit=100", {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (res.ok) {
          const data = await res.json()
          setEntries(data.entries || [])
        }
      } catch {
        // silent
      } finally {
        setLoading(false)
      }
    }
    fetchActivity()
  }, [user])

  const fmtDate = (iso: string) => {
    if (!iso) return "-"
    try {
      return new Date(iso).toLocaleDateString("nl-NL", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    } catch {
      return iso
    }
  }

  return (
    <div className="px-8 py-8">
      <div className="mb-6">
        <h1 className="font-serif text-2xl text-[#1E3A5F]">Activiteitenlog</h1>
        <p className="text-sm text-gray-400 font-sans mt-1">Alle recente acties in het systeem</p>
      </div>

      {loading ? (
        <div className="text-center py-12 text-gray-500">Laden...</div>
      ) : entries.length === 0 ? (
        <div className="text-center py-12 text-gray-500">Nog geen activiteiten gelogd.</div>
      ) : (
        <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200">
                <th className="text-left px-4 py-3 font-medium text-gray-600">Datum</th>
                <th className="text-left px-4 py-3 font-medium text-gray-600">Actie</th>
                <th className="text-left px-4 py-3 font-medium text-gray-600">Gebruiker</th>
                <th className="text-left px-4 py-3 font-medium text-gray-600">Details</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry.id} className="border-b border-gray-100">
                  <td className="px-4 py-3 text-gray-500 whitespace-nowrap">{fmtDate(entry.createdAt)}</td>
                  <td className="px-4 py-3">
                    <span className="font-medium">{ACTION_LABELS[entry.action] || entry.action}</span>
                  </td>
                  <td className="px-4 py-3 text-gray-600">{entry.userEmail || "-"}</td>
                  <td className="px-4 py-3 text-gray-500">
                    {entry.targetName && <span>{entry.targetName}</span>}
                    {entry.details && (
                      <span className="text-gray-400 ml-1">
                        {typeof entry.details === "string"
                          ? `(${entry.details})`
                          : Object.values(entry.details).filter(Boolean).join(" - ")}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
