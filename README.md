# Krikbuzz Live

A real-time, mobile-first cricket match centre with AI.

> Work in progress. Setup steps, the live link and test logins will be added as the build goes on.

## Feature status

| Step | Feature | Status |
|---|---|---|
| 1 | Repo, health API, first deploy | Health API done, deploy pending |

## Our decisions

Things the brief leaves open, and what we chose.

- **Separate client and server folders.** `client/` (React + Vite + Tailwind) and `server/` (Express + `ws`) each have their own packages. Shared types live in `shared/`.
- **One deploy, one URL.** Vite turns the React app into static files. Express serves them along with the API and the WebSocket, so we have no CORS and only one Render service.
- **Two processes in development.** Vite runs with hot reload and forwards `/api` and `/ws` to Express.
- **Secrets only on the server.** Only the server reads `.env`. The client gets no secrets, because anything in the frontend bundle is public.
- **`.env.example` lives in `server/`**, next to the only code that reads it. Copy it to `server/.env`.

## AI usage log

| Date | What I asked the AI | What I did with it |
|---|---|---|
| 2026-12-23 | Whether to split frontend and backend, and how Express can serve the React app | Agreed on separate folders and one deploy; wrote the decisions above |
| 2026-12-23 | Server setup commands, tsconfig build settings, `.env.example` | Wrote the health route myself; AI added build/dev/start scripts and checked it with curl |
