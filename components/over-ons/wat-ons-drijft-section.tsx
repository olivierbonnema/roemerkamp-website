import { SectionHeading } from "@/components/section-heading"

export function WatOnsDrijftSection() {
  return (
    <section className="py-16 bg-white">
      <div className="max-w-screen-2xl mx-auto px-4">
        <SectionHeading>Wat ons drijft</SectionHeading>

        <div className="mt-6 space-y-4 max-w-4xl">
          <p className="text-gray-700 leading-relaxed">
            Lange &amp; Partners zoekt altijd naar oplossingen voor problemen waar klanten mee komen. Zo ontstonden ook de eerste non-bancaire financieringen. Klanten kregen geen financiering via de bank en vroegen Lange &amp; Partners naar een oplossing.
          </p>
          <p className="text-gray-700 leading-relaxed">
            Zo zijn uit frustratie met de banken de non-bancaire leningen ontstaan. De leningen geven aan de ene kant een oplossing voor projecten die anders geen doorgang hadden kunnen vinden. Aan de andere kant kunnen beleggers (andere klanten) profiteren van een mooie vergoeding op dit deel van hun vermogen.
          </p>
        </div>
      </div>
    </section>
  )
}
