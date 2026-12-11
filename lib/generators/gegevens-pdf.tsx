"use client"

import React from "react"
import { Document, Page, Text, View, StyleSheet, Font } from "@react-pdf/renderer"
import { DISCLAIMER, type Overzicht, type StukBlok, type StukGroep } from "../stukken-weergave"

// The Gegevensoverzicht as a pdf: what was read from the documents of an
// aanvraag, per document. Made in the browser, the same way as the pdf of a
// background check (lib/generators/check-pdf.tsx). The look follows the
// overview the old service made (wiki: Tech/AI Dossier & Document Coverage):
// a navy band at the top, one typeface, label and value next to each other.

Font.register({
  family: "Calibri",
  fonts: [
    { src: "/fonts/Carlito-Regular.ttf", fontWeight: "normal" },
    { src: "/fonts/Carlito-Bold.ttf", fontWeight: "bold" },
  ],
})

const C = { navy: "#1E3A5F", oranje: "#F75D20", grey: "#777777", black: "#222222", rule: "#E5E5E5", amber: "#92400E" }

const s = StyleSheet.create({
  // The band starts at the edge of the first page; later pages keep a margin.
  page: { paddingTop: 40, paddingBottom: 56, paddingHorizontal: 0, fontFamily: "Calibri", fontSize: 10, color: C.black, lineHeight: 1.4 },
  band: { backgroundColor: C.navy, paddingVertical: 26, paddingHorizontal: 48, marginTop: -40, marginBottom: 22 },
  bandKlein: { color: "#C9D3E0", fontSize: 9 },
  bandTitel: { color: "#FFFFFF", fontSize: 20, fontWeight: "bold", marginTop: 2 },
  bandNaam: { color: "#FFFFFF", fontSize: 11, marginTop: 4 },
  body: { paddingHorizontal: 48 },
  blok: { marginBottom: 14 },
  kop: { fontSize: 11.5, fontWeight: "bold", color: C.navy, borderBottomWidth: 1, borderBottomColor: C.oranje, paddingBottom: 3 },
  bestand: { fontSize: 8, color: C.grey, marginTop: 2, marginBottom: 3 },
  opmerking: { fontSize: 8.5, color: C.amber, marginBottom: 2 },
  rij: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: C.rule, paddingVertical: 3 },
  label: { width: "40%", color: C.grey, fontSize: 9.5, paddingRight: 8 },
  waarde: { width: "60%", fontSize: 9.5 },
  regel: { fontSize: 9.5, marginBottom: 2 },
  groep: { marginTop: 4, marginBottom: 8 },
  groepKop: { fontSize: 13, fontWeight: "bold", color: C.black },
  groepAdres: { fontSize: 9.5, color: C.grey },
  lijstKop: { fontSize: 10.5, fontWeight: "bold", color: C.navy, marginTop: 8, marginBottom: 4 },
  disclaimer: { fontSize: 8.5, color: C.grey, marginTop: 10 },
  voet: { position: "absolute", bottom: 24, left: 48, right: 48, flexDirection: "row", justifyContent: "space-between", fontSize: 8, color: C.grey },
})

const datum = (ms: number | null) => (ms ? new Date(ms).toLocaleDateString("nl-NL", { day: "numeric", month: "long", year: "numeric" }) : "")

function Blok({ b }: { b: StukBlok }) {
  return (
    <View style={s.blok} wrap={b.rijen.length > 14}>
      <Text style={s.kop}>{b.titel}</Text>
      <Text style={s.bestand}>{b.bestand}{b.zonderAi ? ", met vaste regels uit het stuk gehaald, zonder AI" : ""}</Text>
      {b.opmerkingen.map((o) => <Text key={o} style={s.opmerking}>{o}</Text>)}
      {b.rijen.map((r) => (
        <View key={r.naam} style={s.rij} wrap={false}>
          <Text style={s.label}>{r.naam}</Text>
          <View style={s.waarde}>
            {r.regels ? r.regels.map((regel, i) => <Text key={i} style={s.regel}>{regel}</Text>) : <Text>{r.waarde}</Text>}
          </View>
        </View>
      ))}
    </View>
  )
}

// `groepen`: with several onderpanden, the same blocks per onderpand (lib/stukken-weergave.ts perOnderpand).
export function GegevensPDF({ naam, overzicht, groepen, gelezenOp }: { naam: string; overzicht: Overzicht; groepen?: StukGroep[] | null; gelezenOp: number | null }) {
  return (
    <Document title={`Gegevensoverzicht - ${naam}`}>
      <Page size="A4" style={s.page}>
        <View style={s.band}>
          <Text style={s.bandKlein}>Lange & Partners</Text>
          <Text style={s.bandTitel}>Gegevensoverzicht</Text>
          <Text style={s.bandNaam}>{naam}{gelezenOp ? `, gelezen op ${datum(gelezenOp)}` : ""}</Text>
        </View>
        <View style={s.body}>
          {groepen ? groepen.map((g) => (
            <View key={g.titel}>
              <View style={s.groep} wrap={false}>
                <Text style={s.groepKop}>{g.titel}</Text>
                {g.adres ? <Text style={s.groepAdres}>{g.adres}</Text> : null}
              </View>
              {g.blokken.length === 0
                ? <Text style={[s.regel, s.blok]}>Over dit onderpand zijn geen gegevens uit de stukken gelezen.</Text>
                : g.blokken.map((b) => <Blok key={b.id} b={b} />)}
            </View>
          )) : overzicht.blokken.map((b) => <Blok key={b.id} b={b} />)}
          {overzicht.herkend.length > 0 && (
            <View style={s.blok} wrap={false}>
              <Text style={s.lijstKop}>Herkend, zonder gegevens om te lezen</Text>
              {overzicht.herkend.map((h) => <Text key={h.naam} style={s.regel}>{h.naam} ({h.soort})</Text>)}
            </View>
          )}
          {overzicht.aiUit.length > 0 && (
            <View style={s.blok}>
              <Text style={s.lijstKop}>Niet gelezen, want het lezen door de AI staat uit</Text>
              {overzicht.aiUit.map((naam) => <Text key={naam} style={s.regel}>{naam}</Text>)}
            </View>
          )}
          {overzicht.nietGelezen.length > 0 && (
            <View style={s.blok}>
              <Text style={s.lijstKop}>Niet gelezen</Text>
              {overzicht.nietGelezen.map((n) => <Text key={n.naam} style={s.regel}>{n.naam}: {n.reden}</Text>)}
            </View>
          )}
          <Text style={s.disclaimer}>{DISCLAIMER}</Text>
        </View>
        <View style={s.voet} fixed>
          <Text>Lange & Partners, vertrouwelijk</Text>
          <Text render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
        </View>
      </Page>
    </Document>
  )
}
