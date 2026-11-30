import type { ReactNode } from 'react'
import { Header } from '@/components/header'
import { Footer } from '@/components/footer'
import { BreadcrumbSchema } from '@/components/breadcrumb-schema'
import { FaqSchema } from '@/components/faq-schema'
import { PageHero } from '@/components/product/page-hero'
import { FaqAndContact } from '@/components/product/page-blocks'
import { BORROWER_PAGE } from '@/lib/site-nav'
import type { FaqItem } from '@/lib/product-content'

interface SituationPageProps {
  /** Path of the page, for example '/dga-hypotheek'. */
  href: string
  /** Name in the breadcrumb data for search engines. */
  breadcrumb: string
  title: string
  intro: string
  image: { src: string; alt: string; position?: string }
  /** Only questions the page itself does not answer (rule of 19 November 2026). */
  faq: FaqItem[]
  /** The sections of the page, built from components/product/page-blocks.tsx. */
  children: ReactNode
}

/**
 * The frame of a situation page since 30 November 2026.
 *
 * The situation pages are not in the menu (Olivier, 26 November 2026). They
 * are there to be found through a search engine, and the footer and
 * /situaties link to them. Olivier, 30 November 2026: such a page goes into
 * its situation, without double information and without everything around
 * it. So: the page head, the sections the page brings, the questions beside
 * the telephone number. Gone are the side column with the key figures of the
 * product, the box that points to the product page, the list of the other
 * situations and the contact form. The conditions and the costs are one click
 * away, on the button in the page head.
 *
 * What stays for search engines: the title, the description and the h1 of each
 * page (agreed on 3 November 2026), its headings, the breadcrumb data and the
 * FAQ data.
 */
export function SituationPage({ href, breadcrumb, title, intro, image, faq, children }: SituationPageProps) {
  return (
    <>
      <BreadcrumbSchema items={[{ name: 'Situaties', href: '/situaties' }, { name: breadcrumb, href }]} />
      {faq.length > 0 && <FaqSchema items={faq} />}
      <Header />
      <main>
        <PageHero
          title={title}
          intro={intro}
          breadcrumbs={[
            { label: 'Situaties', href: '/situaties' },
            { label: breadcrumb, href },
          ]}
          image={image}
          primary={{ href: '/financieringsaanvraag', label: 'Aanvraag indienen' }}
          secondary={{ href: `${BORROWER_PAGE.href}#voorwaarden`, label: 'Voorwaarden en kosten' }}
          wide
          hideBreadcrumbs
        />

        {children}

        <FaqAndContact
          faq={faq}
          contact={{
            heading: 'Meer weten?',
            action: { href: '/financieringsaanvraag', label: 'Aanvraag indienen' },
            more: [
              { href: '/casussen', label: 'Casussen uit de praktijk' },
              { href: '/situaties', label: 'Alle situaties' },
            ],
          }}
        />
      </main>
      <Footer />
    </>
  )
}
