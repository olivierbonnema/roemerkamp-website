// A stand-in for reading a pdf: in the tests a "pdf" is a buffer of text.
//   "PDF:<text>"  a pdf with that text
//   "SCAN"        a pdf of pictures: no text
//   anything else a pdf that cannot be opened
export type PdfTekst = { ok: true; tekst: string; paginas: number } | { ok: false; fout: string }

export async function pdfTekst(buffer: Buffer): Promise<PdfTekst> {
  const s = buffer.toString("utf-8")
  if (s.startsWith("PDF:")) return { ok: true, tekst: s.slice(4), paginas: 1 }
  if (s === "SCAN") return { ok: true, tekst: "  \n ", paginas: 3 }
  return { ok: false, fout: "kapot" }
}
