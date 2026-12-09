"use client"

import React from "react"
import { Document, Page, Text, View, StyleSheet, Font } from "@react-pdf/renderer"
import type { Bronnen, CheckStand, Onderdeel, Totalen, Uitkomst } from "../checks/types"

// The checklist on a borrower as a pdf: the report of one aanvraag. It is the
// list as it stands at the moment of the click, nothing more: every check with
// its outcome, the text, the source and the date, and who signed off what.
// A check nobody and no rule has said anything about yet is named in one
// paragraph per part, not as a row of its own: the report is about what is
// known, and names what is not.
// Made in the browser, the same way and in the same look as the
// Gegevensoverzicht (lib/generators/gegevens-pdf.tsx). How the list works:
// lib/checks/index.ts.

Font.register({
  family: "Calibri",
  fonts: [
    { src: "/fonts/Carlito-Regular.ttf", fontWeight: "normal" },
    { src: "/fonts/Carlito-Bold.ttf", fontWeight: "bold" },
  ],
})

const C = { navy: "#1E3A5F", oranje: "#F75D20", grey: "#777777", black: "#222222", rule: "#E5E5E5", rood: "#B91C1C", amber: "#92400E", groen: "#047857" }

const s = StyleSheet.create({
  page: { paddingTop: 40, paddingBottom: 56, paddingHorizontal: 0, fontFamily: "Calibri", fontSize: 10, color: C.black, lineHeight: 1.4 },
  band: { backgroundColor: C.navy, paddingVertical: 26, paddingHorizontal: 48, marginTop: -40, marginBottom: 22 },
  bandKlein: { color: "#C9D3E0", fontSize: 9 },
  // A text larger than the page's own keeps the line height of the page unless it gets one itself.
  bandTitel: { color: "#FFFFFF", fontSize: 20, fontWeight: "bold", lineHeight: 1.2, marginTop: 2 },
  bandNaam: { color: "#FFFFFF", fontSize: 11, lineHeight: 1.3, marginTop: 4 },
  body: { paddingHorizontal: 48 },
  tellers: { flexDirection: "row", marginBottom: 6 },
  teller: { flexGrow: 1, flexBasis: 0, borderWidth: 0.5, borderColor: C.rule, paddingVertical: 6, paddingHorizontal: 8, marginRight: 6 },
  tellerGetal: { fontSize: 16, fontWeight: "bold", lineHeight: 1.2 },
  tellerNaam: { fontSize: 8.5, color: C.grey },
  open: { fontSize: 9.5, marginBottom: 12 },
  kop: { fontSize: 11.5, fontWeight: "bold", color: C.navy, borderBottomWidth: 1, borderBottomColor: C.oranje, paddingBottom: 3, marginTop: 10, marginBottom: 2 },
  bron: { fontSize: 9.5, marginBottom: 2 },
  rij: { borderBottomWidth: 0.5, borderBottomColor: C.rule, paddingVertical: 4 },
  rijKop: { flexDirection: "row", justifyContent: "space-between" },
  naam: { fontSize: 9.5, fontWeight: "bold", width: "78%" },
  uitkomst: { fontSize: 9.5, fontWeight: "bold", width: "22%", textAlign: "right" },
  tekst: { fontSize: 9.5, marginTop: 1 },
  klein: { fontSize: 8, color: C.grey, marginTop: 1 },
  rest: { fontSize: 9, marginTop: 5 },
  restKop: { fontWeight: "bold" },
  nvt: { fontSize: 8.5, color: C.grey, marginTop: 4 },
  disclaimer: { fontSize: 8.5, color: C.grey, marginTop: 14 },
  voet: { position: "absolute", bottom: 24, left: 48, right: 48, flexDirection: "row", justifyContent: "space-between", fontSize: 8, color: C.grey },
})

const UITKOMST: Record<Uitkomst, { naam: string; kleur: string }> = {
  stop: { naam: "Stop", kleur: C.rood },
  let_op: { naam: "Let op", kleur: C.amber },
  goed: { naam: "Goed", kleur: C.groen },
  onbekend: { naam: "Nog niet bekend", kleur: C.grey },
  nvt: { naam: "N.v.t.", kleur: C.grey },
}
const VOLGORDE: Uitkomst[] = ["stop", "let_op", "goed", "onbekend", "nvt"]

const datum = (ms: number) => new Date(ms).toLocaleDateString("nl-NL", { day: "numeric", month: "long", year: "numeric" })
const datumTijd = (ms: number) => new Date(ms).toLocaleString("nl-NL", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })
const kort = (email: string) => (email === "systeem" ? "het portaal" : email.split("@")[0])
const opsomming = (delen: string[]) => (delen.length <= 1 ? delen.join("") : `${delen.slice(0, -1).join(", ")} en ${delen[delen.length - 1]}`)

export interface ChecklijstRapport {
  onderdelen: Onderdeel[]
  checks: CheckStand[]
  totalen: Totalen
  registers: { op: number; door: string; namen: string[] } | null
  bronnen: Bronnen
}

function Rij({ c }: { c: CheckStand }) {
  const u = UITKOMST[c.uitkomst]
  return (
    <View style={s.rij} wrap={false}>
      <View style={s.rijKop}>
        <Text style={s.naam}>{c.nr}. {c.naam}</Text>
        <Text style={[s.uitkomst, { color: u.kleur }]}>{u.naam}{c.afgetekend ? ", afgetekend" : ""}</Text>
      </View>
      <Text style={s.tekst}>{c.tekst}</Text>
      {c.afgetekend ? <Text style={s.tekst}>Afgetekend door {kort(c.afgetekend.door)} op {datum(c.afgetekend.op)}: {c.afgetekend.tekst}</Text> : null}
      <Text style={s.klein}>
        Bron: {c.bron}{c.op !== null ? `. ${c.van === "hand" ? `Ingevuld door ${kort(c.door)}` : "Door het portaal"} op ${datum(c.op)}` : ""}
      </Text>
    </View>
  )
}

export function ChecklijstPDF({ naam, rapport, op }: { naam: string; rapport: ChecklijstRapport; op: number }) {
  const { totalen: t, bronnen: b, registers } = rapport
  return (
    <Document title={`Checklijst leningnemer - ${naam}`}>
      <Page size="A4" style={s.page}>
        <View style={s.band}>
          <Text style={s.bandKlein}>Lange & Partners</Text>
          <Text style={s.bandTitel}>Checklijst leningnemer</Text>
          <Text style={s.bandNaam}>{naam}, stand van {datumTijd(op)}</Text>
        </View>
        <View style={s.body}>
          <View style={s.tellers}>
            {VOLGORDE.map((u, i) => (
              <View key={u} style={[s.teller, i === VOLGORDE.length - 1 ? { marginRight: 0 } : {}]}>
                <Text style={[s.tellerGetal, { color: UITKOMST[u].kleur }]}>{t[u]}</Text>
                <Text style={s.tellerNaam}>{UITKOMST[u].naam}</Text>
              </View>
            ))}
          </View>
          <Text style={s.open}>
            {t.open === 0
              ? "Er staat geen waarschuwing open: elke stop en elke let op is door een collega afgetekend, of er zijn er geen."
              : `${t.open} ${t.open === 1 ? "waarschuwing is" : "waarschuwingen zijn"} nog niet door een collega afgetekend.`}
          </Text>

          <Text style={s.kop}>Bronnen</Text>
          <Text style={s.bron}>
            Registers (sanctielijsten, curateleregister, insolventieregister): {registers
              ? `geraadpleegd op ${datumTijd(registers.op)} door ${kort(registers.door)}, voor ${opsomming(registers.namen)}.`
              : "nog niet geraadpleegd."}
          </Text>
          <Text style={s.bron}>
            Stukken in de dossiermap: {b.stukken.gelezenOp
              ? `gelezen op ${datumTijd(b.stukken.gelezenOp)}, ${b.stukken.aantal} ${b.stukken.aantal === 1 ? "stuk" : "stukken"}${b.stukken.over ? `, nog ${b.stukken.over} te lezen` : ""}.`
              : b.stukken.map ? "nog niet gelezen." : "deze aanvraag heeft geen dossiermap."}
          </Text>
          <Text style={s.bron}>
            Kadaster: {b.kadaster.producten
              ? `${b.kadaster.producten} ${b.kadaster.producten === 1 ? "product" : "producten"} opgevraagd${b.kadaster.laatst ? `, het laatst op ${datum(b.kadaster.laatst)}` : ""}.`
              : "geen betaald product opgevraagd."}
          </Text>

          {rapport.onderdelen.map((o) => {
            const alle = rapport.checks.filter((c) => c.onderdeel === o.letter)
            if (alle.length === 0) return null
            // Not looked at yet: no rule and no colleague has said anything about it.
            const leeg = (c: CheckStand) => c.uitkomst === "onbekend" && c.van === null
            const rijen = alle.filter((c) => c.uitkomst !== "nvt" && !leeg(c))
            const nogNiet = alle.filter(leeg)
            const nvt = alle.filter((c) => c.uitkomst === "nvt")
            return (
              <View key={o.letter}>
                <Text style={s.kop} minPresenceAhead={60}>{o.letter}. {o.naam}</Text>
                {rijen.map((c) => <Rij key={c.nr} c={c} />)}
                {nogNiet.length > 0 ? (
                  <Text style={s.rest}>
                    <Text style={s.restKop}>Nog niet beoordeeld ({nogNiet.length}): </Text>
                    {nogNiet.map((c) => `${c.nr}. ${c.naam}`).join("; ")}.
                  </Text>
                ) : null}
                {nvt.length > 0 ? <Text style={s.nvt}>Niet van toepassing op deze aanvraag: {nvt.map((c) => `${c.nr}. ${c.naam}`).join("; ")}.</Text> : null}
              </View>
            )
          })}

          <Text style={s.disclaimer}>
            Een collega beslist. Deze lijst keurt niets goed of af. Het portaal vult in wat het zelf kan nagaan, met de bron en de datum erbij; de rest vult een collega in. Een waarschuwing van het portaal kan worden afgetekend met een toelichting en blijft zichtbaar. Dit is de stand op het moment dat het rapport is gemaakt.
          </Text>
        </View>
        <View style={s.voet} fixed>
          <Text>Lange & Partners, vertrouwelijk</Text>
          <Text render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
        </View>
      </Page>
    </Document>
  )
}
