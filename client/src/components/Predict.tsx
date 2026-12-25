import { useEffect, useState } from 'react'
import type { Ball, Bucket, LeaderboardRow, Prediction } from '../../../shared/types'
import { MAX_OVERS } from '../../../server/src/scoring/scorecard'
import { api, MATCH, messageOf, type Session } from '../api'
import { Problem } from './Panel'

const BUCKETS: Bucket[] = ['0-5', '6-10', '11+']

interface Props {
  latest: Ball | undefined
  leaderboard: LeaderboardRow[]
  session: Session | null
  onLogin: () => void
  onError: (err: unknown) => void
}

/** The next over that has not started, or null when the match is in its last over. */
function nextOver(latest: Ball | undefined) {
  if (!latest) return { innings: 1, over: 1 }
  if (latest.over < MAX_OVERS) return { innings: latest.innings, over: latest.over + 1 }
  return latest.innings === 1 ? { innings: 2, over: 1 } : null
}

export function Predict({ latest, leaderboard, session, onLogin, onError }: Props) {
  const [mine, setMine] = useState<Prediction[]>([])
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const token = session?.token
  const target = nextOver(latest)
  const newMatch = latest?.innings === 1 && latest.over === 1

  // The leaderboard changes when an over has been scored, so that is when points may have changed
  useEffect(() => {
    if (!token) return
    const abort = new AbortController()
    api<Prediction[]>(`${MATCH}/predictions`, { token, signal: abort.signal })
      .then(setMine)
      .catch((err) => {
        if (!abort.signal.aborted) onError(err)
      })
    return () => abort.abort()
  }, [token, leaderboard, newMatch, onError])

  const shown = token ? mine : []
  const current = target && shown.find((p) => p.innings === target.innings && p.over === target.over)

  async function predict(bucket: Bucket) {
    if (!token) return onLogin()
    setSaving(true)
    setError(null)
    try {
      const saved = await api<Prediction>(`${MATCH}/predictions`, { token, body: { ...target, bucket } })
      setMine((list) => [saved, ...list])
    } catch (err) {
      setError(messageOf(err))
      onError(err)
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      {target ? (
        <fieldset disabled={saving}>
          <legend className="mb-2">
            How many runs in <strong>over {target.over}</strong>
            {target.innings !== latest?.innings && latest && ' of the second innings'}?
          </legend>
          <div className="grid grid-cols-3 gap-2">
            {BUCKETS.map((bucket) => (
              <button
                key={bucket}
                type="button"
                disabled={!!current}
                aria-pressed={current?.bucket === bucket}
                onClick={() => predict(bucket)}
                className="min-h-14 rounded-md border border-mute/60 text-lg font-semibold tabular-nums hover:bg-line aria-pressed:border-lamp aria-pressed:bg-lamp aria-pressed:text-night"
              >
                {bucket}
              </button>
            ))}
          </div>
          <p className="mt-2 text-sm text-mute" role="status">
            {current
              ? `Locked in: ${current.bucket}. Points come when the over ends.`
              : 'Right range 10 points, the one next to it 3. Closes on the first ball of the over.'}
          </p>
        </fieldset>
      ) : (
        <p className="text-mute">This is the last over. Predictions open again with the next match.</p>
      )}
      {error && <Problem>{error}</Problem>}

      {shown.length > 0 && (
        <>
          <h3 className="mt-4 mb-1 font-medium">Your predictions this match</h3>
          <ul className="text-sm tabular-nums">
            {shown.slice(0, 5).map((p) => (
              <li key={`${p.innings}.${p.over}`} className="flex justify-between border-b border-line py-1.5">
                <span>
                  Innings {p.innings}, over {p.over}: {p.bucket}
                </span>
                <span className={p.points ? 'font-semibold text-lamp' : 'text-mute'}>
                  {p.points === null ? 'waiting' : `+${p.points}`}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      <h3 className="mt-4 mb-1 font-medium">Leaderboard</h3>
      {leaderboard.length === 0 ? (
        <p className="text-sm text-mute">Nobody is on the board yet. Make the first prediction.</p>
      ) : (
        <ol className="text-sm tabular-nums">
          {leaderboard.slice(0, 10).map((row, i) => (
            <li
              key={row.userId}
              className={`flex gap-3 border-b border-line py-1.5 ${row.userId === session?.user.id ? 'font-semibold text-lamp' : ''}`}
            >
              <span className="w-5 shrink-0 text-right">{i + 1}</span>
              <span className="min-w-0 flex-1 truncate">{row.name}</span>
              <span>{row.points} pts</span>
            </li>
          ))}
        </ol>
      )}
    </>
  )
}
