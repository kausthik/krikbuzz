# Architecture

One Node process does everything: it serves the React app, the API and the WebSocket, and it bowls the balls. Postgres is the only store.

```mermaid
flowchart LR
  Fan[Browser: React] -- HTTP /api --> API[Express routes]
  Fan <-- WebSocket /ws --> Hub[WebSocket hub]
  Sim[Simulator, every 2.5 s] --> Bowl[bowl]
  API -- admin simulate --> Bowl
  Bowl -- 1. save --> DB[(Postgres)]
  Bowl -- 2. broadcast --> Hub
  Bowl -. 3. in the background .-> Com[Commentary]
  Com --> Hub
  API --> DB
  Hub -- missed balls --> DB
  API -- chat, ask --> Groq[Groq LLM]
  Com --> Groq
```

## Where things are

| Folder | Job |
|---|---|
| `server/src/simulator` | The scripted match, saving a ball, the timer and its lock |
| `server/src/ws/hub.ts` | Connections, catch-up, broadcast |
| `server/src/scoring` | Scorecard and prediction points. Pure functions |
| `server/src/routes` | HTTP endpoints |
| `server/src/ai` | Groq client, moderation, commentary, ask |
| `client/src/useMatch.ts` | Loads the match, holds the WebSocket, reconnects |

## Data model

```mermaid
erDiagram
  users ||--o{ predictions : makes
  users ||--o{ chat_messages : writes
  matches ||--o{ balls : has
  matches ||--o{ predictions : has
  matches ||--o{ chat_messages : has
  matches ||--o{ commentary_cache : has
```

| Table | Key | Note |
|---|---|---|
| `users` | `id`, unique `email` | bcrypt hash, role `fan` or `admin` |
| `matches` | `id` | only `demo` |
| `balls` | `(match_id, seq)` | `seq` has no gaps and never restarts |
| `predictions` | `(user_id, match_id, cycle, innings, over)` | `points` is null until the over ends |
| `chat_messages` | `id` | |
| `commentary_cache` | `(match_id, script_index)` | one line per scripted ball |

`cycle` goes up each time the demo match repeats. Without it, a fan could predict each over only once, ever.

## The important flows

### A ball
1. One transaction locks the match row, takes the next `seq`, and inserts the ball. If the ball ends an over, the same transaction scores that over's predictions.
2. After the commit, the hub sends it to every fan. The JSON is built once, not once per fan.
3. Commentary runs afterwards and arrives as its own message with the same `seq`.

Scoring in the same transaction means an over is scored exactly once, even if the server crashes: either the ball and the points are both saved, or neither is.

### A reconnect
1. The browser reconnects with `since=<last seq it has>`.
2. The hub adds the fan to the list first, but holds back new balls.
3. It reads the missed balls from Postgres and sends them in order.
4. It sends the held balls, skipping any already sent, and marks the fan live.

Joining before reading is what matters. If we read first, a ball saved between the read and the join would be lost. The hub also remembers each fan's last `seq`: if a new ball is not the next one, it runs the same catch-up again.

### A prediction
One transaction takes a share lock on the match row, checks that the over has not started, and inserts. Bowling needs the same row exclusively, so a ball cannot be saved between the check and the insert. The primary key rejects doubles, even when two requests arrive together.

### Ask the match
1. Clear refusals (weather, "who will win?", prompt injection) stop before the LLM.
2. Code calculates every statistic from the stored balls of this run of the match.
3. The LLM gets only those statistics and the question, and writes one sentence.
4. Every number in that sentence must exist in the statistics, and it must mention a number or a name from the match. Otherwise a template answer or a safe refusal is used.

What this does not catch: a real number attached to the wrong player. The number is genuine, but the sentence can still be wrong.

## Trade-offs

- **Not Next.js.** We need one long-running process for the WebSocket hub and the simulator. Serverless functions do not stay alive.
- **`ws`, not Socket.IO.** The tests use a plain WebSocket, and Socket.IO has its own protocol.
- **One process.** It is simple and has one URL. The hub and the rate limits live in its memory, so a second server would need Redis.
- **Two servers during a deploy.** A Postgres advisory lock lets only one bowl. The other reads new balls from the database twice a second and passes them on. Chat is not passed between the two during those seconds.
- **Every ball is kept.** The contract promises every ball after `since`, so nothing is deleted. History is read in pages of 1,000 to keep memory flat.
- **The JWT holds only the user id.** The role is read from the database on each request, so it is always current. That costs one small query.

## What breaks first at 100,000 fans

1. **The single hub.** One process cannot hold and write to that many sockets. Fix: several hub servers fed by Redis pub/sub, still with one simulator.
2. **The rush of reconnects.** If a server restarts, every fan asks Postgres for missed balls at once. Clients already wait a random time before retrying. The next fix is keeping the last few hundred balls in memory, so most reconnects never reach the database.
