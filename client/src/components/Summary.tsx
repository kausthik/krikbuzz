import type { InningsSummary } from '../../../shared/types'

export function Summary({ summary }: { summary: InningsSummary }) {
  return (
    <section aria-label="Innings summary" className="rounded-lg bg-panel p-4">
      <h2 className="mb-2 text-lg font-semibold">
        {summary.innings === 2 ? 'Last match' : 'First innings'}: {summary.team}
      </h2>
      <ul className="grid gap-2 text-sm">
        {summary.highlights.map((highlight) => (
          <li key={highlight} className="border-t border-line pt-2">
            {highlight}
          </li>
        ))}
      </ul>
    </section>
  )
}
