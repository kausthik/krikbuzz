import { useCallback, useState } from 'react'
import { ApiError, loadSession, saveSession, type Session } from './api'
import { label, outcome } from './ball'
import { Alerts } from './components/Alerts'
import { Ask } from './components/Ask'
import { Chat } from './components/Chat'
import { Feed } from './components/Feed'
import { LoginDialog } from './components/LoginDialog'
import { Panel, Problem } from './components/Panel'
import { Predict } from './components/Predict'
import { Scoreboard } from './components/Scoreboard'
import { Scorecard } from './components/Scorecard'
import { Summary } from './components/Summary'
import { useMatch } from './useMatch'

const TABS = ['Balls', 'Predict', 'Chat', 'Ask', 'Card'] as const

const STATUS = {
  connecting: { text: 'Connecting...', dot: 'bg-mute' },
  live: { text: 'Live', dot: 'bg-live motion-safe:animate-pulse' },
  reconnecting: { text: 'Reconnecting...', dot: 'bg-lamp' },
  offline: { text: 'Offline', dot: 'bg-mute' },
}

export default function App() {
  const { state, connection, error, savedAt, retry, dispatch } = useMatch()
  const [session, setSession] = useState(loadSession)
  const [loginOpen, setLoginOpen] = useState(false)
  const [tab, setTab] = useState<(typeof TABS)[number]>('Balls')

  function changeSession(next: Session | null) {
    saveSession(next)
    setSession(next)
  }
  const openLogin = () => setLoginOpen(true)
  // An expired login: forget it and ask again
  const onError = useCallback((err: unknown) => {
    if (err instanceof ApiError && err.status === 401) {
      saveSession(null)
      setSession(null)
      setLoginOpen(true)
    }
  }, [])

  const latest = state?.feed[0]
  const status = STATUS[connection]

  return (
    <div className="mx-auto max-w-6xl p-3 pb-24 lg:pb-6">
      <header className="mb-3 flex items-center justify-between gap-2">
        <h1 className="text-xl font-bold">Krikbuzz</h1>
        {!error && (
          <p role="status" className="flex items-center gap-2 text-sm">
            <span className={`size-2.5 rounded-full ${status.dot}`} />
            {status.text}
          </p>
        )}
        {session ? (
          <button type="button" className="btn-quiet text-sm" onClick={() => changeSession(null)}>
            Log out
          </button>
        ) : (
          <button type="button" className="btn-quiet text-sm" onClick={openLogin}>
            Log in
          </button>
        )}
      </header>

      <p aria-live="polite" className="sr-only">
        {latest && `${label(latest)}, ${latest.batter}: ${outcome(latest)}`}
      </p>

      <main>
        {error ? (
          <div className="rounded-lg bg-panel p-4">
            <Problem>{error}</Problem>
            <button type="button" className="btn mt-3" onClick={retry}>
              Try again
            </button>
          </div>
        ) : !state ? (
          <div role="status" className="grid gap-3">
            <span className="sr-only">Loading the match</span>
            <div className="h-64 rounded-lg bg-panel motion-safe:animate-pulse" />
            <div className="h-96 rounded-lg bg-panel motion-safe:animate-pulse" />
          </div>
        ) : (
          <div className="grid items-start gap-3 lg:grid-cols-3">
            <div className="grid min-w-0 gap-3">
              {savedAt && (
                <p role="status" className="rounded-md border border-lamp px-3 py-2 text-sm">
                  You are offline. This is the score from{' '}
                  {new Date(savedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}. It updates by itself
                  once you are back online.
                </p>
              )}
              <Scoreboard match={state.match} feed={state.feed}>
                <Alerts session={session} onLogin={openLogin} onError={onError} />
              </Scoreboard>
              <Panel title="Predict the next over" hidden={tab !== 'Predict'}>
                <Predict latest={latest} leaderboard={state.leaderboard} session={session} onLogin={openLogin} onError={onError} />
              </Panel>
            </div>
            <div className="grid min-w-0 gap-3">
              <Panel title="Ball by ball" hidden={tab !== 'Balls'}>
                <Feed feed={state.feed} />
              </Panel>
              {state.summary && (
                <div className={tab === 'Balls' || tab === 'Card' ? '' : 'hidden lg:block'}>
                  <Summary summary={state.summary} />
                </div>
              )}
              <Panel title="Ask the match" hidden={tab !== 'Ask'}>
                <Ask session={session} onLogin={openLogin} onError={onError} />
              </Panel>
            </div>
            <div className="grid min-w-0 gap-3">
              <Panel title="Fan chat" hidden={tab !== 'Chat'}>
                <Chat chat={state.chat} session={session} onLogin={openLogin} onError={onError}
                  onSent={(message) => dispatch({ type: 'chat', ...message })} />
              </Panel>
              <Panel title="Scorecard" hidden={tab !== 'Card'}>
                <Scorecard match={state.match} />
              </Panel>
            </div>
          </div>
        )}
      </main>

      {state && !error && (
        <nav aria-label="Sections" className="fixed inset-x-0 bottom-0 grid grid-cols-5 border-t border-line bg-night pb-[env(safe-area-inset-bottom)] lg:hidden">
          {TABS.map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={tab === name}
              onClick={() => setTab(name)}
              className="min-h-14 border-t-2 border-transparent text-sm -outline-offset-4 aria-pressed:border-lamp aria-pressed:font-semibold aria-pressed:text-lamp"
            >
              {name}
            </button>
          ))}
        </nav>
      )}

      {loginOpen && (
        <LoginDialog
          onClose={() => setLoginOpen(false)}
          onDone={(next) => {
            changeSession(next)
            setLoginOpen(false)
          }}
        />
      )}
    </div>
  )
}
