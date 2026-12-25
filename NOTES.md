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

## 25 Dec: how the main parts work

**How does a reconnecting fan get missed balls?**
The browser remembers the last `seq` it saw and reconnects with `since=<that seq>`. The server adds the fan to the live list first but holds new balls, sends the missed ones from the database, then the held ones, then goes live. Joining before reading is the key: the other way round, a ball bowled in between would be lost. Code: `catchUp` and `join` in `server/src/ws/hub.ts`.

**How can two people not break a prediction?**
Two rules, both in the database. The primary key (user, match, cycle, innings, over) allows one prediction per over. A lock on the match row means bowling and predicting cannot overlap, so nobody gets in after the first ball. Code: `routes/predictions.ts` and `simulator/bowl.ts`.

**Why are predictions scored in the same transaction as the ball?**
If the server crashed between "save the ball" and "give the points", the points would be lost. Together, both happen or neither does.

**How do you stop the AI from inventing stats?**
Code does the maths. The AI gets the finished numbers and only writes the sentence. Then we check every number in the sentence against our numbers, and throw the sentence away if one is not there. Weak spot to admit: it could still give a real number to the wrong player.

**Why does the commentary not call the AI for every ball?**
24 balls a minute is too much for the free quota. The match is scripted and repeats, so each ball needs its line only once. We save it and reuse it.

**What happens when a new version is deployed?**
For a few seconds two servers run. Only the one holding the Postgres lock bowls. The other copies new balls from the database to its fans. When the old one stops, the lock is free and the new one carries on from the last saved ball.

**What breaks first at 100,000 fans?**
The single WebSocket hub, then the rush of reconnects hitting the database.

## 25 Dec: the bonus features

**How does the app open with no internet?**
A service worker (`client/public/sw.js`) keeps a copy of the app's files. The page saves the last score in the browser. With no server, it shows that score and the time it was saved, then goes live again by itself.

**How do wicket alerts work?**
The browser gives us a private address at its own push service. We store it for an hour. When a wicket is saved, the server sends a short message to that address, and the service worker shows it, even with the tab closed.

**What does Redis add?**
A second server. Each server tells its own fans first, then passes the message on through Redis. If Redis dies, balls still arrive through the database, but chat does not cross between servers.

**How is the innings summary always 3 highlights?**
The AI's reply is rejected unless it has exactly 3, all different, and every number is one of ours. Otherwise we use a template with the top scorer, the best bowler and the biggest over. The database also refuses anything but 3.
