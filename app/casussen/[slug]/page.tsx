import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Header } from '@/components/header'
import { Footer } from '@/components/footer'
import { BreadcrumbSchema } from '@/components/breadcrumb-schema'
import { PageHero } from '@/components/product/page-hero'
import { ClosingContact, FactGrid, PageSection, Parts, Point, Text } from '@/components/product/page-blocks'
import type { Fact } from '@/components/product/page-blocks'
import { CASUS_SLUGS, getCasus } from '@/lib/casussen'
import { BORROWER_PAGE } from '@/lib/site-nav'
import { pageMetadata } from '@/lib/seo'

// The page of one case, in the short set-up since 30 November 2026 (Olivier:
// the pages behind the menu the same way, without double information and
// without everything around it).
//
// The story is unchanged: De aanleiding, De beoordeling, De financiering and
// what the case shows. Its parts stand under each other, each a row with its
// heading at the left (Olivier, 30 November 2026, 16:19: side by side they
// were hard to read; the key figures at the top were good). Around it went: the summary a second time under the
// page head, the side column (the key figures are now the grid at the top,
// the note on anonymising one sentence under it), the box "Kort gezegd", the
// list of four other cases, the two buttons in the page head and the contact
// form. The exit is no key figure any more: it stands in "De beoordeling".

export function generateStaticParams() {
  return CASUS_SLUGS.map((slug) => ({ slug }))
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const casus = getCasus(slug)
  if (!casus) return {}
  // Own title per case, without "Casus:" and without the brand (max 60 characters).
  return pageMetadata({
    path: `/casussen/${casus.slug}`,
    title: casus.titel,
    brand: false,
    description: casus.samenvatting,
    type: 'article',
  })
}

export default async function CasusPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const casus = getCasus(slug)
  if (!casus) notFound()

  const k = casus.kerngegevens
  const feiten: Fact[] = [
    { label: 'Vastgoed', value: k.vastgoed.waarde, note: k.vastgoed.toelichting },
    { label: 'Bedrag', value: k.bedrag.waarde, note: k.bedrag.toelichting },
    { label: 'Loan-to-value', value: k.ltv.waarde, note: k.ltv.toelichting },
    { label: 'Zekerheid', value: k.zekerheid },
    { label: 'Looptijd', value: k.looptijd.waarde, note: k.looptijd.toelichting },
    { label: 'Rente', value: k.rente.waarde, note: k.rente.toelichting },
  ]
  const situatie = `${casus.situatieLabel.charAt(0).toLowerCase()}${casus.situatieLabel.slice(1)}`

  return (
    <>
      <BreadcrumbSchema items={[{ name: 'Casussen', href: '/casussen' }, { name: casus.titel, href: `/casussen/${casus.slug}` }]} />
      <Header />
      <main>
        <PageHero
          title={casus.titel}
          intro={casus.samenvatting}
          breadcrumbs={[
            { label: 'Casussen', href: '/casussen' },
            { label: casus.titel, href: `/casussen/${casus.slug}` },
          ]}
          image={{ src: casus.image, alt: casus.titel, position: casus.imagePosition }}
          wide
          hideBreadcrumbs
        />

        <PageSection id="kort" heading="In het kort">
          <FactGrid items={feiten} />
          <Text className="mt-9 max-w-3xl">
            De casus is geanonimiseerd, dus zonder namen, plaatsen of andere herleidbare gegevens, en de bedragen zijn
            afgerond.
          </Text>
        </PageSection>

        <Parts
          items={[
            {
              id: 'aanleiding',
              heading: 'De aanleiding',
              children: casus.aanleiding.map((t, i) => <Text key={i}>{t}</Text>),
            },
            {
              id: 'beoordeling',
              heading: 'De beoordeling',
              // The one place where a label ends on a colon (Olivier, 3 November 2026).
              children: casus.beoordeling.map((punt) => (
                <Point key={punt.kop} title={`${punt.kop}:`}>
                  {punt.tekst}
                </Point>
              )),
            },
            {
              id: 'oplossing',
              heading: 'De financiering',
              children: casus.oplossing.map((t, i) => <Text key={i}>{t}</Text>),
            },
            ...(casus.afloop
              ? [{ id: 'afloop', heading: 'De afloop', children: casus.afloop.map((t, i) => <Text key={i}>{t}</Text>) }]
              : []),
            { id: 'les', heading: 'Wat deze casus laat zien', children: <Text>{casus.les}</Text> },
          ]}
        />

        <ClosingContact
          heading="Zelf een situatie voorleggen?"
          action={{ href: '/financieringsaanvraag', label: 'Aanvraag indienen' }}
          more={[
            { href: casus.situatie, label: `Meer over ${situatie}` },
            { href: `${BORROWER_PAGE.href}#voorwaarden`, label: 'Voorwaarden en kosten' },
            { href: '/casussen', label: 'Alle casussen' },
          ]}
        />
      </main>
      <Footer />
    </>
  )
}
