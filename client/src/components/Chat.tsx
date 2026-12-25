import { type FormEvent, useEffect, useRef, useState } from 'react'
import type { ChatMessage } from '../../../shared/types'
import { api, MATCH, messageOf, type Session } from '../api'
import { Problem } from './Panel'

interface Props {
  chat: ChatMessage[]
  session: Session | null
  onLogin: () => void
  onError: (err: unknown) => void
  onSent: (message: ChatMessage) => void
}

export function Chat({ chat, session, onLogin, onError, onSent }: Props) {
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const list = useRef<HTMLUListElement>(null)
  const atBottom = useRef(true)

  // Follow new messages, unless the fan has scrolled up to read older ones
  useEffect(() => {
    if (atBottom.current) list.current?.scrollTo({ top: list.current.scrollHeight })
  }, [chat])

  async function send(event: FormEvent) {
    event.preventDefault()
    if (!session || sending || !text.trim()) return
    setSending(true)
    setError(null)
    try {
      onSent(await api<ChatMessage>(`${MATCH}/chat`, { token: session.token, body: { text } }))
      setText('')
    } catch (err) {
      setError(messageOf(err))
      onError(err)
    } finally {
      setSending(false)
    }
  }

  return (
    <>
      {chat.length === 0 ? (
        <p className="mb-3 text-mute">No messages yet. Say something about the match.</p>
      ) : (
        <ul
          ref={list}
          aria-label="Chat messages"
          tabIndex={0}
          onScroll={({ currentTarget: el }) => {
            atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
          }}
          className="mb-3 max-h-80 overflow-y-auto"
        >
          {chat.map((m) => (
            <li key={m.id} className="py-1 text-sm break-words">
              <strong className={m.userId === session?.user.id ? 'text-lamp' : ''}>{m.name}</strong> {m.text}
            </li>
          ))}
        </ul>
      )}
      {session ? (
        <form onSubmit={send}>
          <label htmlFor="chat-text" className="mb-1 block text-sm">
            Your message
          </label>
          <div className="flex gap-2">
            <input id="chat-text" className="field" value={text} maxLength={280} autoComplete="off"
              onChange={(e) => setText(e.target.value)} />
            <button className="btn" disabled={sending}>
              {sending ? 'Sending' : 'Send'}
            </button>
          </div>
        </form>
      ) : (
        <button type="button" className="btn" onClick={onLogin}>
          Log in to chat
        </button>
      )}
      {error && <Problem>{error}</Problem>}
    </>
  )
}
