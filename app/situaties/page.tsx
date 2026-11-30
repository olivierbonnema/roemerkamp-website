import type { Metadata } from 'next'
import { Header } from '@/components/header'
import { Footer } from '@/components/footer'
import { BreadcrumbSchema } from '@/components/breadcrumb-schema'
import { PageHero } from '@/components/product/page-hero'
import { ClosingContact, StoryList } from '@/components/product/page-blocks'
import type { Story } from '@/components/product/page-blocks'
import { BORROWER_PAGE, SITUATION_PAGES } from '@/lib/site-nav'
import { pageMetadata } from '@/lib/seo'

// "Situaties", the overview of the situation pages.
//
// The situation pages are not in the menu (Olivier, 26 November 2026). This
// overview is how a visitor and a search engine reach all eight: the footer
// and every situation page link to it.
//
// In the short set-up since 30 November 2026: the page head, one row per
// situation (its name and one line), the closing of the home page. Gone: the
// side column with two boxes (they said what the page head says, and pointed
// to the product page and the cases, which the closing block now does), the
// two buttons in the page head and the contact form.

export const metadata: Metadata = pageMetadata({
  path: "/situaties",
  title: "Situaties waarin wij financieren",
  description: "Eén product voor elke situatie, van een bankafwijzing of geen jaarcijfers tot DGA, tweede hypotheek, overbrugging, herfinanciering en beleggingspand.",
})

const situaties: Story[] = SITUATION_PAGES.map((p) => ({ href: p.href, title: p.label, text: p.description }))

export default function SituatiesPage() {
  return (
    <>
      <BreadcrumbSchema items={[{ name: 'Situaties', href: '/situaties' }]} />
      <Header />
      <main>
        <PageHero
          title="Situaties waarin wij financieren"
          intro="Wij hebben één product, een tijdelijke lening van €200.000 tot €5.000.000 met een hypotheekrecht op vastgoed in Nederland. De situaties waarin dat uitkomst biedt, verschillen. Hieronder staat per situatie wat er anders is en hoe wij beoordelen."
          breadcrumbs={[{ label: 'Situaties', href: '/situaties' }]}
          hideBreadcrumbs
          wide
          image={{ src: '/images/nbl-herenhuis.jpg', alt: 'Herenhuis in Nederland' }}
        />

        <StoryList items={situaties} columns={2} />

        <ClosingContact
          heading="Meer weten?"
          action={{ href: '/financieringsaanvraag', label: 'Aanvraag indienen' }}
          more={[
            { href: `${BORROWER_PAGE.href}#voorwaarden`, label: 'Voorwaarden en kosten' },
            { href: '/casussen', label: 'Casussen uit de praktijk' },
          ]}
        />
      </main>
      <Footer />
    </>
  )
}
