import type { ReactNode } from 'react'
import type { Ball, MatchDetail } from '../../../shared/types'
import { getChase } from '../../../server/src/scoring/scorecard'
import { color, symbol } from '../ball'

export function Scoreboard({ match, feed, children }: { match: MatchDetail; feed: Ball[]; children?: ReactNode }) {
  const { innings } = match.scorecard
  const now = innings.at(-1)
  if (!now) {
    return (
      <section aria-label="Score" className="rounded-lg bg-panel p-4">
        <p className="text-lg font-semibold">{match.name}</p>
        <p className="text-mute">The first ball is about to be bowled.</p>
      </section>
    )
  }

  const batting = match.teams[innings.length - 1]
  const first = innings.length === 2 ? innings[0] : undefined
  const chase = getChase(match.scorecard)
  const latest = feed[0]
  const thisOver = latest
    ? feed.filter((b) => b.innings === latest.innings && b.over === latest.over && latest.seq - b.seq < 30).reverse()
    : []
  const batters = now.batters.filter((b) => !b.out)
  const bowler = now.bowlers.find((b) => b.name === latest?.bowler)

  return (
    <section aria-label="Score" className="rounded-lg bg-panel p-4">
      <p className="font-medium">{batting}</p>
      <div className="flex flex-wrap items-baseline gap-x-3">
        <p className="text-6xl font-bold tracking-tight text-lamp tabular-nums">
          {now.runs}/{now.wickets}
        </p>
        <p className="text-lg tabular-nums">{now.overs} overs</p>
      </div>
      <p className="mt-1 text-sm text-mute tabular-nums">
        Run rate {now.runRate.toFixed(2)}
        {chase && chase.runsNeeded > 0 && `, required ${chase.requiredRunRate.toFixed(2)}`}
      </p>
      {first && (
        <p className="mt-1 text-sm tabular-nums">
          {match.teams[0]} {first.runs}/{first.wickets}.{' '}
          <strong className="font-semibold">
            {chase && chase.runsNeeded > 0
              ? `${batting} need ${chase.runsNeeded} from ${chase.ballsLeft} balls.`
              : `${batting} won. The next match starts in a moment.`}
          </strong>
        </p>
      )}

      {latest && (
        <div className="mt-4">
          <h3 className="text-sm text-mute">Over {latest.over}</h3>
          <ol className="mt-1 flex flex-wrap gap-1.5">
            {thisOver.map((b) => (
              <li
                key={b.seq}
                className={`${color(b)} grid h-9 min-w-9 animate-bowled place-items-center rounded-full px-2 text-sm font-semibold`}
              >
                {symbol(b)}
              </li>
            ))}
          </ol>
        </div>
      )}

      <dl className="mt-4 grid gap-1 border-t border-line pt-3 text-sm tabular-nums">
        {batters.map((b) => (
          <div key={b.name} className="flex justify-between gap-3">
            <dt>
              {b.name}
              {b.name === latest?.batter && <span className="text-mute"> faced last ball</span>}
            </dt>
            <dd className="shrink-0">
              <strong>{b.runs}</strong> ({b.balls})
            </dd>
          </div>
        ))}
        {bowler && (
          <div className="flex justify-between gap-3 text-mute">
            <dt>{bowler.name}, bowling</dt>
            <dd className="shrink-0">
              {bowler.wickets}/{bowler.runs}
            </dd>
          </div>
        )}
      </dl>
      {children}
    </section>
  )
}
