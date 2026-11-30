import type { Metadata } from 'next'
import { SituationPage } from '@/components/product/situation-page'
import { PageSection, Point, Text, TopicGrid, TwoColumns } from '@/components/product/page-blocks'
import type { Topic } from '@/components/product/page-blocks'
import { pageMetadata } from '@/lib/seo'
import { FAQ_DOCUMENTEN, FAQ_VERVROEGD } from '@/lib/product-content'

// "DGA hypotheek", a situation page in the short set-up of 30 November 2026.
// Every fact comes from the page as it was. Cut: the sentence that said what
// the page holds and the two sentences "De bank ziet een laag inkomen. U ziet
// een vermogend bedrijf." where they stood a second time. The table "In privé /
// Via de BV" is now two paragraphs: its cells written out as sentences. Its
// cell "Afstemming met uw accountant" went: the sentence under the two routes
// says it.

export const metadata: Metadata = pageMetadata({
  path: "/dga-hypotheek",
  title: "DGA hypotheek: privé of via de BV",
  description: "Banken toetsen DGA-inkomen streng. Wij beoordelen op betaalbaarheid, onderpand en exit, met een lening privé of op naam van de BV. Vanaf €200.000.",
})

// The two routes. Each sentence is a cell of the table the page had.
const routes: Topic[] = [
  {
    title: 'In privé',
    text: 'U bent als particulier de geldnemer. Het onderpand is de eigen woning, een tweede woning of een privé beleggingspand. Het doel is aankoop, verbouwing, overwaarde benutten of overbrugging. De rente is voor de eigen woning onder voorwaarden aftrekbaar. Voor de eigen woning gelden aanvullende regels. Wij beoordelen per aanvraag.',
  },
  {
    title: 'Via de BV',
    text: 'De vennootschap is de geldnemer. Het onderpand is zakelijk vastgoed op naam van de BV, eventueel aangevuld met privévastgoed. Het doel is een bedrijfspand, beleggingsvastgoed of werkkapitaal met vastgoed als zekerheid. De rente is doorgaans aftrekbaar als bedrijfskosten. Er spelen eigen fiscale, juridische en administratieve overwegingen.',
  },
]

const beoordeling: Topic[] = [
  {
    title: 'De betaalbaarheid, uit uw werkelijke positie',
    text: 'Kunt u de rente en de kosten dragen? Daarvoor kijken wij verder dan het DGA-salaris. Het bedrijfsvermogen, de kasstromen van de onderneming, de dividendruimte en uw overige bezittingen geven een completer beeld dan het loon van drie jaar.',
  },
  {
    title: 'Het onderpand',
    text: 'Wij kijken naar de marktwaarde van de woning of het pand, het type vastgoed, de locatie, de verkoopbaarheid en de eventuele hypotheekschuld. De totale schuld blijft doorgaans binnen 70% van de marktwaarde, maximaal 75%.',
  },
  {
    title: 'De exit',
    text: 'Hoe wordt de lening aan het einde afgelost of geherfinancierd? Dat kan via een bank zodra de jaarrekeningen er zijn, uit dividend of uit verkoop. Dat beoordelen wij op uw situatie, niet met een standaardformule.',
  },
]

// Only questions the page itself does not answer.
const faq = [FAQ_DOCUMENTEN, FAQ_VERVROEGD]

export default function DgaHypotheekPage() {
  return (
    <SituationPage
      href="/dga-hypotheek"
      breadcrumb="DGA hypotheek"
      title="DGA hypotheek: privé of via de BV"
      intro="Als directeur-grootaandeelhouder voldoet u op papier vaak niet aan de bancaire inkomensnormen, ook al is uw positie solide. Wij beoordelen op uw werkelijke positie, het onderpand en de exit. Van €200.000 tot €5.000.000, 6 tot 60 maanden."
      image={{ src: '/images/nbl-villa.jpg', alt: 'Villa, zwart-wit' }}
      faq={faq}
    >
      <TwoColumns
        left={{
          id: 'waarom',
          heading: 'Waarom de bank een DGA streng toetst',
          children: (
            <>
              <Text>
                Als DGA bent u tegelijk ondernemer en werknemer van uw eigen BV. Dat biedt fiscale voordelen, maar bij
                een hypotheekaanvraag werkt het u tegen.
              </Text>
              <Text>
                Banken tellen uw salaris en de winst van de onderneming mee, gemiddeld over drie jaar, en verlangen drie
                jaar volledige jaarrekeningen van de BV. DGA's die zichzelf het minimaal gebruikelijke loon toekennen om
                fiscaal optimaal te ondernemen, zien dat terug in de hypotheektoets. De bank ziet een laag inkomen, u
                ziet een vermogend bedrijf. Dat verschil leidt regelmatig tot een afwijzing, of tot een maximale
                hypotheek die ver onder uw werkelijke draagkracht ligt.
              </Text>
            </>
          ),
        }}
        right={{
          id: 'situaties',
          heading: 'Herkenbare situaties',
          children: (
            <>
              <Point title="Minder dan drie jaar DGA-jaarrekeningen.">
                De BV bestaat nog geen drie jaar, of u bent pas recent DGA geworden. De bank kan het driejaarsgemiddelde
                niet berekenen.
              </Point>
              <Point title="Laag DGA-salaris, hoog bedrijfsvermogen.">
                U keert uzelf het gebruikelijk loon uit en laat de winst in de BV.
              </Point>
              <Point title="Wisselende winst door investeringsjaren of seizoenen.">
                Een investeringsjaar of een seizoenspatroon drukt het gemiddelde waarmee de bank rekent, ook als de
                onderneming structureel gezond is.
              </Point>
              <Point title="Recent omgezet van eenmanszaak of VOF naar BV.">
                De onderneming draait al jaren, maar de BV-jaarrekeningen beginnen bij de omzetting. Voor de bank telt de
                historie van de rechtsvorm.
              </Point>
              <Point title="Zakelijke leningen die privé meewegen.">
                Borgstellingen en zakelijke verplichtingen worden bij de bancaire toets op de privésituatie in mindering
                gebracht.
              </Point>
            </>
          ),
        }}
      />

      <PageSection id="routes" heading="Lenen in privé of via de BV">
        <Text className="mt-6 max-w-3xl">
          De meest gangbare route voor DGA's is lenen in privé, met de eigen woning of een privé beleggingspand als
          onderpand. Daarnaast kan de BV zelf de geldnemer zijn, met zakelijk vastgoed als onderpand.
        </Text>
        <TopicGrid items={routes} columns={2} />
        <Text className="mt-8 max-w-3xl">
          Welke route past, hangt af van het vastgoed, het doel en uw fiscale situatie. Bespreek dit met uw accountant
          of fiscalist. Wij beoordelen de casus zoals u die aan ons voorlegt.
        </Text>
      </PageSection>

      <PageSection id="beoordeling" heading="Wat wij beoordelen">
        <Text className="mt-6 max-w-3xl">
          Wij beoordelen een DGA-aanvraag anders. Niet het gemiddelde loon van drie jaar is leidend, maar de
          betaalbaarheid uit uw totale positie inclusief de BV, de waarde van het onderpand en de manier waarop de lening
          eindigt.
        </Text>
        <TopicGrid items={beoordeling} />
      </PageSection>
    </SituationPage>
  )
}
