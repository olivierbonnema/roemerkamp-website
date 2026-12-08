"use client"

import { NIET_GELEZEN_TEKST, type Leesverslag } from "@/lib/dossier-lezen"

// What the pre-fill of a termsheet read, above the form
// (app/api/admin/extract-termsheet, lib/dossier-lezen.ts). The banner used to
// say the form was filled from "de bijbehorende documenten" whatever happened;
// for months no document was read at all and nobody could tell. Now it says
// which documents were read, which were not and why, whether the kadastrale
// omschrijving was found back word for word, and what the Kadaster says about
// the onderpand.

const euro = (n: number) => `€ ${Math.round(n).toLocaleString("nl-NL")}`
// A day as the Kadaster writes it: 2019-03-12 becomes 12-03-2019.
const dag = (s: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim()); return m ? `${m[3]}-${m[2]}-${m[1]}` : s }
const opsomming = (delen: string[]) => (delen.length <= 1 ? delen.join("") : `${delen.slice(0, -1).join(", ")} en ${delen[delen.length - 1]}`)

// The report travels through the session storage of the browser; anything that
// does not have the shape of a report is treated as no report.
export function geldigVerslag(v: unknown): Leesverslag | null {
  if (!v || typeof v !== "object") return null
  const l = v as Record<string, unknown>
  const lijsten = [l.gelezen, l.ingekort, l.nietGelezen, l.omschrijvingen, l.kadaster]
  if (!lijsten.every(Array.isArray)) return null
  const k = l.kadaster as Record<string, unknown>[]
  if (!k.every((x) => x && [x.eigenaren, x.hypotheken, x.beslagen].every(Array.isArray))) return null
  // `scans` came later; a report without it has none.
  return { ...(v as Leesverslag), scans: Array.isArray(l.scans) ? (l.scans as string[]) : [], nietGeplaatst: Array.isArray(l.nietGeplaatst) ? (l.nietGeplaatst as Leesverslag["nietGeplaatst"]) : [], overgenomen: Array.isArray(l.overgenomen) ? (l.overgenomen as Leesverslag["overgenomen"]) : [] }
}

export function eersteRegel(lezen: Leesverslag | null | undefined): { tekst: string; goed: boolean } {
  if (!lezen) return { tekst: "Formulier is automatisch ingevuld. Controleer alle velden voor je opslaat.", goed: true }
  const n = lezen.gelezen.length
  if (lezen.ai && !lezen.ai.ok && lezen.ai.uit) {
    // Switched off on purpose (lib/ai-lezen.ts): no failure, so no warning colour.
    const zonder = [
      lezen.omschrijvingen.some((o) => o.regel) ? "de kadastrale omschrijving uit de akte" : "",
      (lezen.overgenomen ?? []).length > 0 ? "de ingeschreven hypotheken uit de hypotheekinformatie" : "",
    ].filter(Boolean)
    return {
      tekst: `${lezen.ai.uitleg} ${zonder.length > 0 ? `Zonder AI ${zonder.length === 1 ? "is" : "zijn"} uit de stukken gehaald: ${zonder.join(" en ")}. De rest is ingevuld met de gegevens van de aanvraag.` : "Het formulier is alleen ingevuld met de gegevens van de aanvraag."} Controleer alle velden voor je opslaat.`,
      goed: true,
    }
  }
  if (lezen.ai && !lezen.ai.ok) {
    // Without the model the omschrijving can still come out of a deed, by rule.
    const zonderAi = lezen.omschrijvingen.some((o) => o.regel)
    return { tekst: `De AI heeft de stukken niet gelezen. ${lezen.ai.uitleg} ${zonderAi ? "De kadastrale omschrijving is zonder AI uit de akte gehaald; de rest is ingevuld met de gegevens van de aanvraag." : "Het formulier is alleen ingevuld met de gegevens van de aanvraag."}`, goed: false }
  }
  if (n === 0) {
    return { tekst: "Formulier is ingevuld met de gegevens van de aanvraag. Er zijn geen stukken gelezen. Controleer alle velden voor je opslaat.", goed: lezen.nietGelezen.length === 0 }
  }
  return { tekst: `Formulier is ingevuld met de gegevens van de aanvraag en ${n} gelezen ${n === 1 ? "stuk" : "stukken"}. Controleer alle velden voor je opslaat.`, goed: true }
}

export function PrefillVerslag({ lezen: ruw }: { lezen: unknown }) {
  const lezen = geldigVerslag(ruw)
  const eerste = eersteRegel(lezen)
  return (
    <>
      <p data-prefill-regel={eerste.goed ? "goed" : "let-op"} className={`text-sm font-sans ${eerste.goed ? "text-emerald-700" : "text-amber-700"}`}>
        {eerste.tekst}
      </p>
      {lezen && lezen.omschrijvingen.map((o, i) => (
        o.regel && o.zeker === false ? (
          <p key={`o${i}`} data-omschrijving="onzeker" className="text-amber-700 text-sm font-sans">
            Let op: de kadastrale omschrijving van {o.adres} is uit {o.letterlijkUit} gehaald, maar het is niet zeker dat het begin en het einde kloppen. Leg hem naast de akte.
          </p>
        ) : o.regel ? (
          <p key={`o${i}`} data-omschrijving="regel" className="text-emerald-800 text-sm font-sans">
            De kadastrale omschrijving van {o.adres} is letterlijk uit {o.letterlijkUit} gehaald, zonder AI.
            {(o.aantal ?? 1) > 1 ? ` De akte beschrijft ${o.aantal} registergoederen. Ze staan alle ${o.aantal} in de omschrijving; haal weg wat geen onderpand is.` : ""}
          </p>
        ) : o.letterlijkUit && lezen.scans.includes(o.letterlijkUit) ? (
          <p key={`o${i}`} data-omschrijving="scan" className="text-amber-700 text-sm font-sans">
            Let op: de kadastrale omschrijving van {o.adres} komt uit {o.letterlijkUit}. Dat is een scan die door de AI is gelezen. Leg hem naast de akte.
          </p>
        ) : o.letterlijkUit ? (
          <p key={`o${i}`} data-omschrijving="letterlijk" className="text-emerald-800 text-sm font-sans">
            De kadastrale omschrijving van {o.adres} is letterlijk overgenomen uit {o.letterlijkUit}.
          </p>
        ) : (
          <p key={`o${i}`} data-omschrijving="controleren" className="text-amber-700 text-sm font-sans">
            Let op: de kadastrale omschrijving van {o.adres} is niet letterlijk in de gelezen stukken teruggevonden. Leg hem naast de akte.
          </p>
        )
      ))}
      {lezen && lezen.omschrijvingen.filter((o) => o.lidwoord?.length || o.zonderLidwoord).map((o, i) => (
        o.zonderLidwoord ? (
          <p key={`l${i}`} data-lidwoord="ontbreekt" className="text-amber-700 text-sm font-sans">
            Let op: de omschrijving van {o.adres} begint zonder lidwoord. Zet er zelf de, het of een voor.
          </p>
        ) : (
          <p key={`l${i}`} data-lidwoord="toegevoegd" className="text-emerald-800 text-sm font-sans">
            Voor de omschrijving van {o.adres} is het lidwoord &ldquo;{(o.lidwoord ?? []).join(" en ")}&rdquo; gezet. Dat staat niet in de akte.
          </p>
        )
      ))}
      {lezen && (lezen.overgenomen ?? []).map((v, i) => (
        <p key={`v${i}`} data-overgenomen className="text-emerald-800 text-sm font-sans">
          De {v.aantal === 1 ? "ingeschreven hypotheek" : `${v.aantal} ingeschreven hypotheken`} op {v.adres} {v.aantal === 1 ? "staat" : "staan"} in de termsheet als voorgaande hypotheek, met het recht van hypotheek op {v.rang}. Vul de actuele hoofdsom in. Wordt een hypotheek met deze lening afgelost, kies dan een lager recht van hypotheek.
          {v.meer ? " Het Kadaster noemt er meer dan drie; de termsheet kent er niet meer." : ""}
        </p>
      ))}
      {lezen && (lezen.nietGeplaatst ?? []).map((n, i) => (
        <p key={`n${i}`} data-niet-geplaatst className="text-amber-700 text-sm font-sans">
          In {n.uit} staat nog een registergoed dat bij geen onderpand is gezet: &ldquo;{n.tekst}&rdquo;
        </p>
      ))}
      {lezen && lezen.kadaster.length > 0 && (
        <div data-kadaster-feiten className="text-sm font-sans text-emerald-900 space-y-1 pt-1">
          <p className="font-semibold">Volgens de stukken van het Kadaster</p>
          {lezen.kadaster.filter((k) => k.letOp?.length).map((k, i) => (
            <p key={`w${i}`} data-kadaster-let-op className="text-amber-700">
              Let op, {k.bron}: {opsomming(k.letOp ?? [])}. Lees het stuk zelf.
            </p>
          ))}
          {lezen.kadaster.map((k, i) => (
            <ul key={`k${i}`} className="list-disc pl-5 space-y-0.5">
              <li>
                {k.adres}{k.aanduiding ? `, kadastraal ${k.aanduiding}` : ""}{k.bron ? ` (uit ${k.bron}, zonder AI)` : ""}
              </li>
              {k.eigenaren.length > 0 && <li>Eigenaar: {k.eigenaren.join("; ")}</li>}
              {k.hypotheken.map((h, j) => (
                <li key={`h${j}`}>
                  Ingeschreven hypotheek: {h.hypotheekhouder || "onbekende hypotheekhouder"}{h.bedrag ? `, ${euro(h.bedrag)}` : ""}{h.datum ? `, ${dag(h.datum)}` : ""}{h.stuk ? `, ${h.stuk}` : ""}
                  {h.ookOp?.length ? `. Ook gevestigd op ${opsomming(h.ookOp)}` : ""}
                </li>
              ))}
              {k.geenHypotheken && <li>Geen hypotheken ingeschreven</li>}
              {k.beslagen.map((b, j) => (
                <li key={`b${j}`} className="text-amber-700">
                  Beslag: {b.beslaglegger || "onbekende beslaglegger"}{b.bedrag ? `, ${euro(b.bedrag)}` : ""}{b.datum ? `, ${dag(b.datum)}` : ""}
                </li>
              ))}
              {k.geenBeslagen && <li>Geen beslagen ingeschreven</li>}
            </ul>
          ))}
          {lezen.kadaster.some((k) => k.hypotheken.length > 0 && !(lezen.overgenomen ?? []).some((v) => v.adres === k.adres)) && (
            <p className="text-emerald-800">
              Een hypotheek die hier staat en niet hierboven als overgenomen is genoemd, staat niet in de termsheet. Blijft hij staan voor de nieuwe lening, kies dan bij het onderpand het recht van hypotheek en vul hem daar in.
            </p>
          )}
        </div>
      )}
      {lezen && lezen.nietGelezen.length > 0 && (
        <p data-niet-gelezen className="text-amber-700 text-sm font-sans">
          Niet gelezen: {lezen.nietGelezen.map((n) => `${n.naam} (${NIET_GELEZEN_TEKST[n.reden]})`).join("; ")}.
        </p>
      )}
      {lezen && lezen.gelezen.length > 0 && (
        <details data-gelezen className="text-sm font-sans text-emerald-800">
          <summary className="cursor-pointer">{lezen.ai && !lezen.ai.ok && lezen.ai.uit ? "Welke stukken zijn doorzocht zonder AI" : "Welke stukken zijn gelezen"}</summary>
          <ul className="list-disc pl-5 pt-1 space-y-0.5">
            {lezen.gelezen.map((naam) => (
              <li key={naam}>
                {naam}{lezen.scans.includes(naam) ? " (scan of foto, gelezen door de AI)" : ""}{lezen.ingekort.includes(naam) ? " (alleen het eerste deel)" : ""}
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  )
}
