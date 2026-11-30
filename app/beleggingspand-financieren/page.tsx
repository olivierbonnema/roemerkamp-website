import type { Metadata } from 'next'
import { SituationPage } from '@/components/product/situation-page'
import { PageSection, Text, TopicGrid } from '@/components/product/page-blocks'
import type { Topic } from '@/components/product/page-blocks'
import { pageMetadata } from '@/lib/seo'

// "Beleggingspand of bedrijfspand", a situation page in the short set-up of
// 30 November 2026. Every fact comes from the page as it was. Cut: the
// sentence that said what the page holds and the worked example with made-up
// figures. The table "Beleggingspand / Bedrijfspand" is now two paragraphs:
// its cells written out as sentences.

export const metadata: Metadata = pageMetadata({
  path: "/beleggingspand-financieren",
  title: "Beleggingspand of bedrijfspand financieren zonder bank",
  brand: false,
  description: "Tijdelijke verhuurhypotheek of bedrijfshypotheek voor woningen, winkels en bedrijfsruimten. Beoordeeld op marktwaarde, huur en exit. Vanaf €200.000.",
})

const bank: Topic[] = [
  {
    title: 'Verhuurde woningen passen niet meer in het bankbeleid',
    text: 'Banken bouwen hun portefeuille verhuurde woningen af of stellen zwaardere eisen aan de verhouding tussen huur en rente. Een pand met een goede huurder en een normale loan-to-value krijgt dan toch nee.',
  },
  {
    title: 'Het inkomen van de eigenaar telt zwaarder dan het pand',
    text: 'Bij een particuliere belegger of een BV met weinig historie toetst de bank op inkomen en jaarcijfers, niet op wat het pand zelf opbrengt.',
  },
  {
    title: 'Bedrijfspanden vragen specialistische beoordeling',
    text: 'Kantoren, winkels en bedrijfsruimten vragen een oordeel over courantheid, leegstandsrisico en alternatieve aanwendbaarheid. Banken verwijzen kleinere aanvragen door of nemen ze niet in behandeling.',
  },
  {
    title: 'Tijd',
    text: 'Een zakelijke financiering bij een bank duurt al snel twee maanden. Bij een aankoop met een leveringsdatum of een veiling is dat te lang.',
  },
]

// The two kinds of property. Each sentence is a cell of the table the page had.
const beoordeling: Topic[] = [
  {
    title: 'Beleggingspand (verhuurde woningen)',
    text: 'De waarde is de marktwaarde in verhuurde staat, volgens taxatie. Bij de inkomsten kijken wij naar de huurinkomsten tegenover rente en kosten, met marge. Het risico zit in huurdersverloop, onderhoud en huurregels. De loan-to-value is doorgaans tot 70% van de waarde, maximaal 75%. De exit is verkoop of bankfinanciering na stabilisatie van de verhuur.',
  },
  {
    title: 'Bedrijfspand (kantoor, winkel, bedrijfsruimte)',
    text: 'De waarde is de marktwaarde bij huidig gebruik en, als dat relevant is, bij alternatief gebruik. Bij de inkomsten kijken wij naar het huurcontract, met de looptijd en de huurder, of naar de huur die de eigen onderneming betaalt. Het risico zit in courantheid, locatie, leegstand en alternatieve aanwendbaarheid. De loan-to-value hangt af van de courantheid en is doorgaans lager dan bij woningen. De exit is verkoop, bankfinanciering of aflossing uit de onderneming.',
  },
]

const situaties: Topic[] = [
  {
    title: 'Aankoop van een verhuurde woning of een complex',
    text: 'De bank haakt af of doet er te lang over. Wij beoordelen op de marktwaarde in verhuurde staat en de huurinkomsten, en passeren doorgaans binnen één tot drie weken.',
  },
  {
    title: 'Eigen bedrijfspand kopen in plaats van huren',
    text: 'De onderneming of de holding koopt het pand waarin zij zit. Het hypotheekrecht komt op het pand. De huur die u nu betaalt, dekt de rente.',
  },
  {
    title: 'Herfinanciering van een aflopende lening',
    text: 'De bank verlengt niet of verlaagt de loan-to-value. Wij overbruggen tot verkoop of tot een nieuwe langlopende financiering.',
  },
  {
    title: 'Transformatie of splitsing',
    text: 'Een kantoor naar woningen, een winkel met bovenwoningen splitsen. Tijdelijke financiering tot de nieuwe waarde is gerealiseerd, met een bouwdepot.',
  },
  {
    title: 'Overwaarde in een beleggingspand inzetten',
    text: 'Een tweede hypotheek op een verhuurd pand om het volgende pand te kopen of de onderneming te financieren.',
  },
]

// Only questions the page itself does not answer.
const faq = [
  {
    vraag: 'Kan mijn BV de lening aangaan?',
    antwoord: 'Ja. De vennootschap kan de geldnemer zijn, met een hypotheekrecht op het pand van de BV. Als de dekking in het pand zelf niet toereikend is, kan privévastgoed of een ander pand als extra zekerheid dienen. De fiscale kant stemt u af met uw accountant.',
  },
  {
    vraag: 'Wat als het pand (deels) leegstaat?',
    antwoord: 'Leegstand is geen uitsluitingsgrond, maar weegt mee in de beoordeling. Wij kijken dan naar de verhuurbaarheid, de marktwaarde in lege staat, een lagere loan-to-value en een rentedepot waaruit de rente wordt voldaan totdat het pand verhuurd is.',
  },
  {
    vraag: 'Kan ik meerdere panden als zekerheid inbrengen?',
    antwoord: 'Ja. Wij berekenen de loan-to-value over de totale waarde van alle ingebrachte panden, met aftrek van de bestaande hypotheken. Zo kan een pand met overwaarde de dekking leveren voor de aankoop van een ander pand.',
  },
]

export default function BeleggingspandFinancierenPage() {
  return (
    <SituationPage
      href="/beleggingspand-financieren"
      breadcrumb="Beleggingspand of bedrijfspand"
      title="Beleggingspand of bedrijfspand financieren zonder bank"
      intro="Verhuurde woningen, winkels, kantoren en bedrijfsruimten die de bank niet of niet snel genoeg financiert. Wij beoordelen het pand op marktwaarde, huurinkomsten en exit. Van €200.000 tot €5.000.000, 6 tot 60 maanden."
      image={{ src: '/images/hero-image.jpg', alt: 'Panden aan het Spaarne in Haarlem', position: 'center 45%' }}
      faq={faq}
    >
      <PageSection id="bank" heading="Waarom de bank terughoudend is">
        <Text className="mt-6 max-w-3xl">
          Bij een beleggingspand of een bedrijfspand is het pand zelf de hoofdrolspeler. Wat is het waard, wat brengt het
          op en hoe courant is het? Banken toetsen steeds vaker op de eigenaar in plaats van op het pand, of bedienen dit
          segment niet meer.
        </Text>
        <TopicGrid items={bank} columns={4} />
      </PageSection>

      <PageSection id="beoordeling" heading="Hoe wij een beleggingspand of bedrijfspand beoordelen">
        <Text className="mt-6 max-w-3xl">
          Wij beoordelen het pand op zijn eigen merites. De drie vragen zijn dezelfde als bij al onze financieringen,
          is de rente te dragen, wat is het onderpand waard en hoe eindigt de lening, maar de invulling verschilt per
          type pand.
        </Text>
        <TopicGrid items={beoordeling} columns={2} />
      </PageSection>

      <PageSection id="situaties" heading="Veelvoorkomende situaties">
        <TopicGrid items={situaties} />
      </PageSection>
    </SituationPage>
  )
}
