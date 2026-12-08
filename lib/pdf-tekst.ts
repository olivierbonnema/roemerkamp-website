// The text of a pdf, read on the server.
//
// The portal carries pdf-parse 2, which is a class (PDFParse) and no longer the
// function of version 1. The termsheet pre-fill still called it as a function,
// which threw on every pdf, and the catch around it turned that into "no text":
// from the day the pre-fill was built no pdf in a dossier was ever read. This
// module is the one place that knows how the library is called.
//
// On a server the library wants a drawing library (@napi-rs/canvas) for the
// things a browser has by itself. Reading text does not draw anything, so when
// that library cannot be loaded a bare stand-in for DOMMatrix is enough: the
// library only needs the name to exist while it loads. next.config.mjs keeps
// both packages out of the bundle, as the library asks for on Vercel.

/* eslint-disable @typescript-eslint/no-require-imports */

interface PdfParser {
  getText(): Promise<{ text?: string; total?: number }>
  destroy(): Promise<void>
}
interface PdfParseModule {
  PDFParse: new (o: { data: Uint8Array }) => PdfParser
}

export type PdfTekst =
  | { ok: true; tekst: string; paginas: number }
  | { ok: false; fout: string }

let geladen: PdfParseModule | null = null

function laad(): PdfParseModule {
  if (geladen) return geladen
  // Asked for by the library before the library itself; it sets up what the
  // library needs on a server. Without it reading text still works.
  try { require("pdf-parse/worker") } catch { /* see below */ }
  const g = globalThis as Record<string, unknown>
  if (typeof g.DOMMatrix === "undefined") {
    g.DOMMatrix = class DOMMatrix { a = 1; b = 0; c = 0; d = 1; e = 0; f = 0 }
  }
  const mod = require("pdf-parse") as PdfParseModule
  if (typeof mod?.PDFParse !== "function") throw new Error("pdf-parse heeft geen PDFParse")
  geladen = mod
  return mod
}

/** The text of all pages. Never throws: a pdf that cannot be read says why. */
export async function pdfTekst(buffer: Buffer): Promise<PdfTekst> {
  let parser: PdfParser | null = null
  try {
    const { PDFParse } = laad()
    parser = new PDFParse({ data: new Uint8Array(buffer) })
    const uit = await parser.getText()
    // The library writes "-- 1 of 3 --" between the pages; that is not in the document.
    const tekst = (typeof uit.text === "string" ? uit.text : "").replace(/^[ \t]*-- \d+ of \d+ --[ \t]*$/gm, "")
    return { ok: true, tekst, paginas: typeof uit.total === "number" ? uit.total : 0 }
  } catch (err) {
    return { ok: false, fout: (err instanceof Error ? err.message : "onbekend").slice(0, 200) }
  } finally {
    if (parser) await parser.destroy().catch(() => {})
  }
}
