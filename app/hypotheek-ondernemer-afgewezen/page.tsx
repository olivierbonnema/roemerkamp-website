import type { Metadata } from 'next'
import { SituationPage } from '@/components/product/situation-page'
import { PageSection, Point, StepRow, Text, TopicGrid, TwoColumns } from '@/components/product/page-blocks'
import type { Step, Topic } from '@/components/product/page-blocks'
import { pageMetadata } from '@/lib/seo'
import { RENTE } from '@/lib/product-content'

// "Afgewezen door de bank", a situation page in the short set-up of
// 30 November 2026. Every sentence comes from the page as it was. Cut: the
// sentence that said what the page holds, the paragraph on the indicatie and
// the termsheet (that is the process, on the product page), and the table
// "Wel / Niet", whose text now stands in two paragraphs.

export const metadata: Metadata = pageMetadata({
  path: "/hypotheek-ondernemer-afgewezen",
  title: "Hypotheek afgewezen door de bank? Dit is het alternatief",
  brand: false,
  description: "Afgewezen als ondernemer, belegger of particulier met vastgoed? Wij kijken anders dan een bank naar betaalbaarheid, onderpand en exit. Vanaf €200.000.",
})

const redenen: Topic[] = [
  {
    title: 'Wisselend inkomen',
    text: "Als ondernemer, ZZP'er, DGA of freelancer fluctueert uw inkomen van jaar tot jaar. Banken toetsen op gemiddelde jaarcijfers en wijzen af als de cijfers niet stabiel genoeg zijn.",
  },
  {
    title: 'Minder dan drie boekjaren',
    text: 'De meeste banken eisen drie volledige boekjaren. Bent u korter ondernemer, dan komt u niet door de acceptatie, ongeacht uw omzet of vermogen.',
  },
  {
    title: 'Een complexe structuur',
    text: 'Meerdere BV\'s, een holding of een combinatie van ondernemerschap en loondienst maken de bancaire beoordeling bewerkelijk. Banken kiezen dan vaak voor de veilige optie en wijzen af.',
  },
  {
    title: 'Een of meer slechte jaren',
    text: 'Een crisisjaar of een investeringsjaar drukt het gemiddelde. De bank kijkt naar het verleden, terwijl de onderneming inmiddels weer gezond draait.',
  },
  {
    title: 'Het pand zelf',
    text: 'Een beleggingspand, een pand in ontwikkeling of een bijzonder object past niet in het acceptatiekader van de bank, hoe de rest van de aanvraag er ook uitziet.',
  },
  {
    title: 'Leeftijd of een gewijzigde situatie',
    text: 'Ook particulieren krijgen nee, bijvoorbeeld boven een bepaalde leeftijd, na een scheiding, bij inkomen uit het buitenland of bij een bestaande lening die de bank niet wil verlengen.',
  },
]

// The order is Olivier's (19 November 2026): first other banks, then an alternative financier.
const watnu: Step[] = [
  {
    title: 'Kijk eerst bij andere banken',
    text: 'Banken verschillen onderling in wat zij accepteren. Wat de ene bank afwijst, kan bij een andere bank wel passen. Uw adviseur kan de aanvraag bij andere banken voorleggen.',
  },
  {
    title: 'Zoek daarna een alternatieve financier',
    text: 'Komt het bij geen enkele bank rond, dan kan een alternatieve financier uw casus mogelijk wel financieren. Een alternatieve financier, ook wel non-bancaire financier genoemd, is geen bank en toetst niet langs de vaste normen van een bank. Lange & Partners verzorgt zulke financieringen, met het geld van particuliere investeerders en met vastgoed in Nederland als zekerheid.',
  },
  {
    title: 'Zet uw casus op een rij',
    text: 'Drie dingen bepalen bij ons de haalbaarheid. Kunt u de rente en de kosten dragen? Wat is uw vastgoed waard en wat staat er al aan hypotheek op? En hoe wordt de lening aan het einde afgelost? Met die gegevens kunnen wij beoordelen.',
  },
  {
    title: 'Leg de casus aan ons voor',
    text: 'Rechtstreeks of via uw adviseur. Wij beoordelen de hele situatie en laten u weten of, en onder welke voorwaarden, een financiering mogelijk is.',
  },
]

// Only questions the page itself does not answer. The general questions
// (eigen geld, veiligheid, taxatie, aanspreekpunt) are on the product page.
const faq = [
  {
    vraag: 'Is de rente hoger dan bij een bank?',
    antwoord: `Ja. Banken financieren met spaargeld en hebben toegang tot de kapitaalmarkt. Onze financieringen worden betaald met privaat kapitaal van investeerders die een hoger rendement verwachten. De rente is ${RENTE.toLowerCase()}. Het tarief hangt af van de loan-to-value, het type vastgoed, een 1e of opvolgend hypotheekrecht en het risicoprofiel.`,
  },
  {
    vraag: 'Wat als ik later alsnog een bancaire hypotheek kan krijgen?',
    antwoord: 'Dan lost u onze lening vervroegd af. Onze financiering is bij uitstek geschikt als overbrugging tot de bank het overneemt. De voorwaarden voor vervroegd aflossen, en een eventuele vergoeding, staan vooraf in de leningsovereenkomst.',
  },
]

export default function HypotheekOndernemerAfgewezenPage() {
  return (
    <SituationPage
      href="/hypotheek-ondernemer-afgewezen"
      breadcrumb="Afgewezen door de bank"
      title="Hypotheek of financiering afgewezen door de bank?"
      intro="Banken wijzen af op wisselend inkomen, te weinig boekjaren, een complexe structuur of het pand zelf. Wij beoordelen anders en kijken naar de betaalbaarheid, het onderpand en de exit."
      image={{ src: '/images/kantoor-hal.jpg', alt: 'De hal van het kantoor van Lange & Partners in Haarlem' }}
      faq={faq}
    >
      <PageSection id="waarom" heading="Waarom de bank afwijst">
        <Text className="mt-6 max-w-3xl">
          Een afwijzing van de bank zegt iets over de normen van de bank, niet per se over uw financiële positie. Banken
          beoordelen hypotheekaanvragen langs vaste normen voor inkomen, zekerheid en voorspelbaarheid. Wie daar niet in
          past, krijgt nee, ook als de situatie in werkelijkheid solide is. Dit zijn de meest voorkomende redenen.
        </Text>
        <TopicGrid items={redenen} />
      </PageSection>

      <PageSection id="watnu" heading="Wat u na een afwijzing kunt doen">
        <Text className="mt-6 max-w-3xl">
          Een afwijzing van één bank betekent niet dat uw financiering niet kan. Dit kunt u daarna doen, in deze
          volgorde.
        </Text>
        <StepRow items={watnu} />
      </PageSection>

      <TwoColumns
        left={{
          id: 'aanpak',
          heading: 'Onze beoordeling na een bankafwijzing',
          children: (
            <>
              <Text>
                Wij kunnen vaak financieren waar de bank nee zegt, niet omdat wij minder kijken, maar omdat wij anders
                kijken. Een bank toetst langs een vaste norm. Wij beoordelen de hele casus, van inkomen en onderpand tot
                exit. Inkomen en jaarcijfers tellen dus ook bij ons mee, alleen zijn wij er flexibeler in. Een kort
                trackrecord, een wisselend inkomen of een complexe structuur is geen reden om niet te kijken.
              </Text>
              <Text>
                Onze financiering is er voor iedereen die door de bank is afgewezen en met Nederlands vastgoed voldoende
                hypothecaire dekking kan bieden. Dat geldt voor ondernemers, ZZP'ers, DGA's, beleggers en particulieren,
                ook met een holdingstructuur, meerdere vennootschappen of een combinatie van loondienst en
                ondernemerschap.
              </Text>
            </>
          ),
        }}
        right={{
          id: 'welniet',
          heading: 'Wanneer wij wel kunnen, en wanneer niet',
          children: (
            <>
              <Text>
                Wij zijn geen bank en geen vervanging van een bank. Een non-bancaire financiering is een tijdelijk
                instrument voor situaties met voldoende hypothecaire dekking.
              </Text>
              <Point title="Wel.">
                Vastgoed in Nederland met voldoende dekking, waarbij de totale schuld binnen 70% tot 75% van de
                marktwaarde blijft. De rente en de kosten zijn te dragen uit inkomen, kasstroom of huur, of de rente
                wordt meegefinancierd in een rentedepot. Een duidelijke exit, zoals bankherfinanciering, verkoop of
                aflossing uit eigen middelen. Financieringen van €200.000 tot €5.000.000, 6 tot 60 maanden, ook een
                herfinanciering van een bestaande lening.
              </Point>
              <Point title="Niet.">
                Een lening zonder vastgoed als zekerheid. Vastgoed buiten Nederland als zekerheid. Een object in het
                buitenland financieren kan wel, met Nederlands vastgoed als onderpand. Een aanvraag waarbij niet
                duidelijk is hoe de lening eindigt. Kleinere bedragen, consumptief krediet of een langlopende hypotheek.
              </Point>
            </>
          ),
        }}
      />
    </SituationPage>
  )
}
