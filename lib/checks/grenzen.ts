// The limits the rules of the checklist judge by. One place, so a limit is
// changed here and nowhere else. Olivier decides them.
//
// LTV: what the firm says on its own site (2026-12-09, for example
// app/hypotheek-zonder-jaarcijfers and app/onderhandse-hypotheek): "doorgaans
// tot 70% van de marktwaarde en maximaal 75%, inclusief een eventuele
// bestaande hypotheek". Up to 70% is ordinary, up to 75% asks for a look,
// above 75% stops.
export const LTV_GOED_TOT = 70
export const LTV_MAXIMUM = 75

// How old a valuation report may be, in months. PROVISIONAL: six months is a
// usual term in the market and was not given by the firm. Confirm with
// Olivier (open point on the wiki page Tech/Leningnemer Check).
export const TAXATIE_MAX_MAANDEN = 6
