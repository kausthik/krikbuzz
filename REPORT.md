# Krikbuzz Live: project report

27 December 2026

- **Live app:** https://krikbuzz-2-p60x.onrender.com
- **Code:** https://github.com/kausthik/krikbuzz
- **Demo login:** `fan@krikbuzz.demo` / `krikbuzz-fan`

## In 3 lines

Krikbuzz Live: a mobile-first match centre where a simulator bowls every 2.5s and a WebSocket hub sends each ball to every fan; reconnecting fans get every missed ball, in order.

Fans predict each over (locked at the first ball, live leaderboard), chat with AI moderation in English, Hindi and Hinglish, and ask questions answered only from stored data, with every number checked.

React, Node/Express, Postgres and Groq; plus offline PWA, wicket alerts, voice questions, AI innings summaries and Redis for two servers.

## What was built, against the brief

| Item | What it does |
|---|---|
| M1 Auth and roles | Signup and login with hashed passwords. Fan and admin roles are checked on the server |
| M2 Live feed | Every ball is stored with a sequence number. Runs, wickets, overs and run rate are calculated from the stored balls |
| M3 Realtime | Every ball goes to every fan. A reconnecting fan gets the missed balls first, in order, then live ones |
| M4 Predictions | One per fan per over, locked at the first ball, scored 10, 3 or 0, with a live leaderboard |
| M5 Fan chat | Realtime, 5 messages per 10 seconds, abuse blocked with HTTP 422 |
| M6 AI | A commentary line for every ball, and "Ask the match", which refuses what the data cannot answer |
| M7 Product quality | Mobile-first, with loading, empty and error states, keyboard use and screen-reader basics |
| G1 | Two servers share live messages through Redis (optional, not used on the live site) |
| G2 | AI innings summary with exactly 3 highlights |
| Bonus | Wicket push alerts, offline scorecard (PWA), voice questions |

## Test results

| Test | Result |
|---|---|
| Unit, contract and realtime tests | 74 of 74 passed |
| 50 fans on the live link, final run | Passed: all 50 got every ball, slowest 206 ms after it was saved |
| Earlier live runs, on unstable home internet | Some failed, with delays up to several seconds. Google and Cloudflare were just as slow at the same moments |
| Following the live match through a deploy | Disconnected once, reconnected, 41 balls with no gap or repeat |
| 50 full replays of a day of balls (local) | CPU went from 16.7 to 0.7 seconds after sharing history pages |
| Two servers, with Redis stopped and one server shut down (local) | Every ball still arrived, in order |
| Wicket alert | A real push arrived in desktop Chrome |

## Problems found and fixed

- **Free AI quota:** each Groq model allows 100 calls a day, and commentary used them all. Lines are now written 20 balls per call, saved and reused, and other models take over when one runs out.
- **Full history:** many fans asking for it together repeated the same work. They now share it.
- **Load test:** it compared two computers' clocks. It now corrects for the difference.

## Known limits

- "Ask the match" rejects invented numbers, but could still give a real number to the wrong player.
- When Groq is unavailable, moderation uses a word list, so subtle abuse can pass.
- Voice was tested with a simulated microphone. Push was not tested by us on a phone.
- Free hosting has limits: the match pauses if the server sleeps, so an uptime monitor calls it every 5 minutes.

## Walkthrough answers

1. **How does a reconnecting fan get missed balls?** The browser sends its last sequence number. The server adds the fan to the live list but holds new balls, sends the missed ones from the database, then the held ones, then goes live. Joining before reading means no ball is lost in between.
2. **How do you stop the AI from inventing stats?** Code calculates every number. The AI only writes the sentence, and any answer with a number that is not in our stats is thrown away.
3. **What breaks first at 100,000 fans?** The single WebSocket server, then the rush of reconnects reaching the database. The fix is more servers connected by Redis, which has been tested with two.

More detail: [README.md](README.md) for setup, decisions and the AI usage log, and [ARCHITECTURE.md](ARCHITECTURE.md) for diagrams, data model and trade-offs.
