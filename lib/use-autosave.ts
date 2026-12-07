"use client"

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { AUTOSAVE_TIK_MS, Autosaver, type AutosaveStatus } from "@/lib/autosave"

// Runs lib/autosave.ts for a form on a page: every second, when the page is
// left, and when the browser tab is closed or loaded again.
//
// `lees` and `bewaar` may be new functions at every render: the newest ones
// are used. `actief` is false until the form can be read (the document and the
// settings are loaded).
//
// `vangAanraking` goes on the element around the form. It notes that somebody
// typed or clicked, which is the condition for saving at all.

export function useAutosave<T>(opts: {
  actief: boolean
  lees: () => T | undefined
  bewaar: (data: T, o: { laatste: boolean }) => Promise<boolean>
}) {
  const [status, setStatus] = useState<AutosaveStatus>({ stand: "rust", op: null })
  const lees = useRef(opts.lees)
  const bewaar = useRef(opts.bewaar)
  lees.current = opts.lees
  bewaar.current = opts.bewaar
  const aangeraakt = useRef(false)
  const saver = useRef<Autosaver<T> | null>(null)
  if (!saver.current) {
    saver.current = new Autosaver<T>({
      lees: () => lees.current(),
      bewaar: (data, o) => bewaar.current(data, o),
      aangeraakt: () => aangeraakt.current,
      opStatus: setStatus,
    })
  }

  useEffect(() => {
    if (!opts.actief) return
    const s = saver.current as Autosaver<T>
    const timer = setInterval(() => { void s.tik() }, AUTOSAVE_TIK_MS)
    // The tab is closed or loaded again while something is not saved (at most
    // the last second, or longer after a save that failed): send it, and let
    // the browser ask whether to leave.
    const weg = (e: BeforeUnloadEvent) => {
      if (!s.vuil()) return
      void s.nuOpslaan()
      e.preventDefault()
    }
    // The tab goes to the background (another tab, another program): a good moment to save too.
    const verborgen = () => { if (document.visibilityState === "hidden") void s.nuOpslaan() }
    window.addEventListener("beforeunload", weg)
    document.addEventListener("visibilitychange", verborgen)
    return () => {
      clearInterval(timer)
      window.removeEventListener("beforeunload", weg)
      document.removeEventListener("visibilitychange", verborgen)
    }
  }, [opts.actief])

  // Another page of Beheer is opened (the arrow back, the menu): save what is
  // not saved. A layout effect, because its clean-up runs while the form can
  // still be read; the clean-up of an ordinary effect comes too late for that.
  useLayoutEffect(() => {
    if (!opts.actief) return
    const s = saver.current as Autosaver<T>
    return () => { void s.nuOpslaan() }
  }, [opts.actief])

  const raak = useCallback(() => { aangeraakt.current = true }, [])
  const opgeslagen = useCallback(() => { saver.current?.opgeslagen() }, [])

  return {
    status,
    /** Call after the form was saved with the button, so the same thing is not sent again. */
    opgeslagen,
    vangAanraking: { onInputCapture: raak, onChangeCapture: raak, onClickCapture: raak, onKeyDownCapture: raak, onPasteCapture: raak, onDropCapture: raak },
  }
}
