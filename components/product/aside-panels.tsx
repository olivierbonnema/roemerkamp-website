interface KeyFact {
  label: string
  value: string
}

/**
 * Paneel met kerngegevens (bedrag, looptijd, LTV, rente, enzovoort).
 * Compact gehouden, zodat het paneel in beeld past naast een scrollend artikel.
 */
export function KeyFacts({ title = 'Kerngegevens', items }: { title?: string; items: KeyFact[] }) {
  return (
    <div className="border border-gray-200 border-t-[5px] border-t-[#f75d20] px-6 py-5 bg-white">
      <h3 className="text-lg font-semibold text-[#1e3a5f] mb-2">{title}</h3>
      <dl className="grid grid-cols-[120px_minmax(0,1fr)]">
        {items.map((f, i) => {
          const border = i === items.length - 1 ? '' : 'border-b border-gray-100'
          return (
            <div key={f.label} className="contents">
              <dt className={`py-2 pr-3 text-[15px] leading-snug text-[#5b6472] ${border}`}>{f.label}</dt>
              <dd className={`py-2 text-[15px] leading-snug font-medium text-[#1e3a5f] ${border}`}>{f.value}</dd>
            </div>
          )
        })}
      </dl>
    </div>
  )
}
