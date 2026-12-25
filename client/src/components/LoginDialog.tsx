import { type FormEvent, useEffect, useRef, useState } from 'react'
import { api, messageOf, type Session } from '../api'
import { Problem } from './Panel'

export function LoginDialog({ onDone, onClose }: { onDone: (session: Session) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [isNew, setIsNew] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => dialog.current?.showModal(), [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const body = Object.fromEntries(new FormData(event.currentTarget))
    setBusy(true)
    setError(null)
    try {
      onDone(await api<Session>(isNew ? '/auth/signup' : '/auth/login', { body }))
    } catch (err) {
      setError(messageOf(err))
      setBusy(false)
    }
  }

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby="login-title"
      className="m-auto w-[min(22rem,calc(100vw-2rem))] rounded-lg bg-panel p-5 text-chalk backdrop:bg-black/70"
    >
      <h2 id="login-title" className="mb-4 text-xl font-semibold">
        {isNew ? 'Create your account' : 'Log in'}
      </h2>
      <form onSubmit={submit} className="grid gap-3">
        {isNew && (
          <label className="grid gap-1 text-sm">
            Name other fans will see
            <input className="field" name="name" required maxLength={40} autoComplete="nickname" />
          </label>
        )}
        <label className="grid gap-1 text-sm">
          Email
          <input className="field" name="email" type="email" required autoComplete="email" autoFocus />
        </label>
        <label className="grid gap-1 text-sm">
          {isNew ? 'Password, at least 6 characters' : 'Password'}
          <input className="field" name="password" type="password" required minLength={isNew ? 6 : undefined}
            autoComplete={isNew ? 'new-password' : 'current-password'} />
        </label>
        {error && <Problem>{error}</Problem>}
        <button className="btn" disabled={busy}>
          {busy ? 'One moment...' : isNew ? 'Create account' : 'Log in'}
        </button>
      </form>
      <div className="mt-3 flex flex-wrap justify-between gap-2">
        <button type="button" className="min-h-11 underline" onClick={() => { setIsNew(!isNew); setError(null) }}>
          {isNew ? 'I have an account' : 'Create an account'}
        </button>
        <button type="button" className="min-h-11 text-mute" onClick={() => dialog.current?.close()}>
          Cancel
        </button>
      </div>
    </dialog>
  )
}
