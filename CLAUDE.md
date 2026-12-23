# Krikbuzz Live

A real-time, mobile-first cricket match centre with AI. This is a solo build assessment.

- **Deadline:** Sun 27 Dec 2026, 11:59 PM IST. Aim to submit by 9 PM.
- **Marks:** 100 core + up to 30 bonus.
- **Three promises:** every ball reaches every fan within 1 second; a reconnecting fan misses nothing; the app feels alive.

## How to work with me

1. Work on **one build step at a time** (list below). After each step, stop and wait for me to say "next".
2. Before coding a step, say in a few lines what you will build. Afterwards, explain how it works in simple English, because I must defend this code in a walkthrough.
3. Run type-check and tests before calling a step done. Tell me honestly if something fails or was not tested.
4. Make small commits with clear messages as work is finished. Never backdate commits.
5. Never print, commit or ask me to paste secrets. I fill in `.env` and the Render settings myself.
6. Keep an "AI usage log" in `README.md`, updated at every step.
7. Do not start "good to have" or bonus work until M1 to M7 are done.
8. If something here is unclear or looks wrong, ask before changing the contract.

## Tech stack (decided)

| Part | Choice |
|---|---|
| Language | TypeScript (strict) everywhere |
| Client | React + Vite + Tailwind |
| Server | Node + Express + `ws` (not Socket.IO, because the tests use a plain WebSocket) |
| Database | Postgres on Neon |
| Auth | JWT + bcrypt |
| Validation | Zod |
| LLM | Groq, model name from env, with template fallback |
| Tests | Vitest |
| Hosting | One Render web service. Express also serves the built client, so there is one URL and no CORS |

**Why not Next.js:** the app needs one long-running process for the WebSocket hub and the simulator. Record this trade-off in `ARCHITECTURE.md`.

## Folder structure

```
client/                 React app
server/src/routes/      auth, matches, predictions, chat, ask
server/src/ws/          WebSocket hub
server/src/simulator/   ball generator
server/src/scoring/     scorecard and prediction points (pure functions)
server/src/ai/          commentary, ask, moderation
server/src/db/          schema, migrations, queries
server/tests/
shared/                 types used by client and server
.env.example  README.md  ARCHITECTURE.md
```

## API contract (fixed: automated tests use it)

Do not rename paths, fields or values.

| Endpoint | Rule |
|---|---|
| `GET /api/health` | `{ "status": "ok" }` |
| `POST /api/auth/signup` `{email,password,name}` | `{ "token": "...", "user": {...} }` |
| `POST /api/auth/login` `{email,password}` | `{ "token": "...", "user": {...} }` |
| `GET /api/matches` | List of matches, including id `demo` |
| `GET /api/matches/:id/balls?since=<seq>` | `{ "balls": [...] }`, every ball with seq **greater than** `since` |
| `WS /ws?matchId=<id>&since=<seq>` | Missed balls first, then live. Each ball is JSON with `"type": "ball"` and an increasing integer `"seq"` |
| `POST /api/matches/:id/predictions` `{innings,over,bucket}` | bucket is exactly `0-5`, `6-10` or `11+` |
| `GET /api/matches/:id/leaderboard` | Prediction leaderboard |
| `POST /api/matches/:id/chat` `{text}` | HTTP 422 when moderation blocks it |
| `POST /api/matches/:id/ask` `{question}` | `{ "answer": "..." }` |
| `POST /api/matches/:id/simulate` | Admin only |

Auth uses `Authorization: Bearer <token>`.

### Our own decisions (the brief does not fix these; list them in the README)

- Login required: predictions, chat, ask, simulate. Everything else is public, including the WebSocket.
- Status codes: 400 invalid input, 401 no or bad token, 403 wrong role, 404 unknown match, 409 locked or duplicate prediction, 429 rate limit.
- Extra endpoint `GET /api/matches/:id`: current scorecard plus `lastSeq`, so a page load does not need the full ball history.
- `simulate` takes an optional `{ "count": 1-36 }` and bowls that many balls immediately.
- Over numbers are 1-based in the API. Score display uses cricket notation, such as `7.3`.
- An over's runs include wides and no-balls.
- An "ask" refusal is still HTTP 200 with an `answer`.
- Other WebSocket messages use different types: `commentary`, `chat`, `leaderboard`. Only balls use `"type": "ball"`.

## Data model

- **users:** id, email (unique, lowercase), password_hash, name, role (`fan` or `admin`), created_at
- **matches:** id, name, teams, status
- **balls:** match_id, seq, cycle, innings, over, ball data (batter, bowler, runs off bat, extras, extra type, wicket), script_index, created_at. **Unique (match_id, seq)**
- **predictions:** user_id, match_id, cycle, innings, over, bucket, points (null until scored). **Unique (user_id, match_id, cycle, innings, over)**
- **chat_messages:** id, match_id, user_id, text, created_at
- **commentary_cache:** match_id, script_index, text, source (`ai` or `template`). Unique (match_id, script_index)

`cycle` is internal. The demo match repeats forever: `innings` stays 1 or 2 in the API, `cycle` goes up on every repeat, and `seq` never restarts. Without `cycle`, the unique rule would block fans from predicting the same over on the next repeat.

## Requirements and design

### M1 Auth and roles (10)
- Hash passwords. Never return the hash.
- Every signup is a `fan`. Ignore any `role` in the body. Create the admin with a seed script.
- Check roles on the server for every protected route.

### M2 Live feed (12)
- Save the ball first, then broadcast it.
- Scorecard is a pure function of the stored balls.
- Wides and no-balls add 1 run plus any extra runs and are **not** legal balls.
- Overs = legal balls / 6, shown as `overs.balls`. Run rate = runs / legal balls x 6. Never divide by `7.3`, and never work out overs from `seq`.
- Simulator: match id `demo`, one ball every 2.5 seconds (the brief needs at least one every 3), looping forever. It is a fixed scripted match of about 240 legal balls across two innings, with fictional teams and players.
- On restart, resume from the last saved ball. Only one simulator may run: use a Postgres advisory lock on a direct (not pooled) Neon connection, because deploys can briefly overlap two servers.

### M3 Realtime (20, the most important)
Connection order matters, so that no ball is lost between the read and the join:
1. Add the client to the live list, but hold its new balls.
2. Read balls with seq > since from the database.
3. Send them in order.
4. Send the held balls, skipping any seq already sent.
5. Mark the client live.

- HTTP and WebSocket share one `getBallsSince(matchId, seq)` function.
- Stringify each ball once per broadcast. Ping clients to find dead connections. Drop very slow clients; they reconnect with `since`.
- The client stores its last seq, reconnects with backoff and ignores duplicate seqs.

### M4 Predictions (15)
- The UI offers the next over. The server accepts any over that has not started and returns 409 once its first delivery (even a wide) is bowled.
- The database unique rule stops doubles; do not rely on a check in code.
- Avoid the race between a prediction and the first ball of the over: do the lock check and insert in one transaction.
- Score when the over ends, or when the innings ends mid-over. Right bucket 10, adjacent bucket 3, otherwise 0. Score each over once only, even after a restart. Then broadcast the leaderboard.

### M5 Fan chat (10)
- Order: auth, validate, rate limit, moderation, save, broadcast.
- 5 messages in any 10 seconds are allowed; the 6th gets 429. The rate limit runs before the AI call.
- Moderation must handle English, Hindi and Hinglish abuse. Blocked text gets 422 and is never broadcast.
- If the LLM fails or times out, use a blocked-words list.

### M6 AI (18)
**Commentary:** one line per ball, from that ball's data only. Do not invent shot direction or anything not in the data. It runs in the background, never delays a ball, and is sent as a separate `commentary` message with the same `seq`.

Groq's free quota is far too small for a call per ball. Generate each scripted ball's line once, save it in `commentary_cache`, and reuse it on every repeat. Use a template until the AI line exists. Respect the rate limits, and explain this in the README.

**Ask the match:** code calculates the numbers; the LLM only writes the sentence.
1. Calculate stats from stored balls of the current cycle.
2. Send the LLM only the question and those stats, telling it to refuse anything they cannot answer.
3. Check that every number in the answer exists in the stats. If not, return a safe answer.
4. Treat the question as untrusted text. Refuse prompt injection, weather and "who will win?".

### M7 Product quality (part of Engineering, 15)
- Design for 360px width first.
- Every section has loading, empty and error states. Show "Live" or "Reconnecting...".
- Full keyboard use, labelled inputs, visible focus, good contrast, and `aria-live` for new balls.

## Tests that must exist

- Score example: `4, wide, 1, wicket, no-ball + 2, 0` gives 9 runs, 1 wicket, overs `0.4`, run rate 13.5
- Prediction example: `1, 4, wide, 0, 6, wicket, 1` totals 13, so the bucket is `11+`; a `6-10` prediction gets 3 points
- Contract tests for every endpoint, including 401, 403, 409, 422 and 429
- Two simultaneous identical predictions: only one is saved
- Reconnect with `since`: every missed ball, in order, no gaps or duplicates, before live balls
- A load script: 50 WebSocket clients on a given URL, reporting the slowest delivery

## Build steps

| # | Step | Marks | Day |
|---|---|---|---|
| 1 | Public repo, .gitignore, .env.example, health API, first deploy | 4 | Wed |
| 2 | Database tables and admin seed script | 4 | Wed |
| 3 | Signup, login, fan and admin roles | 8 | Wed |
| 4 | Score function with unit tests | 6 | Thu |
| 5 | Ball simulator, matches API and balls API | 7 | Thu |
| 6 | WebSocket sends every ball live | 7 | Thu |
| 7 | Reconnect gives missed balls in order | 7 | Thu |
| 8 | Mobile scoreboard and ball feed | 6 | Fri |
| 9 | Test 50 clients on the live link | 5 | Fri |
| 10 | Predictions with lock and no doubles | 7 | Fri |
| 11 | Prediction scoring and live leaderboard | 6 | Fri |
| 12 | Realtime chat with rate limit | 5 | Sat |
| 13 | AI moderation blocks abuse (422) | 4 | Sat |
| 14 | AI commentary with template backup | 5 | Sat |
| 15 | Ask the match, using stored data only | 8 | Sat |
| 16 | Loading, empty, error states and keyboard use | 3 | Sun |
| 17 | Contract tests for all endpoints | 3 | Sun |
| 18 | README.md and ARCHITECTURE.md | 3 | Sun |
| 19 | Check incognito and secrets, submit by 9 PM | 2 | Sun |

These marks are my own progress tracker, not the official scoring.

**Only after all of these:** voice "Ask the match", then an offline PWA scorecard, then wicket push notifications. Good to have: G1 (two hub instances with Redis pub/sub, still one simulator) and G2 (AI innings summary with exactly 3 highlights).

## Environment variables

`DATABASE_URL`, `DATABASE_URL_DIRECT`, `JWT_SECRET`, `GROQ_API_KEY`, `GROQ_MODEL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `PORT`

Add `.env` to `.gitignore` before the first commit. `.env.example` has names and dummy values only.

## Hosting notes

- Render's free service sleeps after 15 minutes without incoming traffic, which stops the simulator. An uptime pinger calls `/api/health` every 10 minutes.
- Neon's free compute lasts roughly 16 days with the simulator always writing. Watch the usage if judging runs late.

## Submission checklist

- [ ] Public repo with real commits across the 5 days
- [ ] No secrets in the repo or its history
- [ ] Live link works in an incognito window
- [ ] README.md: setup, .env.example, test logins (demo-only accounts), feature status, AI usage log, our decisions
- [ ] ARCHITECTURE.md: diagram, data model, trade-offs
- [ ] Required endpoints kept exactly

## Walkthrough questions I must be able to answer

1. How does a reconnecting fan get missed balls?
2. How do you stop the AI from inventing stats?
3. What breaks first at 100,000 fans? (The single WebSocket hub; then a rush of reconnects hitting the database.)
