import type { Metadata } from 'next'
import { Header } from '@/components/header'
import { Footer } from '@/components/footer'
import { BreadcrumbSchema } from '@/components/breadcrumb-schema'
import { PageHero } from '@/components/product/page-hero'
import { ClosingContact, StoryList } from '@/components/product/page-blocks'
import type { Story } from '@/components/product/page-blocks'
import { CASUSSEN } from '@/lib/casussen'
import { BORROWER_PAGE } from '@/lib/site-nav'
import { pageMetadata } from '@/lib/seo'

// "Casussen", the overview of the cases.
//
// Short on purpose (Olivier, 30 November 2026: "op dezelfde manier" as the two
// product pages, so far more minimal, like the home page, nothing twice, no
// boxes). One row per case: the title, two sentences and three figures. The
// story itself is on the page of the case.
//
// What the earlier page also held, and why it went:
//   - a label above every title ("Casus 1" and the kind of situation): the
//     title says what the case is about;
//   - the security of every case: it is the same for all of them;
//   - a side column with two boxes: its note on anonymising is now one
//     sentence in the page head, its button is the closing block;
//   - two buttons in the page head to the two product pages: they are in the
//     menu right above;
//   - the contact form: the closing is the one of the home page, the form is
//     on /contact.

export const metadata: Metadata = pageMetadata({
  path: "/casussen",
  title: "Casussen uit de praktijk",
  description: "Financieringen die wij hebben verzorgd, geanonimiseerd. Per casus het bedrag, de loan-to-value, de looptijd, de exit en waarom de bank afhaakte.",
})

// Of the long wording of a figure only the figure itself, see the rule at the top of lib/casussen.ts.
const casussen: Story[] = CASUSSEN.map((c) => ({
  href: `/casussen/${c.slug}`,
  title: c.titel,
  text: c.samenvatting,
  facts: [
    { label: 'Bedrag', value: c.kerngegevens.bedrag.split(',')[0] },
    { label: 'Loan-to-value', value: c.kerngegevens.ltv.split(' ')[0] },
    { label: 'Looptijd', value: c.kerngegevens.looptijd.split(',')[0] },
  ],
}))

export default function CasussenPage() {
  return (
    <>
      <BreadcrumbSchema items={[{ name: 'Casussen', href: '/casussen' }]} />
      <Header />
      <main>
        <PageHero
          title="Casussen uit de praktijk"
          intro="Financieringen die wij hebben verzorgd, van aanleiding tot exit. De casussen zijn geanonimiseerd en de bedragen zijn afgerond."
          breadcrumbs={[{ label: 'Casussen', href: '/casussen' }]}
          hideBreadcrumbs
          wide
          image={{ src: '/images/kantoor-hal.jpg', alt: 'De hal van het kantoor van Lange & Partners in Haarlem' }}
        />

        <StoryList items={casussen} />

        <ClosingContact
          heading="Zelf een situatie voorleggen?"
          action={{ href: '/financieringsaanvraag', label: 'Aanvraag indienen' }}
          more={[{ href: `${BORROWER_PAGE.href}#voorwaarden`, label: 'Voorwaarden en kosten' }]}
        />
      </main>
      <Footer />
    </>
  )
}
