import type { ReactNode } from 'react'
import { Header } from '@/components/header'
import { Footer } from '@/components/footer'
import { BreadcrumbSchema } from '@/components/breadcrumb-schema'
import { FaqSchema } from '@/components/faq-schema'
import { PageHero } from '@/components/product/page-hero'
import type { FaqItem } from '@/lib/product-content'

interface Cta {
  href: string
  label: string
}

interface ProductPageProps {
  /** Path of the page, for example '/vastgoedfinanciering-zonder-bank'. */
  href: string
  /** Name in the breadcrumb data for search engines. */
  breadcrumb: string
  title: string
  /** One or two sentences under the title. The figures do not belong here: they are in the FactGrid. */
  intro: string
  image: { src: string; alt: string; position?: string }
  primary: Cta
  secondary?: Cta
  /** The questions the page shows in its FaqAccordion, for the FAQ data for search engines. */
  faq: FaqItem[]
  /** The sections of the page, built from components/product/page-blocks.tsx. */
  children: ReactNode
}

/**
 * The frame of a product page since 30 November 2026: the site head, the dark
 * page head with a photograph, the sections the page brings, the site foot.
 * As wide as the home page and without the visible "Home / ..." line (Olivier,
 * 26 November 2026). The side column, the contents list and the contact form
 * of the earlier set-up are gone (Olivier, 30 November 2026).
 */
export function ProductPage({ href, breadcrumb, title, intro, image, primary, secondary, faq, children }: ProductPageProps) {
  return (
    <>
      <BreadcrumbSchema items={[{ name: breadcrumb, href }]} />
      {faq.length > 0 && <FaqSchema items={faq} />}
      <Header />
      <main>
        <PageHero title={title} intro={intro} breadcrumbs={[{ label: breadcrumb, href }]} image={image} primary={primary} secondary={secondary} wide hideBreadcrumbs />
        {children}
      </main>
      <Footer />
    </>
  )
}
