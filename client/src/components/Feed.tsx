import type { Ball } from '../../../shared/types'
import { color, label, outcome, symbol } from '../ball'

export function Feed({ feed }: { feed: Ball[] }) {
  if (feed.length === 0) return <p className="text-mute">No balls yet. They appear here as they are bowled.</p>
  return (
    <ol aria-label="Latest balls, newest first" tabIndex={0} className="max-h-[32rem] overflow-y-auto">
      {feed.map((b) => (
        <li key={b.seq} className="flex animate-bowled gap-3 border-b border-line py-2.5 last:border-0">
          <span className="w-9 shrink-0 pt-1.5 text-sm text-mute tabular-nums">{label(b)}</span>
          <span
            aria-hidden="true"
            className={`${color(b)} grid h-8 min-w-8 shrink-0 place-items-center self-start rounded-full px-1.5 text-sm font-semibold`}
          >
            {symbol(b)}
          </span>
          <div className="min-w-0">
            <p className="text-sm">
              <strong className="font-semibold">{outcome(b)}</strong>{' '}
              <span className="text-mute">
                {b.bowler} to {b.batter}
              </span>
            </p>
            {b.commentary && <p className="text-sm">{b.commentary}</p>}
          </div>
        </li>
      ))}
    </ol>
  )
}
