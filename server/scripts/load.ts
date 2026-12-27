import WebSocket from "ws";

// Usage: npm run load -- wss://your-app.onrender.com [clients=50] [seconds=30]
const [url = "ws://localhost:3020", clients = "50", seconds = "30"] = process.argv.slice(2);
const count = Number(clients);

// Unlike Date.now(), this does not jump when the computer corrects its clock
const now = () => performance.timeOrigin + performance.now();

/**
 * How far the server's clock is ahead of ours, in ms. The Date header only has whole seconds,
 * so watch for it to change: that second began somewhere between the last two requests.
 */
async function clockOffset(): Promise<number> {
  const health = `${url.replace(/^ws/, "http").replace(/\/$/, "")}/api/health`;
  const offsets: number[] = [];
  let previous = 0, previousAt = 0;
  while (offsets.length < 4) {
    const sent = now();
    const res = await fetch(health);
    const at = (sent + now()) / 2;
    const server = Date.parse(res.headers.get("date") ?? "");
    if (!res.ok || Number.isNaN(server)) throw new Error(`No usable reply from ${health} (${res.status})`);
    if (previous && server > previous) offsets.push(server - (previousAt + at) / 2);
    [previous, previousAt] = [server, at];
  }
  return Math.round(offsets.sort((a, b) => a - b)[1]!);
}
const offset = await clockOffset();

const arrivals = new Map<number, number[]>();
const sinceSaved: number[] = [];
let connected = 0, problems = 0;

const sockets = Array.from({ length: count }, () => {
  const ws = new WebSocket(`${url.replace(/^http/, "ws").replace(/\/$/, "")}/ws?matchId=demo`);
  let last = 0;
  ws.on("open", () => connected++);
  ws.on("error", (err) => (problems++, console.error("Client error:", err.message)));
  ws.on("message", (data) => {
    const arrived = now();
    const message = JSON.parse(String(data));
    if (message.type !== "ball") return;
    if (last && message.seq !== last + 1) (problems++, console.error(`Gap or repeat: ${last} then ${message.seq}`));
    last = message.seq;
    arrivals.set(message.seq, [...(arrivals.get(message.seq) ?? []), arrived]);
    sinceSaved.push(arrived + offset - Date.parse(message.createdAt));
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

  console.log(`Clock difference:     ${offset} ms (corrected below)`);
  console.log(`Connected:            ${connected}/${count}`);
  console.log(`Balls checked:        ${complete.length}`);
  console.log(`Balls not sent to all: ${missed}`);
  console.log(`Slowest delivery:     ${Math.round(slowest)} ms after the ball was saved (give or take a request's travel time)`);
  console.log(`Widest spread:        ${Math.round(spread)} ms between the first and last fan (one clock)`);
  const ok = connected === count && complete.length > 0 && !missed && !problems && slowest < 1000;
  console.log(ok ? "PASS" : "FAIL");
  sockets.forEach((ws) => ws.terminate());
  process.exit(ok ? 0 : 1);
}, Number(seconds) * 1000);
