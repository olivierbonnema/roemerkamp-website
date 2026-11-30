import type { Metadata } from 'next'
import Link from 'next/link'
import { SituationPage } from '@/components/product/situation-page'
import { MoreLink, PageSection, Text, TopicGrid, TwoColumns } from '@/components/product/page-blocks'
import type { Topic } from '@/components/product/page-blocks'
import { PAGINAS } from '@/lib/product-content'
import { pageMetadata } from '@/lib/seo'

// "Overbrugging en verbouwing", a situation page in the short set-up of
// 30 November 2026. Every fact comes from the page as it was. Cut: the
// sentence that said what the page holds, the sentence on the rentedepot
// where it stood a second time, and the worked example with made-up figures.
// The table "Rentedepot / Bouwdepot" is now two paragraphs: its cells written
// out as sentences. New is the link to the article on the exit, which holds
// what went from here in more depth.

export const metadata: Metadata = pageMetadata({
  path: "/overbruggingsfinanciering-verbouwing",
  title: "Overbruggingsfinanciering met vastgoed als zekerheid",
  brand: false,
  description: "Tijdelijk geld nodig bij een aankoop, verbouwing of veilingkoop, tot de verkoop of herfinanciering rond is? Met rentedepot of bouwdepot, vanaf €200.000.",
})

const situaties: Topic[] = [
  {
    title: 'Nieuw pand gekocht, huidige woning nog niet verkocht',
    text: 'De overbrugging dicht het verschil totdat de verkoopopbrengst beschikbaar is. De overwaarde in de huidige woning dient als zekerheid.',
  },
  {
    title: 'Verbouwing of uitbreiding',
    text: 'De bank wil de hypotheek niet verhogen of doet er te lang over. Een tijdelijke lening met bouwdepot financiert de verbouwing totdat de definitieve financiering rond is.',
  },
  {
    title: 'Aankoop op een veiling',
    text: 'Een veilingaankoop moet vaak binnen enkele weken worden betaald. Een bancaire hypotheek haalt die termijn zelden. Wij rekenen op één tot drie weken vanaf een volledige aanvraag.',
  },
  {
    title: 'Vastgoed in ontwikkeling',
    text: 'Tijdelijke financiering tot de verkoop of de permanente financiering na oplevering.',
  },
  {
    title: 'Splitsing of transformatie',
    text: 'Een pand splitsen of de bestemming wijzigen, en pas na realisatie van de waardestijging definitief financieren.',
  },
  {
    title: 'Aflopende lening, nieuwe hypotheek nog niet rond',
    text: (
      <p className="text-gray-700 leading-relaxed">
        Een overbrugging om de continuïteit te waarborgen. Zie ook{' '}
        <Link href="/herfinanciering-vastgoed" className="text-[#311e86] hover:underline">
          herfinanciering vastgoed
        </Link>
        .
      </p>
    ),
  },
]

// The two instruments. Each sentence is a cell of the table the page had.
const depots: Topic[] = [
  {
    title: 'Rentedepot',
    text: 'De rente voor de looptijd wordt bij het passeren uit de lening apart gezet. U heeft dan geen maandlasten tijdens een verbouwing of in de periode tot de verkoop. Wij hebben de looptijd en het rentepercentage nodig. Het depot wordt meegenomen in de hoofdsom en telt mee in de totale schuld.',
  },
  {
    title: 'Bouwdepot',
    text: 'Het deel van de lening dat voor de verbouwing is bestemd, wordt in depot gehouden. De uitbetaling gaat in delen, op basis van de voortgang van het werk. Wij hebben een begroting, een planning, de vergunningen en voor elke uitbetaling facturen van de aannemer nodig. Het depot telt mee in de totale schuld. Wij kijken naar de waarde nu en na oplevering.',
  },
]

// Only questions the page itself does not answer. The same two questions and
// answers are in the article /berichten/overbruggingsfinanciering-de-exit.
const faq = [
  {
    vraag: 'Kan ik eerder aflossen als de verkoop sneller gaat dan gepland?',
    antwoord: 'Ja. Een overbrugging is bedoeld om te eindigen, en eerder is beter dan later. Of daar een vergoeding tegenover staat en hoe het niet-gebruikte deel van het rentedepot wordt verrekend, leggen wij vooraf vast in de termsheet, zodat u het weet voordat u tekent.',
  },
  {
    vraag: 'Hoe lang kan een overbrugging lopen?',
    antwoord: 'Doorgaans zes tot vierentwintig maanden. Korter dan zes maanden is zelden zinvol vanwege de eenmalige kosten. Langer dan twee jaar is meestal geen overbrugging meer, maar een financiering die om een andere opzet vraagt.',
  },
]

export default function OverbruggingsfinancieringPage() {
  return (
    <SituationPage
      href="/overbruggingsfinanciering-verbouwing"
      breadcrumb="Overbrugging en verbouwing"
      title="Overbruggingsfinanciering bij aankoop, verbouwing of veiling"
      intro="Een tijdelijke lening met vastgoed als zekerheid voor een verbouwing, een aankoop vóór de verkoop, een veiling of een project. Van €200.000 tot €5.000.000, 6 tot 60 maanden, met rentedepot en bouwdepot als dat past."
      image={{ src: '/images/bericht-2-brug.jpg', alt: 'Brug over een gracht', position: 'center 55%' }}
      faq={faq}
    >
      <TwoColumns
        left={{
          id: 'wat',
          heading: 'Wat is overbruggingsfinanciering?',
          children: (
            <>
              <Text>
                Overbruggingsfinanciering is een tijdelijke lening die het gat dicht tussen twee momenten. Denk aan de
                aankoop van nieuw vastgoed en de verkoop van het huidige, of de start van een verbouwing en de
                definitieve financiering erna. De lening heeft een 1e of opvolgend hypotheekrecht op vastgoed als
                zekerheid.
              </Text>
              <Text>
                Banken bieden ook overbruggingskrediet, maar zijn daarin traag en kieskeurig. Wij werken met particuliere
                investeerders en kunnen snel schakelen. Wij beoordelen de betaalbaarheid van de rente, de waarde van het
                onderpand en het realistische perspectief op terugbetaling, niet langs de norm van drie jaar inkomen.
              </Text>
            </>
          ),
        }}
        right={{
          id: 'exit',
          heading: 'De exit bepaalt alles',
          children: (
            <>
              <Text>
                Bij een overbrugging is de belangrijkste vraag niet hoeveel u leent, maar hoe de lening eindigt. De
                gangbare exits zijn de verkoop van het huidige of het verbouwde pand, of een bankhypotheek zodra de
                verbouwing is opgeleverd en de nieuwe waarde is getaxeerd. Een haalbare en realistische exit heeft een
                datum, een onderbouwing en ruimte in de planning.
              </Text>
              <Text>
                Loopt het uit, bijvoorbeeld omdat de verkoop langer duurt, dan bespreken wij met de investeerder een
                verlenging. Dat gaat makkelijker als de exit nog steeds haalbaar en realistisch is en de rente via het
                rentedepot is gedekt. Een overbrugging zonder duidelijke exit nemen wij niet in behandeling.
              </Text>
              <p>
                <MoreLink href={PAGINAS.exit.href} label="Meer over de exit" />
              </p>
            </>
          ),
        }}
      />

      <PageSection id="situaties" heading="Typische situaties">
        <Text className="mt-6 max-w-3xl">
          Wat ze gemeen hebben, is een tijdelijk gat in de financiering en voldoende onderpand.
        </Text>
        <TopicGrid items={situaties} />
      </PageSection>

      <PageSection id="depots" heading="Rentedepot en bouwdepot">
        <Text className="mt-6 max-w-3xl">
          Twee instrumenten die bij een overbrugging vaak worden ingezet. Beide worden uit de lening gevormd en staan in
          de termsheet.
        </Text>
        <TopicGrid items={depots} columns={2} />
      </PageSection>
    </SituationPage>
  )
}
