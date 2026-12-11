import Image from "next/image"
import Link from "next/link"
import { SectionHeading } from "@/components/section-heading"

export function WealthManagementSection() {
  return (
    <section className="py-20 bg-white">
      <div className="max-w-screen-2xl mx-auto px-4">
        <div className="grid md:grid-cols-2 gap-12 items-center">
          {/* Left image */}
          <div className="relative h-[400px] overflow-hidden">
            <Image
              src="/images/voor-leningnemers-home.jpg"
              alt="Gesprek over financiering"
              fill
              className="object-cover scale-[1.2]"
              style={{ objectPosition: "center 35%" }}
            />
          </div>

          {/* Right content */}
          <div>
            <SectionHeading>Voor leningnemers</SectionHeading>
            <div className="mt-6 space-y-4">
              <p className="text-gray-700 leading-relaxed">
                Bancaire financiering niet mogelijk: Lange &amp; Partners kan in veel gevallen wel een tijdelijke financieringsoplossing bieden.
              </p>
              <p className="text-gray-700 leading-relaxed">
                Als het onderpand genoeg hypothecaire dekking geeft, de rentelasten betaald kunnen worden en er uitzicht is op aflossing binnen een redelijke termijn (tot 5 jaar), dan kan Lange &amp; Partners vaak een oplossing bieden.
              </p>
            </div>
            <Link
              href="/vastgoedfinanciering-zonder-bank"
              className="inline-block mt-8 bg-[#311e86] text-white px-6 py-3 text-sm font-medium rounded-full hover:bg-[#261770] transition-colors"
            >
              Ontdek financieringsmogelijkheden
            </Link>
          </div>
        </div>
      </div>
    </section>
  )
}
