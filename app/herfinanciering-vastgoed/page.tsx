import type { Metadata } from 'next'
import { SituationPage } from '@/components/product/situation-page'
import { MoreLink, PageSection, Text, TopicGrid, TwoColumns } from '@/components/product/page-blocks'
import type { Topic } from '@/components/product/page-blocks'
import { ANTWOORD_UITLOOP, FAQ_VERVROEGD, PAGINAS } from '@/lib/product-content'
import { pageMetadata } from '@/lib/seo'

// "Herfinanciering", a situation page in the short set-up of 30 November
// 2026. Every sentence comes from the page as it was. Cut: the sentence that
// said what the page holds, of the four steps the two that are the same for
// every financing (beoordeling, indicatie and termsheet; looptijd and exit:
// they are on the product page and in the article the page links to), the
// sentences on the taxatie (a general question, on the product page) and the
// worked example with made-up figures.

export const metadata: Metadata = pageMetadata({
  path: "/herfinanciering-vastgoed",
  title: "Herfinanciering bedrijfspand of beleggingspand zonder bank",
  brand: false,
  description: "Loopt uw financiering af en verlengt de bank niet? Wij herfinancieren bedrijfspanden, beleggingspanden en woningen met hypotheekrecht. Vanaf €200.000.",
})

const wanneer: Topic[] = [
  {
    title: 'Uw lening loopt af en de bank verlengt niet',
    text: 'De einddatum nadert en de bank wil of kan niet verlengen. U heeft een herfinanciering nodig om de aflossing te voldoen en het vastgoed te behouden.',
  },
  {
    title: 'De bank wijst de herfinanciering af',
    text: 'Gewijzigde inkomsten, uw leeftijd of verscherpte acceptatiecriteria. Wij beoordelen de casus opnieuw, op betaalbaarheid, onderpand en exit.',
  },
  {
    title: 'Een dure of knellende lening vervangen',
    text: 'Een ongedekte zakelijke lening, een krediet met een hoge rente of een lening met voorwaarden die niet meer passen, vervangen door een lening met vastgoed als zekerheid.',
  },
  {
    title: 'Overwaarde vrijmaken bij de herfinanciering',
    text: 'Bij een herfinanciering kunt u tegelijk ruimte vrijmaken voor een nieuwe investering of een verbouwing, binnen de loan-to-value.',
  },
]

const bank: Topic[] = [
  {
    title: 'Het inkomen voldoet niet meer aan de normen',
    text: 'Bij verlenging toetst de bank opnieuw. Een gewijzigd of wisselend inkomen leidt dan alsnog tot een afwijzing.',
  },
  {
    title: 'Jaarcijfers die fluctueren',
    text: 'Een investeringsjaar of een slecht jaar drukt het gemiddelde waarmee de bank rekent.',
  },
  {
    title: 'Het pand is een beleggingspand',
    text: 'Banken bouwen hun portefeuille verhuurd vastgoed af en verlengen leningen op beleggingspanden niet of tegen zwaardere eisen.',
  },
  {
    title: 'Uw leeftijd',
    text: 'Boven een bepaalde leeftijd hanteren banken strengere eisen aan looptijd en aflossing.',
  },
  {
    title: 'Een verlaagde loan-to-value',
    text: 'De bank verlaagt de maximale loan-to-value en uw lening valt daarbuiten, ook als u altijd netjes heeft betaald.',
  },
]

// Only questions the page itself does not answer.
const faq = [
  {
    vraag: 'Wat als de verkoop of de nieuwe financiering aan het einde van de looptijd nog niet rond is?',
    antwoord: ANTWOORD_UITLOOP,
  },
  FAQ_VERVROEGD,
]

export default function HerfinancieringVastgoedPage() {
  return (
    <SituationPage
      href="/herfinanciering-vastgoed"
      breadcrumb="Herfinanciering"
      title="Herfinanciering vastgoed zonder bank"
      intro="Loopt uw vastgoedlening af en verlengt de bank niet? Wij herfinancieren op basis van het onderpand en de exit, binnen één tot drie weken. Van €200.000 tot €5.000.000, 6 tot 60 maanden."
      image={{ src: '/images/voor-investeerders-home.jpg', alt: 'Overleg op het kantoor van Lange & Partners in Haarlem', position: 'center 40%' }}
      faq={faq}
    >
      <PageSection id="wanneer" heading="Wanneer herfinanciering van vastgoed actueel is">
        <Text className="mt-6 max-w-3xl">
          Een herfinanciering is een lening die een bestaande lening aflost, met hetzelfde vastgoed als zekerheid.
        </Text>
        <TopicGrid items={wanneer} columns={4} />
      </PageSection>

      <PageSection id="bank" heading="Waarom de bank niet verlengt">
        <Text className="mt-6 max-w-3xl">
          Banken hanteren steeds strengere normen voor het verlengen en herfinancieren van vastgoedleningen.
        </Text>
        <TopicGrid items={bank} />
      </PageSection>

      <TwoColumns
        left={{
          id: 'verloop',
          heading: 'Hoe de herfinanciering verloopt',
          children: (
            <>
              <Text>
                Wij brengen de restschuld, de einddatum, de voorwaarden en de reden van de herfinanciering in kaart, en
                beoordelen de actuele marktwaarde van het vastgoed. U vraagt bij uw huidige financier een aflosnota op.
              </Text>
              <Text>
                De notaris lost de bestaande lening af uit de nieuwe. De oude hypotheek wordt doorgehaald en het nieuwe
                hypotheekrecht wordt ingeschreven bij het Kadaster, doorgaans als 1e hypotheekrecht.
              </Text>
              <p>
                <MoreLink href={PAGINAS.proces.href} label="De stappen uitgebreid" />
              </p>
            </>
          ),
        }}
        right={{
          id: 'vastgoed',
          heading: 'Welk vastgoed herfinancieren wij?',
          children: (
            <Text>
              Woonpanden met overwaarde, verhuurde beleggingspanden, bedrijfspanden en gemengd vastgoed, in Nederland.
              Doorslaggevend is de marktwaarde van het onderpand en de verkoopbaarheid.
            </Text>
          ),
        }}
      />
    </SituationPage>
  )
}
