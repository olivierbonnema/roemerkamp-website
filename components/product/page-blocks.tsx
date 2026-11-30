import type { ReactNode } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { SectionHeading } from '@/components/section-heading'

// The blocks of the pages in the short set-up of 30 November 2026: the two
// product pages ("Voor leningnemers", "Voor investeerders"), the cases (the
// overview and the page of each case), the overview of the situations and the
// eight situation pages.
//
// Olivier, 30 November 2026: the two pages must be far more minimal, like the
// home page is now. They held a lot of information, some of it twice, and he
// did not like the tables. So these blocks follow the home page: white
// sections that open with the orange bar and a serif heading, text beside a
// photograph, one purple button. No tables, no side column, no boxes.
// Later that day he asked for the cases page "op dezelfde manier", and then
// for every page that is not in the menu: it stays so that it is found through
// its search terms, it goes into the situation itself, nothing twice and
// nothing around it.
//
// Rules for a page built from these blocks:
//   - every fact stands on the page once. Figures go in the FactGrid, the
//     rest is said in sentences;
//   - what a reader may want to know but does not need at first sight goes in
//     the FaqAccordion (closed) or behind a link to an article;
//   - the heading font (font-serif) is for the page title and the headings
//     (h2) only. Everything else, the figures and the step numbers
//     included, is in the text font, as on the rest of the site (Olivier,
//     27 October and 30 November 2026);
//   - a situation page says what is different in that situation. What holds
//     for every loan (rate, costs, the steps) is on the product page and is
//     not repeated: the page links to it.

/** The page width and side margin of the home page; 20 px on a phone, like the page head. */
const CONTAINER = 'max-w-screen-2xl mx-auto px-5 md:px-4'

const TEXT = 'text-gray-700 leading-relaxed'

/* ── A section: the orange bar, a serif heading, then whatever it holds ── */

export function PageSection({ id, heading, children }: { id?: string; heading: string; children: ReactNode }) {
  return (
    <section id={id} className="bg-white py-14 md:py-20 scroll-mt-6">
      <div className={CONTAINER}>
        <SectionHeading>{heading}</SectionHeading>
        {children}
      </div>
    </section>
  )
}

/* ── Running text ── */

export function Text({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <p className={`${TEXT} ${className}`}>{children}</p>
}

/** A paragraph that opens with its subject in bold ("De exit. Hoe lost u af ..."). */
export function Point({ title, children }: { title: string; children: ReactNode }) {
  return (
    <p className={TEXT}>
      <strong className="font-semibold text-[#1e3a5f]">{title}</strong> {children}
    </p>
  )
}

/* ── Links ── */

interface Action {
  href: string
  label: string
}

/** The purple button of the home page. */
export function PillLink({ href, label }: Action) {
  return (
    <Link
      href={href}
      className="inline-block bg-[#311e86] text-white px-6 py-3 text-sm font-medium rounded-full hover:bg-[#261770] transition-colors"
    >
      {label}
    </Link>
  )
}

/** A quiet link to more on the same subject. */
export function MoreLink({ href, label }: Action) {
  return (
    <Link href={href} className="text-[#311e86] text-sm font-medium hover:underline">
      {label}
      <span aria-hidden="true"> &rsaquo;</span>
    </Link>
  )
}

/* ── The figures of the product, set like the head of a term sheet ──
   In the text font, like every figure elsewhere on the site. The heading
   font is Georgia on most machines, and Georgia draws old-style digits
   (a low 0), which reads poorly in an amount. */

export interface Fact {
  label: string
  value: string
  /** One short line under the figure. */
  note?: string
}

export function FactGrid({ items }: { items: Fact[] }) {
  return (
    <dl className="grid gap-x-12 gap-y-9 sm:grid-cols-2 lg:grid-cols-3 mt-10">
      {items.map((f) => (
        <div key={f.label} className="border-t border-[#1e3a5f]/20 pt-4">
          <dt className="text-[13px] text-gray-500">{f.label}</dt>
          <dd className="text-xl font-semibold leading-snug text-[#1e3a5f] mt-1.5">{f.value}</dd>
          {f.note && <dd className="text-[13px] leading-relaxed text-gray-500 mt-1.5 max-w-[42ch]">{f.note}</dd>}
        </div>
      ))}
    </dl>
  )
}

/* ── Text beside a photograph, as on the home page ── */

export function PhotoSection({
  id,
  heading,
  image,
  photoSide = 'left',
  children,
}: {
  id?: string
  heading: string
  image: { src: string; alt: string; position?: string }
  photoSide?: 'left' | 'right'
  children: ReactNode
}) {
  return (
    <section id={id} className="bg-white py-14 md:py-20 scroll-mt-6">
      <div className={CONTAINER}>
        <div className="grid md:grid-cols-2 gap-10 md:gap-12 items-center">
          <div className={`relative h-[260px] md:h-[420px] ${photoSide === 'right' ? 'md:order-2' : ''}`}>
            <Image
              src={image.src}
              alt={image.alt}
              fill
              sizes="(min-width: 768px) 50vw, 100vw"
              className="object-cover"
              style={{ objectPosition: image.position ?? 'center' }}
            />
          </div>
          <div>
            <SectionHeading>{heading}</SectionHeading>
            <div className="mt-6 space-y-4">{children}</div>
          </div>
        </div>
      </div>
    </section>
  )
}

/* ── Two headed columns of text side by side ── */

interface Column {
  /** For a link straight to this column, for example "#risico". */
  id?: string
  heading: string
  children: ReactNode
}

export function TwoColumns({ left, right }: { left: Column; right: Column }) {
  return (
    <section className="bg-white py-14 md:py-20">
      <div className={CONTAINER}>
        <div className="grid md:grid-cols-2 gap-14 md:gap-12 items-start">
          {[left, right].map((col) => (
            <div key={col.heading} id={col.id} className="scroll-mt-6">
              <SectionHeading>{col.heading}</SectionHeading>
              <div className="mt-6 space-y-4">{col.children}</div>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

/* ── Headed parts under each other: the story of a case ──
   Olivier, 30 November 2026: side by side the parts of a case were hard to
   read. They must stand under each other, neatly, as one whole. So each part
   is a row between thin lines, like the rows of the overview: its heading at
   the left, its text beside it. On a wide screen the text starts where the
   second column of the FactGrid above it starts, so the figures and the story
   stand on one grid. Below that width the heading stands above its text. */

export function Parts({ items }: { items: Column[] }) {
  return (
    <section className="bg-white pb-14 md:pb-20">
      <div className={CONTAINER}>
        <div className="border-b border-[#1e3a5f]/20">
          {items.map((p) => (
            <div
              key={p.heading}
              id={p.id}
              className="scroll-mt-6 border-t border-[#1e3a5f]/20 py-8 md:py-10 grid gap-y-4 lg:grid-cols-3 lg:gap-x-12"
            >
              <h2 className="text-xl font-serif font-semibold leading-snug text-balance text-[#311e86]">{p.heading}</h2>
              <div className="lg:col-span-2 space-y-4 max-w-3xl">{p.children}</div>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

/* ── The steps of a process, in the order they happen ── */

export interface Step {
  title: string
  text: string
}

export function StepRow({ items }: { items: Step[] }) {
  // Four steps stand in one row of four, five in a row of five on a wide screen.
  const columns = items.length === 4 ? 'lg:grid-cols-4' : 'lg:grid-cols-3 xl:grid-cols-5'
  return (
    <ol className={`grid gap-x-10 gap-y-6 sm:gap-y-8 sm:grid-cols-2 ${columns} mt-10 list-none p-0`}>
      {items.map((s, i) => (
        <li key={s.title} className="grid grid-cols-[2rem_minmax(0,1fr)] sm:block border-t border-[#1e3a5f]/20 pt-4">
          {/* Same size and line height as the title, so on a phone the two stand on one line. */}
          <span aria-hidden="true" className="block text-[15px] leading-6 font-semibold text-gray-500">
            {i + 1}
          </span>
          <div>
            <h3 className="text-[15px] leading-6 font-semibold text-[#1e3a5f] sm:mt-2">{s.title}</h3>
            <p className={`${TEXT} mt-1.5`}>{s.text}</p>
          </div>
        </li>
      ))}
    </ol>
  )
}

/* ── A few subjects side by side: a short title and what there is to say about it ──
   Takes the place of the lists of terms and of the tables with two columns of
   the earlier set-up. Each subject under a thin line, like a step without its
   number. With two columns it sets two things beside each other. */

export interface Topic {
  title: string
  /** One paragraph as a string, or several as elements. */
  text: ReactNode
}

export function TopicGrid({ items, columns = 3 }: { items: Topic[]; columns?: 2 | 3 | 4 }) {
  const cols = columns === 2 ? 'md:grid-cols-2' : columns === 4 ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-2 lg:grid-cols-3'
  return (
    <ul className={`grid gap-x-10 gap-y-7 ${cols} mt-8 list-none p-0`}>
      {items.map((t) => (
        <li key={t.title} className="border-t border-[#1e3a5f]/20 pt-4">
          <h3 className="text-[15px] leading-6 font-semibold text-[#1e3a5f]">{t.title}</h3>
          {typeof t.text === 'string' ? <p className={`${TEXT} mt-1.5`}>{t.text}</p> : <div className="mt-1.5 space-y-3">{t.text}</div>}
        </li>
      ))}
    </ul>
  )
}

/* ── A list of pages to read on: a headed link, two lines of text and a few figures ──
   For the overviews of the cases and of the situations. Rows between thin
   lines, no boxes and no photographs, so all of them fit on about one screen.
   The title is the link. */

export interface Story {
  href: string
  title: string
  text: string
  /** Two or three short figures, shown beside the text on a wide screen. */
  facts?: { label: string; value: string }[]
}

export function StoryList({ items, columns = 1 }: { items: Story[]; columns?: 1 | 2 }) {
  return (
    <section className="bg-white pt-8 md:pt-12 pb-2 md:pb-4">
      <div className={CONTAINER}>
        {/* Two columns only for rows without figures (the situations): a title and one line each. */}
        <ul className={`list-none m-0 p-0 border-b border-[#1e3a5f]/20 ${columns === 2 ? 'grid md:grid-cols-2 md:gap-x-12' : ''}`}>
          {items.map((s) => (
            <li
              key={s.href}
              className={`border-t border-[#1e3a5f]/20 py-7 md:py-8 ${s.facts ? 'grid gap-y-5 lg:grid-cols-2 lg:gap-x-12' : ''}`}
            >
              <div>
                {/* text-balance: a title that runs over two lines breaks in two even halves, not with one word left over. */}
                <h2 className="text-xl font-serif font-semibold leading-snug text-balance text-[#311e86]">
                  <Link href={s.href} className="hover:underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#311e86]">
                    {s.title}
                  </Link>
                </h2>
                <p className={`${TEXT} mt-2 max-w-[68ch]`}>{s.text}</p>
              </div>
              {/* Three equal columns, so the figures of all rows stand under each other. Below the wide layout they stay together at the left. */}
              {s.facts && (
                <dl className="grid grid-cols-3 gap-x-3 max-w-[24rem] lg:max-w-none lg:gap-x-8 lg:pt-1">
                  {s.facts.map((f) => (
                    <div key={f.label}>
                      <dt className="text-[13px] text-gray-500 whitespace-nowrap">{f.label}</dt>
                      <dd className="text-[15px] font-semibold text-[#1e3a5f] mt-1 whitespace-nowrap">{f.value}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

/* ── The last block: questions that open on a click, and beside them the telephone number ── */

function FaqAccordion({ items }: { items: { vraag: string; antwoord: string }[] }) {
  return (
    <div className="mt-8 border-t border-[#1e3a5f]/20">
      {items.map((item) => (
        <details key={item.vraag} className="group border-b border-[#1e3a5f]/20">
          <summary className="flex items-center justify-between gap-6 py-4 cursor-pointer list-none [&::-webkit-details-marker]:hidden text-[15px] font-semibold text-[#1e3a5f] hover:text-[#311e86] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#311e86]">
            {item.vraag}
            <svg aria-hidden="true" viewBox="0 0 12 12" className="w-3 h-3 flex-none text-[#311e86] transition-transform duration-200 motion-reduce:transition-none group-open:rotate-45">
              <path d="M6 0v12M0 6h12" stroke="currentColor" strokeWidth="1.5" fill="none" />
            </svg>
          </summary>
          <p className={`${TEXT} pb-5 pr-9`}>{item.antwoord}</p>
        </details>
      ))}
    </div>
  )
}

/** The closing of the home page: a heading, the telephone number and one button. Beside the button two or three quiet links at most. */
function ContactBlock({ heading, action, more = [] }: { heading: string; action: Action; more?: Action[] }) {
  return (
    <>
      <SectionHeading>{heading}</SectionHeading>
      <p className="text-gray-700 text-lg leading-relaxed mt-4">
        Bel{' '}
        <a href="tel:+31235173100" className="font-semibold text-[#311e86] hover:underline whitespace-nowrap">
          (023) 517 31 00
        </a>
      </p>
      <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
        <PillLink {...action} />
        {more.map((m) => (
          <MoreLink key={m.href} {...m} />
        ))}
      </div>
    </>
  )
}

/**
 * The questions stay closed, so the page stays short. Beside them the closing
 * of the home page: a heading, the telephone number and one button.
 */
export function FaqAndContact({
  faq,
  contact,
}: {
  faq: { vraag: string; antwoord: string }[]
  contact: { heading: string; action: Action; more?: Action[] }
}) {
  return (
    <section className="bg-white py-14 md:py-20">
      <div className={CONTAINER}>
        <div className="grid lg:grid-cols-2 gap-14 lg:gap-12 items-start">
          <div id="faq" className="scroll-mt-6">
            <SectionHeading>Veelgestelde vragen</SectionHeading>
            <FaqAccordion items={faq} />
          </div>
          <div id="contact" className="scroll-mt-6">
            <ContactBlock heading={contact.heading} action={contact.action} more={contact.more} />
          </div>
        </div>
      </div>
    </section>
  )
}

/** The last block of a page without questions: the closing of the home page by itself. */
export function ClosingContact({ heading, action, more }: { heading: string; action: Action; more?: Action[] }) {
  return (
    <section id="contact" className="bg-white py-14 md:py-20 scroll-mt-6">
      <div className={CONTAINER}>
        <ContactBlock heading={heading} action={action} more={more} />
      </div>
    </section>
  )
}
