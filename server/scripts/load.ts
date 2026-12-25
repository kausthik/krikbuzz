import WebSocket from "ws";

// Usage: npm run load -- wss://your-app.onrender.com [clients=50] [seconds=30]
const [url = "ws://localhost:3020", clients = "50", seconds = "30"] = process.argv.slice(2);
const count = Number(clients);

const arrivals = new Map<number, number[]>();
const sinceSaved: number[] = [];
let connected = 0, problems = 0;

const sockets = Array.from({ length: count }, () => {
  const ws = new WebSocket(`${url.replace(/^http/, "ws").replace(/\/$/, "")}/ws?matchId=demo`);
  let last = 0;
  ws.on("open", () => connected++);
  ws.on("error", (err) => (problems++, console.error("Client error:", err.message)));
  ws.on("message", (data) => {
    const now = Date.now();
    const message = JSON.parse(String(data));
    if (message.type !== "ball") return;
    if (last && message.seq !== last + 1) (problems++, console.error(`Gap or repeat: ${last} then ${message.seq}`));
    last = message.seq;
    arrivals.set(message.seq, [...(arrivals.get(message.seq) ?? []), now]);
    sinceSaved.push(now - Date.parse(message.createdAt));
  });
  return ws;
});

setTimeout(() => {
  const all = [...arrivals.values()];
  // The first ball can arrive before every client is connected, and the last one while stopping
  const complete = all.slice(1, -1);
  const missed = complete.filter((times) => times.length !== count).length;
  const spread = Math.max(...complete.map((times) => Math.max(...times) - Math.min(...times)));
  const slowest = sinceSaved.reduce((a, b) => Math.max(a, b), -Infinity);

  console.log(`Connected:            ${connected}/${count}`);
  console.log(`Balls checked:        ${complete.length}`);
  console.log(`Balls not sent to all: ${missed}`);
  console.log(`Slowest delivery:     ${slowest} ms after the ball was saved (compares two clocks, so a skew shows up here)`);
  console.log(`Widest spread:        ${spread} ms between the first and last fan (one clock)`);
  const ok = connected === count && complete.length > 0 && !missed && !problems && slowest < 1000;
  console.log(ok ? "PASS" : "FAIL");
  sockets.forEach((ws) => ws.terminate());
  process.exit(ok ? 0 : 1);
}, Number(seconds) * 1000);
