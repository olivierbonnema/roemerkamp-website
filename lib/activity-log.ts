import { adminDb } from "@/lib/firebase-admin"
import { FieldValue } from "firebase-admin/firestore"

export type ActivityAction =
  | "document_created"
  | "document_updated"
  | "document_duplicated"
  | "partner_supervision_updated"
  | "invoice_created"
  | "invoice_paid"
  | "invoice_credited"
  | "invoice_deleted"
  | "document_deleted"
  | "document_downloaded"
  | "status_changed"
  | "user_created"
  | "user_deleted"
  | "settings_updated"
  | "blogpost_created"
  | "blogpost_updated"
  | "blogpost_published"
  | "blogpost_deleted"
  | "correction_submitted"
  | "analysis_triggered"
  | "reputation_scan_triggered"
  | "background_check_created"
  | "aanvraag_assigned"
  | "aanvraag_deleted"
  | "quote_saved"
  | "quote_deleted"
  | "invite_resent"
  | "invite_link_created"
  | "message_sent"
  | "document_accessed"
  | "document_esign_sent"
  | "partner_invited"
  | "partner_imported"
  | "login"
  | "aanvraag_submitted"
  | "document_uploaded"
  | "concept_created"
  | "concept_removed"
  | "lening_created"
  | "lening_updated"
  | "lening_archived"
  | "lening_restored"
  | "lening_deleted"
  | "kadaster_opgevraagd"
  | "kadaster_gekoppeld"
  | "kadaster_product_gekocht"
  | "kadaster_product_geopend"
  | "checklijst_registers"
  | "checklijst_beoordeeld"
  | "checklijst_afgetekend"
  | "stuk_soort_gezet"

export interface LogEntry {
  action: ActivityAction
  userId: string
  userEmail: string
  targetId?: string
  targetType?: "termsheet" | "pitch" | "aanvraag" | "user" | "settings" | "esign" | "check" | "invoice" | "concept" | "lening"
  details?: Record<string, string | boolean>
}

export async function logActivity(entry: LogEntry) {
  try {
    await adminDb.collection("activity_log").add({
      ...entry,
      createdAt: FieldValue.serverTimestamp(),
    })
  } catch (err) {
    console.error("Failed to log activity:", err)
  }
}
