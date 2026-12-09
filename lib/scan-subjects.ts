// The persons and companies of an aanvraag that are checked: who they are and
// how they are derived from what the applicant filled in. Apart from the scan
// itself (lib/reputation-scan.ts) so the checklist (lib/checks) can ask the
// registers about the same subjects without loading the AI part.

export interface ScanSubject {
  type: "natural_person" | "legal_entity" | "both"
  fullName: string
  dob?: string
  city?: string
  address?: string
  company?: string
  kvkNummer?: string
  role?: string
  sector?: string
  loanAmount?: string
  coApplicant?: string
  /**
   * De achternaam zoals de aanvrager hem zelf heeft ingevuld, los van de
   * voornaam. De registers matchen op de EXACTE achternaam, dus die willen we
   * niet terugraden uit de samengevoegde naam: een misser daar levert stil
   * "geen registratie" op bij iemand die er wél in staat.
   */
  surname?: string
}

/** Firestore rejects `undefined`; drop those keys before persisting a subject. */
export function cleanSubject(subject: ScanSubject): ScanSubject {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(subject)) {
    if (value !== undefined) out[key] = value
  }
  return out as unknown as ScanSubject
}

/**
 * Build the list of subjects to scan from an aanvraag. Each subject gets its OWN
 * full check with a type-appropriate search scope:
 *  - particulier: the applicant + each co-applicant, as separate natural persons.
 *  - bedrijf: the company (legal entity) + each representative as a natural person.
 */
export function deriveSubjects(data: Record<string, unknown>): ScanSubject[] {
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined)
  const naam = str(data.naam)
  const medeNaam = str(data.medeNaam)
  // Het portaal bewaart voor- en achternaam apart; gebruik die in plaats van de
  // samengevoegde naam waar dat kan.
  const achternaam = str(data.achternaam)
  const medeAchternaam = str(data.medeAchternaam)
  const bedrijfsnaam = str(data.bedrijfsnaam)
  const adres = str(data.adres)
  const loanAmount = str(data.leningBedrag)
  const isCompany = str(data.aanvragerType) !== "Particulier" && !!bedrijfsnaam

  const subjects: ScanSubject[] = []
  if (isCompany) {
    subjects.push({
      type: "legal_entity",
      fullName: bedrijfsnaam!,
      company: bedrijfsnaam,
      kvkNummer: str(data.kvkNummer),
      address: adres,
      sector: "vastgoed",
      loanAmount,
    })
    if (naam) subjects.push({ type: "natural_person", fullName: naam, surname: achternaam, dob: str(data.geboortedatum), company: bedrijfsnaam, role: "vertegenwoordiger / DGA", loanAmount })
    if (medeNaam) subjects.push({ type: "natural_person", fullName: medeNaam, surname: medeAchternaam, dob: str(data.medeGeboortedatum), company: bedrijfsnaam, role: "medevertegenwoordiger", loanAmount })
  } else {
    if (naam) subjects.push({ type: "natural_person", fullName: naam, surname: achternaam, dob: str(data.geboortedatum), loanAmount })
    if (medeNaam) subjects.push({ type: "natural_person", fullName: medeNaam, surname: medeAchternaam, dob: str(data.medeGeboortedatum), loanAmount })
  }
  return subjects.map(cleanSubject)
}
