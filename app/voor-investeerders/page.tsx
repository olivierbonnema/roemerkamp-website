import type { Metadata } from 'next'
import { ProductPage } from '@/components/product/product-page'
import { FactGrid, FaqAndContact, PageSection, PhotoSection, PillLink, Point, StepRow, Text, TwoColumns } from '@/components/product/page-blocks'
import type { Fact, Step } from '@/components/product/page-blocks'
import type { FaqItem } from '@/lib/product-content'
import { pageMetadata } from '@/lib/seo'

// "Voor investeerders", the product page for investors.
//
// Short on purpose (Olivier, 30 November 2026: far more minimal, like the home
// page; no tables; nothing twice). The figures stand in the grid, once.
//
// 2 December 2026, feedback of the partners passed on by Olivier: the return is
// "Van 6% tot 9% per jaar", the loan-to-value "Gemiddeld 65%" with "Tussen de
// 40% en maximaal 75%" under it, and "Hoe het werkt" is their text, followed by
// the sentence on eight years.
//
// The risks stay on the page in full, right beside the security: a page that
// offers a return has to name what can go wrong as plainly as what protects
// the investor. What was cut from the risks is only what we do to limit them.

export const metadata: Metadata = pageMetadata({
  path: "/voor-investeerders",
  title: "Investeren in vastgoedleningen",
  description: "Investeren in vastgoedleningen vanaf €100.000, hypothecair gedekt op Nederlands vastgoed. Rendement van 6% tot 9% per jaar. Inclusief de risico's.",
})

const feiten: Fact[] = [
  { label: 'Rendement', value: 'Van 6% tot 9% per jaar', note: 'Een vaste rente. Het percentage verschilt per lening en hangt af van het risico.' },
  { label: 'Uitkering', value: 'Maandelijks', note: 'Via een onafhankelijke Stichting.' },
  { label: 'Inleg', value: 'Vanaf €100.000 per lening', note: 'Geheel of samen met andere investeerders.' },
  { label: 'Looptijd', value: '6 tot 60 maanden', note: 'Aan het einde ontvangt u de hoofdsom terug.' },
  { label: 'Loan-to-value', value: 'Gemiddeld 65%', note: 'Tussen de 40% en maximaal 75%, berekend over de totale schuld op het pand.' },
  { label: 'Zekerheid', value: '1e of opvolgend hypotheekrecht', note: 'Op vastgoed in Nederland, ingeschreven bij het Kadaster.' },
]

const stappen: Step[] = [
  { title: 'Kennismaking', text: 'Wij bespreken het bedrag dat u beschikbaar heeft, de looptijd die u zoekt en of u investeert in privé of vanuit een vennootschap.' },
  { title: 'De aanvraag', text: 'U ziet elke aanvraag, met het onderpand, de loan-to-value, de leningnemer, de exit, de rente en de risico\'s.' },
  { title: 'Uw beslissing', text: 'U kiest zelf of u meedoet, zolang er plek is in de lening.' },
  { title: 'Storting en notaris', text: 'U stort bij de Stichting. De notaris laat de hypotheekakte tekenen, schrijft die in bij het Kadaster en keert uit.' },
  { title: 'Rente en aflossing', text: 'U ontvangt de rente maandelijks. Aan het einde lost de leningnemer af en ontvangt u uw inleg terug.' },
]

// Only what the page above does not say (the rule of 19 November 2026).
const faq: FaqItem[] = [
  {
    vraag: 'Voor wie is investeren in vastgoedleningen geschikt?',
    antwoord: 'Voor vermogende particulieren, familievermogens en vennootschappen die een deel van hun vermogen willen inzetten in een belegging die niet met de beurs meebeweegt, gedekt is door tastbaar onderpand en een vooraf vastgestelde rente oplevert.',
  },
  {
    vraag: 'Hoe wordt de waarde van het onderpand bepaald?',
    antwoord: 'Doorgaans met een taxatierapport van een onafhankelijke taxateur. Dat rapport nemen wij niet zomaar over. Wij beoordelen het zelf kritisch. Alleen bij een lage loan-to-value kan de WOZ-waarde volstaan.',
  },
  {
    vraag: 'Wat is een rentedepot?',
    antwoord: 'Bij sommige leningen wordt bij de start een rentedepot gevormd. Dat is een bedrag dat apart wordt gezet en waaruit uw rente elke maand wordt betaald. U ontvangt de rente dan ook als de leningnemer in die periode geen inkomsten heeft, bijvoorbeeld tijdens een verbouwing.',
  },
  {
    vraag: 'Hoe zit het fiscaal?',
    antwoord: 'Voor een particuliere investeerder valt de lening doorgaans in box 3. Investeert u vanuit een vennootschap, dan is de rente winst van de vennootschap. Bespreek uw situatie met uw fiscalist.',
  },
  {
    vraag: 'Staat Lange & Partners onder toezicht?',
    antwoord: 'Lange & Partners heeft een AFM-vergunning voor bemiddeling. Wij brengen leningnemer en investeerder bij elkaar en de investeerder verstrekt de lening. De registraties staan op de pagina Nadere informatie.',
  },
]

export default function VoorInvesteerdersPage() {
  return (
    <ProductPage
      href="/voor-investeerders"
      breadcrumb="Voor investeerders"
      title="Investeren in vastgoedleningen"
      intro="Een vaste rente, maandelijks uitgekeerd en hypothecair gedekt op Nederlands vastgoed. Elke lening is vooraf door ons beoordeeld en u beslist per lening."
      image={{ src: '/images/voor-investeerders-home.jpg', alt: 'Overleg op het kantoor van Lange & Partners in Haarlem', position: 'center 40%' }}
      primary={{ href: '/contact', label: 'Kennismaken' }}
      faq={faq}
    >
      <PageSection id="rendement" heading="In het kort">
        <FactGrid items={feiten} />
      </PageSection>

      <PhotoSection
        id="hoe"
        heading="Hoe het werkt"
        photoSide="right"
        image={{ src: '/images/over-ons-section.jpg', alt: 'Het kantoor van Lange & Partners aan de Wilhelminastraat in Haarlem' }}
      >
        <Text>
          Iemand zoekt een financiering die een bank niet wil of kan verstrekken. Vervolgens wordt deze
          financieringsaanvraag bij Lange &amp; Partners ingediend.
        </Text>
        <Text>
          Als de aanvraag voldoet aan de strenge criteria van Lange &amp; Partners, dan wordt deze financiering
          toegezegd.
        </Text>
        <Text>
          Vervolgens kunnen de investeerders inschrijven voor een bedrag van minimaal €100.000. Zij ontvangen
          maandelijks een rentevergoeding.
        </Text>
        <Text>
          Sinds acht jaar brengen wij leningen onder bij investeerders, inmiddels voor meer dan 200 miljoen euro.
          Daarvan is tot op heden nul euro afgeschreven.
        </Text>
        <div className="pt-4">
          <PillLink href="/casussen" label="Bekijk casussen uit de praktijk" />
        </div>
      </PhotoSection>

      <TwoColumns
        left={{
          id: 'zekerheid',
          heading: 'Uw zekerheid',
          children: (
            <>
              <Point title="Het hypotheekrecht.">
                De notaris legt de lening vast in een hypotheekakte en schrijft die in bij het Kadaster. Betaalt de
                leningnemer niet, dan kan het pand worden verkocht en wordt de lening uit de opbrengst terugbetaald.
                Staat er een hypotheek vóór u, meestal van een bank, dan wordt die eerst afgelost.
              </Point>
              <Point title="De buffer.">
                De loan-to-value is de totale schuld op het pand, gedeeld door de waarde. Bij 70% kan de waarde met
                30% dalen voordat de opbrengst van een verkoop niet meer genoeg is om de schuld af te lossen.
              </Point>
              <Point title="De Stichting.">
                U stort bij een onafhankelijke Stichting en de notaris keert uit. Rente en aflossing lopen ook via de
                Stichting. Er gaat nooit geld rechtstreeks tussen leningnemer en investeerder.
              </Point>
            </>
          ),
        }}
        right={{
          id: 'risico',
          heading: "De risico's",
          children: (
            <>
              <Text>Een vastgoedlening is geen spaarrekening. Het rendement is hoger omdat u een risico loopt.</Text>
              <Point title="Waardedaling.">Daalt de waarde van het pand sterk, dan wordt de buffer kleiner.</Point>
              <Point title="Vertraging.">
                Een verkoop of herfinanciering kan langer duren dan gepland. In overleg met u kan de lening worden
                verlengd. De rente loopt dan door.
              </Point>
              <Point title="Wanbetaling.">
                Betaalt de leningnemer niet, dan kan het onderpand worden verkocht. Dat kost tijd en de opbrengst kan
                lager zijn dan de taxatiewaarde.
              </Point>
              <Point title="Looptijd en spreiding.">
                Uw inleg zit vast voor de looptijd. U kunt niet tussentijds uitstappen, tenzij de leningnemer vervroegd
                aflost. Spreiding over meerdere leningen beperkt het risico van één lening.
              </Point>
              <Point title="Geen garantie.">
                Het rendement hangt af van de betaling door de leningnemer en de waarde van het onderpand. Het is geen
                spaarproduct en valt niet onder een garantiestelsel.
              </Point>
              <Text>U moet het bedrag voor de looptijd kunnen missen en het risico van de lening kunnen dragen.</Text>
            </>
          ),
        }}
      />

      <PageSection id="proces" heading="Zo verloopt het">
        <StepRow items={stappen} />
      </PageSection>

      <FaqAndContact faq={faq} contact={{ heading: 'Kennismaken?', action: { href: '/contact', label: 'Neem contact op' } }} />
    </ProductPage>
  )
}
