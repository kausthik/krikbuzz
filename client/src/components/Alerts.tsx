import { useEffect, useState } from 'react'
import { api, MATCH, messageOf, type Session } from '../api'
import { alertsUntil, pushSupported, turnOffAlerts, turnOnAlerts } from '../push'
import { Problem } from './Panel'

interface Props {
  session: Session | null
  onLogin: () => void
  onError: (err: unknown) => void
}

export function Alerts({ session, onLogin, onError }: Props) {
  const [key, setKey] = useState<string | null>(null)
  const [until, setUntil] = useState(() => (pushSupported ? alertsUntil() : 0))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!pushSupported || !import.meta.env.PROD) return
    api<{ key: string | null }>(`${MATCH}/push`).then((r) => setKey(r.key), () => {})
  }, [])

  // Switch the button back when the hour is over
  useEffect(() => {
    if (!until) return
    const timer = setTimeout(() => setUntil(0), until - Date.now())
    return () => clearTimeout(timer)
  }, [until])

  if (!key) return null

  async function toggle() {
    if (!session) return onLogin()
    setBusy(true)
    setError(null)
    try {
      if (until) {
        await turnOffAlerts()
        setUntil(0)
      } else {
        setUntil(await turnOnAlerts(key!, session.token))
      }
    } catch (err) {
      setError(messageOf(err))
      onError(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-4 border-t border-line pt-3">
      <button type="button" className="btn-quiet text-sm" disabled={busy} onClick={toggle}>
        {busy ? 'One moment...' : until ? 'Turn off wicket alerts' : 'Alert me when a wicket falls'}
      </button>
      {until > 0 && (
        <p role="status" className="mt-2 text-sm text-mute">
          On until {new Date(until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.
        </p>
      )}
      {error && <Problem>{error}</Problem>}
    </div>
  )
}
