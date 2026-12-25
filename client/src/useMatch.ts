import { useEffect, useReducer, useState } from 'react'
import type { Ball, ChatMessage, LeaderboardRow, MatchDetail, ServerMessage } from '../../shared/types'
import { applyBall } from '../../server/src/scoring/scorecard'
import { api, MATCH, messageOf } from './api'

const FEED_SIZE = 40
const CHAT_SIZE = 100

export interface MatchState {
  match: MatchDetail
  /** Newest first */
  feed: Ball[]
  chat: ChatMessage[]
  leaderboard: LeaderboardRow[]
}

function reduce(state: MatchState | null, message: { type: 'loaded'; state: MatchState } | ServerMessage): MatchState | null {
  if (message.type === 'loaded') return message.state
  if (!state) return state
  switch (message.type) {
    case 'ball':
      if (message.seq <= state.match.lastSeq) return state // already counted
      return {
        ...state,
        match: { ...state.match, lastSeq: message.seq, scorecard: applyBall(state.match.scorecard, message) },
        feed: [message, ...state.feed].slice(0, FEED_SIZE),
      }
    case 'commentary':
      return { ...state, feed: state.feed.map((b) => (b.seq === message.seq ? { ...b, commentary: message.text } : b)) }
    case 'chat':
      if (state.chat.some((m) => m.id === message.id)) return state
      return { ...state, chat: [...state.chat, message].slice(-CHAT_SIZE) }
    case 'leaderboard':
      return { ...state, leaderboard: message.leaderboard }
  }
}

export type Connection = 'connecting' | 'live' | 'reconnecting'

/** Loads the match once, then keeps it up to date over one WebSocket that reconnects by itself. */
export function useMatch() {
  const [state, dispatch] = useReducer(reduce, null)
  const [connection, setConnection] = useState<Connection>('connecting')
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const abort = new AbortController()
    const { signal } = abort
    let ws: WebSocket | undefined
    let timer: number | undefined
    let failures = 0
    let lastSeq = 0

    function connect() {
      const scheme = location.protocol === 'https:' ? 'wss' : 'ws'
      ws = new WebSocket(`${scheme}://${location.host}/ws?matchId=demo&since=${lastSeq}`)
      ws.onopen = () => {
        setConnection('live')
        // Chat and leaderboard have no replay, so a reconnecting fan fetches them again
        if (failures > 0) void refreshSocial()
        failures = 0
      }
      ws.onmessage = (event) => {
        const message = JSON.parse(event.data) as ServerMessage
        if (message.type === 'ball') lastSeq = Math.max(lastSeq, message.seq)
        dispatch(message)
      }
      ws.onclose = () => {
        if (signal.aborted) return
        setConnection('reconnecting')
        // 0.5s, 1s, 2s ... up to 10s, with some randomness so fans do not all return at once
        const wait = Math.min(10_000, 500 * 2 ** failures++) * (0.5 + Math.random() / 2)
        timer = window.setTimeout(connect, wait)
      }
    }

    async function refreshSocial() {
      try {
        const [chat, leaderboard] = await Promise.all([
          api<ChatMessage[]>(`${MATCH}/chat`, { signal }),
          api<LeaderboardRow[]>(`${MATCH}/leaderboard`, { signal }),
        ])
        for (const message of chat) dispatch({ type: 'chat', ...message })
        dispatch({ type: 'leaderboard', leaderboard })
      } catch {
        // live updates continue; the next reconnect tries again
      }
    }

    async function load() {
      try {
        const [match, chat, leaderboard] = await Promise.all([
          api<MatchDetail>(MATCH, { signal }),
          api<ChatMessage[]>(`${MATCH}/chat`, { signal }),
          api<LeaderboardRow[]>(`${MATCH}/leaderboard`, { signal }),
        ])
        const since = Math.max(0, match.lastSeq - FEED_SIZE)
        const { balls } = await api<{ balls: Ball[] }>(`${MATCH}/balls?since=${since}`, { signal })
        const feed = balls.filter((b) => b.seq <= match.lastSeq).reverse()
        dispatch({ type: 'loaded', state: { match, feed, chat, leaderboard } })
        lastSeq = match.lastSeq
        connect()
      } catch (err) {
        if (!signal.aborted) setError(messageOf(err))
      }
    }

    // Do not sit out the backoff once the phone is back online
    const online = () => {
      if (ws?.readyState !== WebSocket.CLOSED) return
      clearTimeout(timer)
      connect()
    }
    window.addEventListener('online', online)
    void load()
    return () => {
      abort.abort()
      window.removeEventListener('online', online)
      clearTimeout(timer)
      ws?.close()
    }
  }, [attempt])

  const retry = () => {
    setError(null)
    setAttempt((n) => n + 1)
  }
  return { state, connection, error, retry, dispatch }
}
