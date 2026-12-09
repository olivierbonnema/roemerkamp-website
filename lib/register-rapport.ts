// The report of an achtergrondcheck when the search on the internet by the AI
// is switched off (lib/ai-schakelaars.ts): what the three registers answered,
// in the shape the screens and the pdf already show.
//
// Olivier, 2026-12-09: with no credit at the supplier of the AI a check ended
// in a failure and threw away the answers of the registers. Now the check
// asks the registers and reports those. The weights are the ones the prompt
// of the scan gave the model for register facts (lib/cir.ts, lib/ccbr.ts,
// lib/sanctions-screen.ts): nothing here is new policy.
//
// A report made here never says the background is clean. Its status is
// REGISTERS_ONLY when the registers have nothing, and it says in its first
// sentence that news, court cases and regulators were not searched.
//
// Plain logic, no network.

import { sanctieOordeel, zoekwijzeExact, type Niveau, type Registers } from "@/lib/register-oordeel"
import type { TopicSoort } from "@/lib/sanctions-screen"

interface Bevinding {
  severity: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | "INFO"
  category: string
  subjectMatched: string
  matchConfidence: "HIGH" | "MEDIUM" | "LOW"
  facts: string
  sourceUrl: string
  sourceOutlet: string
  sourceDate: string
  paywalled: boolean
}

const ZWAARTE: Record<Bevinding["severity"], number> = { CRITICAL: 5, HIGH: 4, MEDIUM: 3, LOW: 2, INFO: 1 }
const ZEKER: Record<Niveau, Bevinding["matchConfidence"]> = { treffer: "HIGH", mogelijk: "MEDIUM", zwak: "LOW" }

const LIJST_NAAM: Record<TopicSoort, string> = {
  sanctie: "een sanctielijst",
  opsporing: "een opsporingslijst of een lijst van strafzaken",
  pep: "een lijst van politiek prominente personen",
  rca: "een lijst van familie en naaste relaties van politiek prominente personen",
  toezicht: "een lijst van maatregelen en waarschuwingen van toezichthouders",
}

function ernstVanLijst(soort: TopicSoort, niveau: Niveau): Bevinding["severity"] {
  // A politically exposed person is not adverse in itself.
  if (soort === "pep" || soort === "rca") return "INFO"
  if (soort === "toezicht") return niveau === "zwak" ? "MEDIUM" : "HIGH"
  return niveau === "treffer" ? "CRITICAL" : niveau === "mogelijk" ? "HIGH" : "MEDIUM"
}

/**
 * The result of a check on one subject from the registers alone. `r` holds
 * null for a register that was not asked or did not answer.
 */
export function rapportZonderAi(subject: { type: string; fullName: string; dob?: string; company?: string }, r: Registers, vandaag = new Date().toISOString().slice(0, 10)): Record<string, unknown> {
  const naam = subject.type === "legal_entity" ? subject.company || subject.fullName : subject.fullName
  const persoon = subject.type === "natural_person"
  const bevindingen: Bevinding[] = []
  const handmatig: string[] = [
    "Zoekopdrachten op internet (nieuws, rechtszaken, toezichthouders, bedrijfsnetwerk) zijn niet gedaan: de AI staat uit. Zoek zo nodig zelf.",
  ]
  const regels: string[] = []

  /* sanctions, PEP and the other lists */
  if (r.sancties) {
    const { oordelen, naamgenoten } = sanctieOordeel(subject, r.sancties)
    for (const o of oordelen) {
      const hoe = o.niveau === "treffer" ? "Treffer, naam en geboortedatum komen overeen," : o.niveau === "mogelijk" ? "Mogelijke treffer" : "Een naam die erop lijkt"
      bevindingen.push({
        severity: ernstVanLijst(o.soort, o.niveau),
        category: "sanctie_pep",
        subjectMatched: o.namen.join(", "),
        matchConfidence: ZEKER[o.niveau],
        facts: `${hoe} op ${LIJST_NAAM[o.soort]}: ${o.namen.join(", ")}.${o.niveau === "treffer" ? "" : " Vergelijk geboortedatum en land in OpenSanctions."}`,
        sourceUrl: "https://www.opensanctions.org/",
        sourceOutlet: "OpenSanctions",
        sourceDate: r.sancties.checkedAt.slice(0, 10),
        paywalled: false,
      })
      if (o.soort === "pep" || o.soort === "rca") handmatig.push("Is dit dezelfde persoon, dan is verscherpt cliëntenonderzoek nodig (Wwft art. 8): uitvoeren en vastleggen.")
    }
    regels.push(oordelen.length
      ? `Sanctie- en PEP-lijsten: ${oordelen.length} ${oordelen.length === 1 ? "bevinding" : "bevindingen"}, zie hieronder.`
      : `Sanctie- en PEP-lijsten: geen treffer${naamgenoten ? ` (${naamgenoten} ${naamgenoten === 1 ? "naamgenoot" : "naamgenoten"} met een andere geboortedatum niet meegeteld)` : ""}.`)
  } else {
    regels.push("Sanctie- en PEP-lijsten: niet geraadpleegd.")
    handmatig.push("De screening op sanctie- en PEP-lijsten is niet gelukt: handmatig uitvoeren.")
  }

  /* curatele and bewind: a person only */
  if (r.curatele) {
    const vol = r.curatele.treffers.filter((t) => t.volledigeMatch)
    for (const t of vol) {
      const curatele = /curatele/i.test(t.soortRegister)
      const loopt = t.actief !== false
      bevindingen.push({
        severity: !loopt ? "MEDIUM" : curatele && t.actief === true ? "CRITICAL" : "HIGH",
        category: "civiel",
        subjectMatched: t.naam,
        matchConfidence: "HIGH",
        facts: !loopt
          ? `Eerdere ${curatele ? "curatele" : "bewindvoering"}, geëindigd${t.datumEinde ? ` op ${t.datumEinde}` : ""}.`
          : curatele
            ? `Staat onder curatele${t.actief === undefined ? " (of dit nog loopt is niet vast te stellen)" : ""} en kan niet zelf geldig tekenen.${t.grond ? ` Grond: ${t.grond}.` : ""}`
            : `Staat onder bewind${t.actief === undefined ? " (of dit nog loopt is niet vast te stellen)" : ""}: de bewindvoerder tekent mee.${t.grond ? ` Grond: ${t.grond}.` : ""}`,
        sourceUrl: "",
        sourceOutlet: "Centraal Curatele- en Bewindregister",
        sourceDate: r.curatele.checkedAt.slice(0, 10),
        paywalled: false,
      })
    }
    regels.push(vol.length ? `Curatele- en bewindregister: ${vol.length} ${vol.length === 1 ? "registratie" : "registraties"}, zie hieronder.` : "Curatele- en bewindregister: geen registratie.")
  } else if (persoon) {
    regels.push("Curatele- en bewindregister: niet geraadpleegd.")
  }

  /* insolvency */
  if (r.insolventie) {
    const exact = zoekwijzeExact(r.insolventie)
    for (const p of r.insolventie.publicaties) {
      const failliet = p.soort === "Faillissement"
      const waar = [p.publicatienummer, p.rechtbank].filter(Boolean).join(", ")
      bevindingen.push({
        severity: p.actief === false ? "MEDIUM" : failliet && p.actief === true ? "CRITICAL" : "HIGH",
        category: "faillissement",
        subjectMatched: p.naam || naam,
        matchConfidence: exact ? (p.actief === null ? "MEDIUM" : "HIGH") : "LOW",
        facts:
          `${p.soort}${p.actief === false ? ", geëindigd" : p.actief === true ? ", loopt" : ", of dit nog loopt is niet vast te stellen"}${waar ? ` (${waar})` : ""}.` +
          `${p.status ? ` Laatste publicatie: ${p.status}.` : ""}` +
          `${p.curatorOfBewindvoerder ? ` Curator of bewindvoerder: ${p.curatorOfBewindvoerder}.` : ""}` +
          `${exact ? "" : " Er is op naam gezocht, niet op KvK-nummer: kijk of het om hetzelfde bedrijf gaat."}`,
        sourceUrl: "https://insolventies.rechtspraak.nl/",
        sourceOutlet: "Centraal Insolventieregister",
        sourceDate: r.insolventie.checkedAt.slice(0, 10),
        paywalled: false,
      })
      if (p.actief === null) handmatig.push(`De status van ${p.soort.toLowerCase()} ${p.publicatienummer} bevestigen bij ${p.rechtbank || "de rechtbank"}.`)
    }
    if (r.insolventie.nietGelezen) handmatig.push(`Het insolventieregister noemt nog ${r.insolventie.nietGelezen} ${r.insolventie.nietGelezen === 1 ? "zaak die niet is" : "zaken die niet zijn"} opgehaald: zelf nakijken op insolventies.rechtspraak.nl.`)
    regels.push(r.insolventie.publicaties.length || r.insolventie.nietGelezen
      ? `Insolventieregister: ${r.insolventie.publicaties.length} ${r.insolventie.publicaties.length === 1 ? "zaak" : "zaken"}, zie hieronder.`
      : `Insolventieregister: geen registratie${exact ? "" : " op de naam; zonder KvK-nummer is dat geen zekerheid"}.`)
  } else {
    regels.push("Insolventieregister: niet geraadpleegd.")
  }

  bevindingen.sort((a, b) => ZWAARTE[b.severity] - ZWAARTE[a.severity])
  const geraadpleegd = [r.sancties, r.curatele, r.insolventie].filter(Boolean).length
  const zwaar = bevindingen.filter((b) => ZWAARTE[b.severity] >= 3)
  const scanStatus = geraadpleegd === 0
    ? "INSUFFICIENT_DATA"
    : zwaar.some((b) => b.matchConfidence === "HIGH")
      ? "ADVERSE_FOUND"
      : bevindingen.length
        ? "AMBIGUOUS"
        : "REGISTERS_ONLY"

  return {
    scanStatus,
    killSignal: false,
    subjectName: naam,
    scanDate: vandaag,
    sourcesSearched: geraadpleegd,
    adverseHits: zwaar.length,
    topFindings: bevindingen.slice(0, 5).map((b) => ({ severity: b.severity, summary: b.facts, source: b.sourceOutlet })),
    overallAssessment:
      "Alleen de registers zijn geraadpleegd; de zoekopdrachten op internet door de AI staan uit. " +
      regels.join(" ") +
      " Nieuws, rechtszaken en toezichthouders zijn niet doorzocht, dus dit zegt niets over wat daar te vinden is.",
    detailedFindings: bevindingen,
    cleanProfile: "",
    searchAuditTrail: [],
    gapsAndManualChecks: [...new Set(handmatig)],
    zonderAi: true,
  }
}
