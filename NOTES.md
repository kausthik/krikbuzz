# Our working notes

Plain-English notes from our discussions, for revising before the walkthrough.

## 23 Dec: frontend and backend

**Do we split frontend and backend?**
Yes, in the code: `client/` and `server/` are separate folders with their own packages. No, in the deploy: it's one Render service with one URL.

**Why not deploy them separately?**
Two deploys would mean two URLs, CORS setup, the WebSocket address set up in the client, and two free services that can fall asleep. One deploy avoids all of that.

**How can Express serve the frontend too?**
`vite build` turns the React code into plain files (`index.html`, one JS file, one CSS file) in `client/dist`. The browser runs React, so the server only has to hand those files over. Express does it with `express.static`, plus a catch-all route that sends back `index.html`, so a refresh on `/match/demo` still loads the app.

When a fan opens the link:
1. Express sends `index.html` and the JS.
2. React starts in the browser.
3. React calls `/api/...` and opens `/ws` on the same server.

**What about development?**
We run two processes. Vite gives hot reload and forwards `/api` and `/ws` to Express. Vite is only used while developing; in production only Express runs.

**Where do secrets go?**
Only the server reads `.env`. Anything in the client bundle is public, so it gets no secrets.
