// When the overview of loans last changed, kept in one small document.
//
// The view for the screen on the wall (components/admin/leningen-scherm.tsx)
// stays open all day and has to notice a change within a minute. Reading the
// whole list every minute costs one read per loan, day and night, and the
// database has a limit of reads per day. So the screen asks for this one
// document instead (one read), and reads the list again only when the number in
// it has changed. Every route that writes to the collection `leningen` calls
// leningenGewijzigd() after its write.

import { adminDb } from "@/lib/firebase-admin"

const STAND_COLLECTION = "meta"
const STAND_DOC = "leningen"

/** Marks the overview as changed. Never throws: the write it follows has succeeded. */
export async function leningenGewijzigd(): Promise<void> {
  try {
    await adminDb.collection(STAND_COLLECTION).doc(STAND_DOC).set({ gewijzigd: Date.now() })
  } catch (err) {
    console.error("[leningen] stand niet bijgewerkt:", err)
  }
}

/** The moment of the last change as a number, 0 when nothing was ever marked. */
export async function leningenStand(): Promise<number> {
  const snap = await adminDb.collection(STAND_COLLECTION).doc(STAND_DOC).get()
  const value = snap.exists ? snap.data()?.gewijzigd : null
  return typeof value === "number" && Number.isFinite(value) ? value : 0
}
