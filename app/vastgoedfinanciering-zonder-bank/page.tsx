import type { Metadata } from 'next'
import { ProductPage } from '@/components/product/product-page'
import { FactGrid, FaqAndContact, MoreLink, PageSection, PhotoSection, PillLink, Point, StepRow, Text } from '@/components/product/page-blocks'
import type { Fact, Step } from '@/components/product/page-blocks'
import { BEDRAG, LOOPTIJD, RENTE, FAQ_EIGEN_GELD, FAQ_TAXATIE, FAQ_VERVROEGD, FAQ_VEILIG, FAQ_AANSPREEKPUNT, PAGINAS } from '@/lib/product-content'
import type { FaqItem } from '@/lib/product-content'
import { pageMetadata } from '@/lib/seo'

// "Voor leningnemers", the product page for borrowers.
//
// Short on purpose (Olivier, 30 November 2026: far more minimal, like the home
// page; no tables; nothing twice). The figures stand in the grid, once. What
// the earlier long page explained (which property, the comparison with a
// bank, a worked example, all the steps) is one click away: in the questions
// at the bottom, in the articles under /berichten and in the cases.

export const metadata: Metadata = pageMetadata({
  path: "/vastgoedfinanciering-zonder-bank",
  title: "Vastgoedfinanciering zonder bank | Zakelijke hypotheek",
  brand: false,
  description: "Tijdelijke zakelijke hypotheek van €200.000 tot €5.000.000 met uw vastgoed als zekerheid, rente vanaf 7%. Voorwaarden, kosten en het verloop van een aanvraag.",
})

// Conditions and costs. The amounts and the rate come from lib/product-content.ts,
// so a change there shows here too.
const feiten: Fact[] = [
  { label: 'Leenbedrag', value: BEDRAG },
  { label: 'Looptijd', value: LOOPTIJD, note: 'U lost af aan het einde van de looptijd.' },
  { label: 'Loan-to-value', value: 'Gemiddeld 65%', note: 'Tussen de 40% en maximaal 75% van de marktwaarde. Een bestaande hypotheek telt mee.' },
  { label: 'Zekerheid', value: '1e of opvolgend hypotheekrecht', note: 'Op vastgoed in Nederland, ingeschreven bij het Kadaster.' },
  { label: 'Rente', value: RENTE, note: 'Maandelijks, of vooraf uit een rentedepot.' },
  { label: 'Behandelingskosten', value: '1% van het leenbedrag', note: 'Minimaal €3.000, te betalen bij het passeren.' },
]

// The same five steps as STAPPEN in lib/product-content.ts, one sentence each.
// The long version is the article "Van aanvraag tot passering".
const stappen: Step[] = [
  { title: 'De aanvraag', text: 'U legt uw casus aan ons voor, rechtstreeks of via uw adviseur.' },
  { title: 'De beoordeling', text: 'Wij beoordelen de betaalbaarheid, het onderpand en de exit en controleren de openbare registers.' },
  { title: 'De indicatie en de termsheet', text: 'U ontvangt een indicatie van de mogelijkheden. Na uw akkoord leggen wij alle afspraken vast in de termsheet.' },
  { title: 'De investeerder', text: 'Wij koppelen uw lening aan een of meer particuliere investeerders.' },
  { title: 'De notaris', text: 'U tekent de hypotheekakte. Het hypotheekrecht wordt ingeschreven bij het Kadaster en de lening wordt uitbetaald.' },
]

// Only what the page above does not say (the rule of 19 November 2026).
const faq: FaqItem[] = [
  FAQ_EIGEN_GELD,
  {
    vraag: 'Welk vastgoed komt in aanmerking?',
    antwoord: 'Wij financieren op elk type vastgoed in Nederland, zoals woonpanden, beleggingspanden, bedrijfspanden en vastgoed in ontwikkeling. Doorslaggevend zijn de marktwaarde en de verkoopbaarheid van het onderpand.',
  },
  FAQ_TAXATIE,
  FAQ_VERVROEGD,
  FAQ_VEILIG,
  FAQ_AANSPREEKPUNT,
]

export default function VastgoedfinancieringZonderBankPage() {
  return (
    <ProductPage
      href="/vastgoedfinanciering-zonder-bank"
      breadcrumb="Voor leningnemers"
      title="Vastgoedfinanciering zonder bank"
      intro="Een tijdelijke lening met uw vastgoed als zekerheid, gefinancierd door particuliere investeerders. Wij beoordelen op betaalbaarheid, onderpand en exit in plaats van langs de norm van een bank."
      image={{ src: '/images/nbl-herenhuis.jpg', alt: 'Herenhuis in Nederland' }}
      primary={{ href: '/financieringsaanvraag', label: 'Aanvraag indienen' }}
      secondary={{ href: '/contact', label: 'Stel een vraag' }}
      faq={faq}
    >
      <PageSection id="voorwaarden" heading="Voorwaarden en kosten">
        <FactGrid items={feiten} />
        <Text className="mt-9 max-w-3xl">
          Een deel van de behandelingskosten betaalt u als opstartkosten bij ondertekening van de termsheet. De notaris
          rekent zijn eigen tarief voor de hypotheekakte. Alle kosten staan vooraf in de termsheet.
        </Text>
        <p className="mt-4">
          <MoreLink href={PAGINAS.kosten.href} label="Meer over de kosten" />
        </p>
      </PageSection>

      <PhotoSection
        id="beoordeling"
        heading="Hoe wij beoordelen"
        image={{ src: '/images/voor-leningnemers-home.jpg', alt: 'Gesprek op het kantoor van Lange & Partners in Haarlem', position: 'center 35%' }}
      >
        <Text>
          Wie vastgoed wil financieren en bij de bank vastloopt op inkomen, jaarcijfers of het type pand, kan bij ons
          terecht. Inkomen en jaarcijfers tellen mee, maar niet langs een vaste norm. Wij wegen drie punten in
          samenhang.
        </Text>
        <Point title="De betaalbaarheid.">Kunt u de rente en de kosten dragen, uit inkomen, kasstroom, huur of een rentedepot?</Point>
        <Point title="Het onderpand.">Wat is het vastgoed waard en hoe hoog wordt de totale schuld die erop rust?</Point>
        <Point title="De exit.">Hoe lost u de lening aan het einde af, bijvoorbeeld uit verkoop, een nieuwe hypotheek of eigen middelen?</Point>
        <Text>Zonder vastgoed als zekerheid of zonder zicht op de aflossing financieren wij niet.</Text>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 pt-4">
          <PillLink href="/casussen" label="Bekijk casussen uit de praktijk" />
          <MoreLink href="/situaties" label="Voor welke situaties" />
        </div>
      </PhotoSection>

      <PageSection id="aanvraag" heading="Zo verloopt het">
        <Text className="mt-6 max-w-3xl">
          Vanaf een volledige aanvraag rekenen wij doorgaans op één tot drie weken tot het passeren bij de notaris.
        </Text>
        <StepRow items={stappen} />
        <p className="mt-8">
          <MoreLink href={PAGINAS.proces.href} label="De stappen uitgebreid" />
        </p>
      </PageSection>

      <FaqAndContact faq={faq} contact={{ heading: 'Meer weten?', action: { href: '/financieringsaanvraag', label: 'Aanvraag indienen' } }} />
    </ProductPage>
  )
}
