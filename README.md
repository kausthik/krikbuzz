# Krikbuzz Live

A real-time, mobile-first cricket match centre with AI: a live scoreboard, ball-by-ball feed, over predictions with a leaderboard, moderated fan chat, and questions answered from the match data.

**Live link:** _to be added after the first deploy_

**Test logins:** _to be added after the first deploy (demo-only accounts)_

How it works inside: [ARCHITECTURE.md](ARCHITECTURE.md).

## Run it locally

You need Node 22 or newer and a Postgres database (Neon, or a local one).

```bash
cd server
npm install
cp .env.example .env      # then fill in the values
npm run seed              # creates the tables and the admin account
npm run dev               # API, WebSocket and simulator on http://localhost:3020

cd ../client              # in a second terminal
npm install
npm run dev               # the app, on the address Vite prints
```

| Variable | What it is |
|---|---|
| `DATABASE_URL` | Postgres URL for queries (Neon: the pooled one) |
| `DATABASE_URL_DIRECT` | Postgres URL without the pooler, for the simulator's lock |
| `JWT_SECRET` | Long random string |
| `GROQ_API_KEY`, `GROQ_MODEL` | Optional. Without them the app uses its built-in fallbacks |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Used only by `npm run seed` |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Optional, for wicket alerts. Make a pair with `npx web-push generate-vapid-keys`. Without them the button is hidden |
| `REDIS_URL` | Optional, only for running more than one server |
| `PORT` | Defaults to 3020. Render sets it by itself |

## Tests

```bash
createdb krikbuzz_test    # once; or set TEST_DATABASE_URL (the name must contain "test")
cd server
npm run typecheck
npm test
npm run load -- wss://your-app.onrender.com    # 50 WebSocket fans for 30 seconds
```

The tests run against a real Postgres, because the locks and unique rules are what they check. They empty that database first. They never call Groq.

## Deploy on Render

One web service, root directory left empty:

- **Build:** `cd client && npm ci --include=dev && npm run build && cd ../server && npm ci --include=dev && npm run build`
- **Start:** `cd server && npm start`
- **Health check path:** `/api/health`
- **Environment:** the variables above, except `PORT`

Run `npm run seed` once from your own computer with the production `DATABASE_URL` in `server/.env`. An uptime pinger should call `/api/health` every 10 minutes, because the free service sleeps after 15 idle minutes and that stops the match.

## Feature status

| Feature | Status |
|---|---|
| Signup, login, fan and admin roles | Done |
| Ball simulator, matches, balls and scorecard | Done |
| WebSocket feed with replay after a reconnect | Done |
| Predictions, over lock, scoring, live leaderboard | Done |
| Chat with rate limit and moderation | Done. LLM check not yet tried with a real Groq key |
| AI commentary and "Ask the match" | Done. Fallbacks tested; LLM path tested only with a fake Groq |
| Mobile UI with loading, empty and error states | Done |
| 50-client load test | Passed locally: slowest ball 11 ms. Live link pending |
| Deploy | Pending |
| Bonus: voice "Ask the match" | Done. Tested with a simulated microphone; needs Chrome, Edge or Safari |
| Bonus: installable app with an offline scorecard | Done |
| Bonus: wicket push notifications | Done. Tested with a real push in desktop Chrome |
| G1: two servers sharing Redis | Done. Tested locally with two servers, including a Redis outage |
| G2: innings summary with exactly 3 highlights | Done. AI path tested only with a fake Groq |

## Our decisions

Things the brief leaves open, and what we chose.

**API**
- Login is needed for predictions, chat, ask and simulate. Everything else is public, including the WebSocket.
- Status codes: 201 created, 400 invalid input, 401 no or bad token, 403 wrong role, 404 unknown match, 409 locked or duplicate, 422 blocked by moderation, 429 rate limit.
- `GET /api/matches` and `/leaderboard` return plain arrays.
- Extra endpoints: `GET /api/matches/:id` (scorecard and `lastSeq`), `GET /api/matches/:id/chat` (last 50 messages), `GET /api/matches/:id/predictions` (your own, this match), `GET /api/matches/:id/summary` (latest finished innings), `GET` and `POST /api/matches/:id/push` (wicket alerts).
- `simulate` takes an optional `{ "count": 1-36 }` and bowls that many balls immediately.
- A WebSocket without `since` gets live balls only. `since=0` gets the full history.
- Only balls have `"type": "ball"`. Other messages are `commentary`, `chat`, `leaderboard` and `summary`.
- An "ask" refusal is HTTP 200 with an `answer`.

**Cricket**
- Over numbers start at 1 in the API. Scores use cricket notation, such as `7.3`.
- An over's runs include wides and no-balls.
- The scripted match has no byes or leg byes. A run out always removes the striker.

**Limits**
- Chat: 5 messages in any 10 seconds. Ask: 10 a minute. Login: 20 tries a minute per email.
- The word list runs before the LLM, so clear abuse is blocked instantly and without using quota. The LLM then judges the rest. If it fails, the word list's answer stands, so subtle abuse could pass while Groq is down.

**Bonus features**
- Voice uses the browser's own speech recognition, so it costs nothing. The button is hidden where the browser has none.
- Offline mode shows the last score this device saw, with its time. On iPhone, push works only after adding the app to the home screen.
- Wicket alerts need a login and stop after an hour, because the demo match never ends. A new alert replaces the last one.
- The server sends alerts only to the known push services of Chrome, Firefox, Safari and Edge, so nobody can point it at another address.

**Groq's free quota**
- The match bowls 24 balls a minute, too many for one LLM call each. Every scripted ball gets its AI line once, is saved in `commentary_cache`, and is reused on every repeat.
- Commentary makes at most one call every 6 seconds, so chat and ask have room. Until a ball has its AI line, it shows a template line. The cache fills over the first few repeats.
- After a 429 from Groq, all calls stop for as long as Groq asks.

**Project**
- **Separate client and server folders.** `client/` (React + Vite + Tailwind) and `server/` (Express + `ws`) each have their own packages. Shared types live in `shared/`.
- **One scoring function.** The browser imports the server's `scorecard.ts`, so both count the same way.
- **One deploy, one URL.** Express serves the built React app along with the API and the WebSocket, so there is no CORS.
- **Two processes in development.** Vite runs with hot reload and forwards `/api` and `/ws` to Express.
- **Secrets only on the server.** Anything in the frontend bundle is public. `.env.example` lives in `server/`, next to the only code that reads it.

## AI usage log

| Date | What I asked the AI | What I did with it |
|---|---|---|
| 2026-12-23 | Whether to split frontend and backend, and how Express can serve the React app | Agreed on separate folders and one deploy; wrote the decisions above |
| 2026-12-23 | Server setup commands, tsconfig build settings, `.env.example` | Wrote the health route myself; AI added build/dev/start scripts and checked it with curl |
| 2026-12-25 | Build the rest of the app end to end from my written spec (`CLAUDE.md`) | AI wrote the server, client, tests and docs. It ran the tests, a 50-client load test and a browser check locally |
| 2026-12-25 | Build the bonus features: voice, offline app, wicket alerts, Redis for two servers, innings summary | AI wrote and tested them, including two servers with Redis stopped and a real push alert |
