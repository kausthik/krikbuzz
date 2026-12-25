import { api, MATCH } from './api'

const KEY = 'krikbuzz.alertsUntil'

export const pushSupported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

/** When wicket alerts stop, in milliseconds, or 0 if they are off. */
export function alertsUntil(): number {
  try {
    const until = Number(localStorage.getItem(KEY))
    return until > Date.now() && Notification.permission === 'granted' ? until : 0
  } catch {
    return 0
  }
}

function remember(until: number) {
  try {
    localStorage.setItem(KEY, String(until))
  } catch {
    // alerts still work; the button just forgets its state on reload
  }
}

export async function turnOnAlerts(key: string, token: string): Promise<number> {
  // Asked first, because browsers only allow the question straight after a tap
  if ((await Notification.requestPermission()) !== 'granted') {
    throw new Error('Notifications are blocked. Allow them for this site in your browser settings.')
  }
  const registration = await navigator.serviceWorker.ready
  // A subscription is tied to the server key, so start fresh in case the key has changed
  await (await registration.pushManager.getSubscription())?.unsubscribe()
  // Some browsers never answer when their push service is blocked, so give up after a while
  const subscription = await Promise.race([
    registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('This browser could not set up notifications. Please try another one.')), 15_000),
    ),
  ])
  const { expiresAt } = await api<{ expiresAt: string }>(`${MATCH}/push`, { token, body: subscription.toJSON() })
  remember(Date.parse(expiresAt))
  return Date.parse(expiresAt)
}

/** The server finds out by itself: the push service answers "gone" and the server deletes the row. */
export async function turnOffAlerts() {
  const registration = await navigator.serviceWorker.ready
  await (await registration.pushManager.getSubscription())?.unsubscribe()
  remember(0)
}
