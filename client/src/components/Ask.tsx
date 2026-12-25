import { type FormEvent, useEffect, useRef, useState } from 'react'
import { api, MATCH, messageOf, type Session } from '../api'
import { listen, speak, voiceSupported } from '../voice'
import { Problem } from './Panel'

const IDEAS = ['What is the score?', 'Who is the top scorer?', 'Who is the best bowler?']

interface Props {
  session: Session | null
  onLogin: () => void
  onError: (err: unknown) => void
}

export function Ask({ session, onLogin, onError }: Props) {
  const [question, setQuestion] = useState('')
  const [reply, setReply] = useState<{ question: string; answer: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)

  const [listening, setListening] = useState(false)
  const microphone = useRef<AbortController>(null)
  useEffect(() => () => microphone.current?.abort(), [])

  async function askByVoice() {
    if (listening) return microphone.current?.abort()
    microphone.current = new AbortController()
    setListening(true)
    setError(null)
    try {
      const heard = await listen(microphone.current.signal)
      setListening(false)
      if (heard) await ask(heard, true)
    } catch (err) {
      setListening(false)
      setError(messageOf(err))
    }
  }

  async function ask(asked: string, aloud = false) {
    if (!session) return onLogin()
    if (asking || !asked.trim()) return
    setAsking(true)
    setError(null)
    try {
      const { answer } = await api<{ answer: string }>(`${MATCH}/ask`, { token: session.token, body: { question: asked } })
      setReply({ question: asked, answer })
      if (aloud) speak(answer)
      setQuestion('')
    } catch (err) {
      setError(messageOf(err))
      onError(err)
    } finally {
      setAsking(false)
    }
  }

  return (
    <>
      <div aria-live="polite">
        {listening ? (
          <p className="mb-3 text-lamp">Listening. Ask your question now.</p>
        ) : asking ? (
          <p className="mb-3 text-mute">Checking the scorecard...</p>
        ) : reply ? (
          <div className="mb-3 rounded-md bg-night p-3">
            <p className="text-sm text-mute">{reply.question}</p>
            <p className="mt-1">{reply.answer}</p>
          </div>
        ) : (
          <p className="mb-3 text-mute">Answers come only from the balls bowled in this match.</p>
        )}
      </div>
      {session ? (
        <form
          onSubmit={(event: FormEvent) => {
            event.preventDefault()
            void ask(question)
          }}
        >
          <label htmlFor="ask-question" className="mb-1 block text-sm">
            Your question
          </label>
          <div className="flex gap-2">
            <input id="ask-question" className="field" value={question} maxLength={300} autoComplete="off"
              onChange={(e) => setQuestion(e.target.value)} />
            <button className="btn" disabled={asking}>
              Ask
            </button>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {voiceSupported && (
              <button type="button" className="btn-quiet text-sm" disabled={asking} aria-pressed={listening} onClick={askByVoice}>
                {listening ? 'Stop listening' : 'Ask by voice'}
              </button>
            )}
            {IDEAS.map((idea) => (
              <button key={idea} type="button" className="btn-quiet text-sm" disabled={asking} onClick={() => ask(idea)}>
                {idea}
              </button>
            ))}
          </div>
        </form>
      ) : (
        <button type="button" className="btn" onClick={onLogin}>
          Log in to ask
        </button>
      )}
      {error && <Problem>{error}</Problem>}
    </>
  )
}
