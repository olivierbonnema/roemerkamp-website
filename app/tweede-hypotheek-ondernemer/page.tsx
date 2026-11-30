import type { Metadata } from 'next'
import { SituationPage } from '@/components/product/situation-page'
import { MoreLink, PageSection, Text, TopicGrid, TwoColumns } from '@/components/product/page-blocks'
import type { Topic } from '@/components/product/page-blocks'
import { PAGINAS } from '@/lib/product-content'
import { pageMetadata } from '@/lib/seo'

// "Tweede hypotheek", a situation page in the short set-up of 30 November
// 2026. Every sentence comes from the page as it was. Cut: the sentence that
// said what the page holds, the sentence on the termsheet (on the product
// page), the worked example with made-up figures (the article on the LTV
// explains it, and the page now links to it), and of "Waarom de bank afwijst"
// the two reasons that are the subject of other situation pages (inkomen,
// drie jaar jaarcijfers). The two that are about a second mortgage stayed, as
// sentences. The sentence on the looptijd stayed: "looptijd tweede hypotheek"
// is a search term of this page.

export const metadata: Metadata = pageMetadata({
  path: "/tweede-hypotheek-ondernemer",
  title: "Tweede hypotheek op bedrijfspand of beleggingspand",
  brand: false,
  description: "Overwaarde in uw bedrijfspand of beleggingspand benutten? Een tweede hypotheek zonder bank vanaf €200.000, beoordeeld op betaalbaarheid, onderpand en exit.",
})

const waarvoor: Topic[] = [
  {
    title: 'Liquiditeit voor uw bedrijf of een investering',
    text: 'Werkkapitaal, een overname of een investering in de onderneming, zonder dat u uw woning of pand hoeft te verkopen.',
  },
  {
    title: 'Een verbouwing of uitbreiding',
    text: 'Financiering van een verbouwing van uw woning, beleggingspand of bedrijfspand, als de bank de hypotheek niet wil verhogen.',
  },
  {
    title: 'Overbrugging bij de aankoop van nieuw vastgoed',
    text: 'De overwaarde in uw huidige pand als zekerheid voor de aankoop van het volgende, totdat de verkoop of de definitieve financiering rond is.',
  },
  {
    title: 'Herfinanciering van een dure lening',
    text: 'Een ongedekte zakelijke lening of een krediet met een hoge rente vervangen door een lening met vastgoed als zekerheid.',
  },
  {
    title: 'Aankoop van een tweede pand of beleggingsobject',
    text: 'De overwaarde in het ene pand inzetten als eigen inbreng of als extra zekerheid voor het volgende.',
  },
]

// Only questions the page itself does not answer.
const faq = [
  {
    vraag: 'Moet mijn bank toestemming geven voor een tweede hypotheek?',
    antwoord: 'Dat hangt af van de voorwaarden van uw eerste hypotheek. Veel hypotheekakten vereisen toestemming van de eerste hypotheekhouder voor een tweede inschrijving. Is dat bij u het geval, dan staat die toestemming als voorwaarde in de termsheet en moet zij vóór het passeren binnen zijn.',
  },
  {
    vraag: 'Hoe snel kan een tweede hypotheek worden geregeld?',
    antwoord: 'Bij een volledige aanvraag en een duidelijk onderpand rekenen wij op één tot drie weken tot het passeren. Is toestemming van de eerste hypotheekhouder nodig, dan bepaalt de reactietijd van die bank mede de doorlooptijd.',
  },
]

export default function TweedeHypotheekOndernemerPage() {
  return (
    <SituationPage
      href="/tweede-hypotheek-ondernemer"
      breadcrumb="Tweede hypotheek"
      title="Tweede hypotheek voor ondernemers en beleggers"
      intro="Overwaarde in uw woning of beleggingspand benutten zonder de bestaande bankhypotheek aan te passen. Een lening met een 2e hypotheekrecht, beoordeeld op betaalbaarheid, onderpand en exit in plaats van langs de norm van de bank. Van €200.000 tot €5.000.000, 6 tot 60 maanden."
      image={{ src: '/images/bericht-3-haarlem.jpg', alt: 'De Grote Markt in Haarlem', position: 'center 45%' }}
      faq={faq}
    >
      <TwoColumns
        left={{
          id: 'wat',
          heading: 'Wat is een tweede hypotheek?',
          children: (
            <>
              <Text>
                Een tweede hypotheek is een lening met een 2e hypotheekrecht. Dat wordt bij het Kadaster ingeschreven
                achter de hypotheek van uw bank, die gewoon blijft doorlopen. U gebruikt de overwaarde, het verschil
                tussen de marktwaarde van het pand en de eventuele hypotheekschuld, als zekerheid voor de nieuwe lening.
              </Text>
              <Text>
                Bij Lange &amp; Partners komt het geld van een particuliere investeerder. De looptijd is 6 tot 60
                maanden. Aan het einde lost u af uit verkoop, uit een verhoging van de eerste hypotheek bij de bank of
                uit eigen middelen.
              </Text>
              <Text>
                De bank werkt vaak niet mee. Box 3-schulden, zakelijke verplichtingen en de bestaande hypotheek wegen mee
                in de bancaire toets en beperken de ruimte. Een verliesjaar of een lopende betalingsregeling leidt bij de
                bank regelmatig tot een afwijzing. Wij beoordelen dit per situatie, in samenhang met het onderpand en de
                exit.
              </Text>
            </>
          ),
        }}
        right={{
          id: 'hoeveel',
          heading: 'Hoeveel kunt u lenen? De LTV telt alles mee',
          children: (
            <>
              <Text>
                Bij een tweede hypotheek telt niet alleen de nieuwe lening, maar alles wat vóór ons in het Kadaster
                staat. De loan-to-value berekenen wij over de totale schuld op het pand, dus de bestaande hypotheek plus
                de tweede hypotheek, gedeeld door de marktwaarde. Die totale schuld blijft doorgaans binnen 70%,
                maximaal 75%.
              </Text>
              <p>
                <MoreLink href={PAGINAS.ltv.href} label="Het bericht over de tweede hypotheek en de LTV" />
              </p>
            </>
          ),
        }}
      />

      <PageSection id="waarvoor" heading="Waarvoor ondernemers een tweede hypotheek gebruiken">
        <TopicGrid items={waarvoor} />
      </PageSection>
    </SituationPage>
  )
}
