import type { MatchState } from './useMatch'

// The last match state, so the scorecard still opens with no connection
const KEY = 'krikbuzz.match'

export interface Saved {
  state: MatchState
  savedAt: number
}

export function saveMatch(state: MatchState) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ state, savedAt: Date.now() } satisfies Saved))
  } catch {
    // storage is full or blocked: offline mode will simply have nothing to show
  }
}

export function loadSaved(): Saved | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Saved | null
    return saved?.state?.match?.scorecard && Array.isArray(saved.state.feed) ? saved : null
  } catch {
    return null
  }
}
