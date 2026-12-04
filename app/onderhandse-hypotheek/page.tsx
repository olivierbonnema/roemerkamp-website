import type { Metadata } from 'next'
import Link from 'next/link'
import { SituationPage } from '@/components/product/situation-page'
import { PageSection, Point, Text, TopicGrid, TwoColumns } from '@/components/product/page-blocks'
import type { Topic } from '@/components/product/page-blocks'
import { pageMetadata } from '@/lib/seo'

// "Onderhandse hypotheek", a situation page in the short set-up of
// 30 November 2026. Every fact comes from the page as it was. Cut: the
// sentence that said what the page holds, the sentences on the notary and the
// Stichting where they stood a second time, and the list "Voor welke
// situaties" (each of its four is a situation page of its own, the closing
// block links to their overview). The table "Via Lange & Partners / Onderling"
// is now two paragraphs: its cells written out as sentences. Of the column
// "Via Lange & Partners" the rows Beoordeling and Betalingen are left out:
// "Hoe de zekerheid is geregeld" says them.

export const metadata: Metadata = pageMetadata({
  path: "/onderhandse-hypotheek",
  title: "Onderhandse hypotheek via particuliere investeerders",
  brand: false,
  description: "Onderhandse hypotheek van particuliere investeerders, met hypotheekrecht op uw vastgoed en betalingen via een onafhankelijke Stichting. Vanaf €200.000.",
})

// The two ways. Each sentence is a cell of the table the page had.
const vergelijking: Topic[] = [
  {
    title: 'Via Lange & Partners',
    text: 'De geldverstrekker is een investeerder uit ons netwerk, die u niet hoeft te kennen. De afspraken staan in een termsheet, een leningsovereenkomst en een hypotheekakte bij de notaris. De rente is vanaf 7% per jaar, afhankelijk van de LTV, het type vastgoed en een 1e of opvolgend hypotheekrecht. Uw aanspreekpunt is Lange & Partners, van aanvraag tot aflossing.',
  },
  {
    title: 'Onderling, bijvoorbeeld met familie',
    text: 'De geldverstrekker is iemand uit uw eigen kring. Er is geen beoordeling, partijen bepalen zelf. De afspraken staan in een leningsovereenkomst. Een hypotheekrecht vereist ook hier een notariële akte. De betalingen gaan rechtstreeks tussen partijen. De rente is vrij af te spreken. Voor de fiscus moet de rente zakelijk zijn. Uw aanspreekpunt is de geldverstrekker zelf.',
  },
]

// Only questions the page itself does not answer.
const faq = [
  {
    vraag: 'Staat Lange & Partners onder toezicht?',
    antwoord: 'Lange & Partners heeft een AFM-vergunning voor bemiddeling. De registraties staan op de pagina Nadere informatie.',
  },
  {
    vraag: 'Kan ik een onderhandse hypotheek nemen naast mijn bestaande hypotheek?',
    antwoord: 'Ja. De lening krijgt dan een 2e hypotheekrecht, dat bij het Kadaster wordt ingeschreven achter de hypotheek van uw bank. De bestaande hypotheek en de nieuwe lening samen blijven doorgaans binnen 70% van de marktwaarde, maximaal 75%. Veel hypotheekakten vereisen voor een tweede inschrijving toestemming van de bank.',
  },
]

export default function OnderhandseHypotheekPage() {
  return (
    <SituationPage
      href="/onderhandse-hypotheek"
      breadcrumb="Onderhandse hypotheek"
      title="Onderhandse hypotheek"
      intro="Een lening van een particuliere geldverstrekker, gedekt door uw vastgoed en notarieel vastgelegd. Wij beoordelen de aanvraag en koppelen u aan een investeerder uit ons netwerk, met volledige hypothecaire zekerheid. Van €200.000 tot €5.000.000."
      image={{ src: '/images/over-ons-section.jpg', alt: 'Het kantoor van Lange & Partners aan de Wilhelminastraat in Haarlem', position: 'center 80%' }}
      faq={faq}
    >
      <TwoColumns
        left={{
          id: 'wat',
          heading: 'Wat is een onderhandse hypotheek?',
          children: (
            <>
              <Text>
                "Onderhands" verwijst naar de partijen, niet naar de manier van vastleggen. Een onderhandse hypotheek is
                een lening waarbij het geld niet van een bank komt, maar van een particuliere investeerder die zijn
                vermogen wil beleggen in vastgoedleningen. De afspraken worden tussen partijen gemaakt, maar de zekerheid
                wordt net als bij een bank formeel geregeld.
              </Text>
              <Text>
                Lange &amp; Partners treedt op als bemiddelaar. Wij beoordelen de aanvraag, structureren de financiering,
                leggen de voorwaarden vast in een termsheet en brengen de lening onder bij een investeerder uit ons
                netwerk. De looptijd is 6 tot 60 maanden. De lening is bedoeld als tijdelijke financiering.
              </Text>
              <Text>
                Een onderhandse hypotheek past bij situaties waarin de bank geen passende financiering kan of wil bieden.
              </Text>
            </>
          ),
        }}
        right={{
          id: 'zekerheid',
          heading: 'Hoe de zekerheid is geregeld',
          children: (
            <>
              <Text>Veiligheid voor alle betrokkenen is een voorwaarde, geen bijzaak. Zo is de structuur ingericht.</Text>
              <Point title="Hypotheekrecht via de notaris en het Kadaster.">
                De notaris legt de hypotheek vast in een akte en schrijft die in bij het Kadaster, als 1e of opvolgend
                hypotheekrecht. De geldverstrekker heeft daarmee dezelfde zekerheid als een bank.
              </Point>
              <Point title="Betalingen via een onafhankelijke Stichting.">
                Rente en aflossing betaalt u aan de Stichting. Er gaat nooit geld rechtstreeks tussen u en de
                investeerder.
              </Point>
              <Point title="Beoordeling vooraf.">
                Pas als een aanvraag voldoet aan onze criteria voor onderpand, betaalbaarheid en exit, leggen wij hem
                voor aan investeerders. Wij controleren de betrokkenen ook in de openbare registers, zoals de
                sanctielijsten en het insolventieregister.
              </Point>
              <Point title="Eén termsheet voor beide partijen.">
                Hoofdsom, rente, looptijd, zekerheden, kosten en voorwaarden staan op papier voordat u tekent. De
                investeerder ziet hetzelfde document. Er zit geen tweede versie achter.
              </Point>
            </>
          ),
        }}
      />

      <PageSection id="vergelijking" heading="Via Lange & Partners of onderling geregeld">
        <Text className="mt-6 max-w-3xl">
          Wie "onderhandse hypotheek" zoekt, denkt soms aan een lening van familie of bekenden. Dat is iets anders dan
          wat wij doen.
        </Text>
        <TopicGrid items={vergelijking} columns={2} />
        <Text className="mt-8 max-w-3xl">
          Een lening binnen de familie met een hypotheekrecht kan rechtstreeks via een notaris. De fiscale kant (zakelijke
          rente, eventuele schenking) bespreekt u met uw fiscalist. Wij bemiddelen alleen financieringen van investeerders
          uit ons eigen netwerk.
        </Text>
      </PageSection>

      <PageSection id="investeerder" heading="Bent u vermogend particulier en overweegt u te investeren?">
        <Text className="mt-6 max-w-3xl">
          De andere kant van een onderhandse hypotheek is de investeerder. Dat is een vermogend particulier die een lening
          financiert met een hypotheekrecht op vastgoed als zekerheid, tegen een rendement van 6% tot 9% per jaar. Lees hoe
          dat werkt op de pagina{' '}
          <Link href="/voor-investeerders" className="text-[#311e86] font-medium hover:underline">
            voor investeerders
          </Link>
          .
        </Text>
      </PageSection>
    </SituationPage>
  )
}
