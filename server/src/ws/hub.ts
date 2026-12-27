import type { Server } from "node:http";
import type { Duplex } from "node:stream";
import { type WebSocket, WebSocketServer } from "ws";
import type { Ball, ServerMessage } from "../../../shared/types.js";
import { type BallJson, getBallsSince, getLastSeq, getMatch } from "../db/queries.js";
import { sinceSchema } from "../http.js";
import { publish, subscribe } from "../redis.js";

interface Client {
  ws: WebSocket;
  socket: Duplex;
  matchId: string;
  lastSeq: number;
  /** False while missed balls are being sent; new balls wait in `held`. */
  live: boolean;
  held: { seq: number; data: string }[];
  alive: boolean;
}

const PING_EVERY_MS = 30_000;
const MAX_UNSENT_BYTES = 1_000_000;

const clients = new Set<Client>();

function send(client: Client, data: string) {
  // Too slow to keep up: drop it, and it reconnects with `since` to get what it missed
  if (client.ws.bufferedAmount > MAX_UNSENT_BYTES) return client.ws.terminate();
  client.ws.send(data);
}

// Our own fans get each message directly, so they never depend on Redis being up

export function publishBall(matchId: string, ball: Ball) {
  const data = JSON.stringify(ball); // once, not once per client
  deliverBall(matchId, ball.seq, data);
  publish({ matchId, seq: ball.seq, data });
}

/** For a ball another server saved: tell our own fans only. */
export const relayBall = (matchId: string, ball: BallJson) => deliverBall(matchId, ball.seq, ball.json);

export function broadcast(matchId: string, message: Exclude<ServerMessage, Ball>) {
  const data = JSON.stringify(message);
  deliver(matchId, data);
  publish({ matchId, seq: null, data });
}

function deliver(matchId: string, data: string) {
  for (const client of clients) if (client.matchId === matchId) send(client, data);
}

function deliverBall(matchId: string, seq: number, data: string) {
  for (const client of clients) {
    if (client.matchId !== matchId) continue;
    if (!client.live) {
      client.held.push({ seq, data });
    } else if (seq === client.lastSeq + 1) {
      client.lastSeq = seq;
      send(client, data);
    } else if (seq > client.lastSeq) {
      void catchUp(client); // another server bowled in between: fill the gap from the database
    }
  }
}

const frames = new WeakMap<BallJson[], Buffer>();

/**
 * A page of balls as ready-made WebSocket text messages. A server's messages are the same bytes for
 * every client, so 50 fans asking for the same history share one buffer instead of building 50.
 * This is safe next to ws.send() because compression is off, so ws always writes whole messages.
 */
function framesFor(page: BallJson[]): Buffer {
  let buffer = frames.get(page);
  if (!buffer) {
    buffer = Buffer.concat(page.flatMap(({ json }) => {
      const body = Buffer.from(json);
      // 0x81 = a complete text message; then its length, in 1 byte or (after 126) in 2
      const header = body.length < 126
        ? Buffer.from([0x81, body.length])
        : Buffer.from([0x81, 126, body.length >> 8, body.length & 255]);
      return [header, body];
    }));
    frames.set(page, buffer);
  }
  return buffer;
}

/** Sends every stored ball after client.lastSeq, then the held ones, then goes live. */
async function catchUp(client: Client) {
  client.live = false;
  try {
    for await (const page of getBallsSince(client.matchId, client.lastSeq)) {
      // Wait for each page to leave, so a long history cannot pile up in memory
      await new Promise<void>((resolve, reject) => {
        if (client.ws.readyState !== client.ws.OPEN) return reject(new Error("Fan left"));
        client.socket.write(framesFor(page), (err) => (err ? reject(err) : resolve()));
      });
      client.lastSeq = page.at(-1)!.seq;
    }
    // No await from here on, so no ball can arrive between the last held one and going live
    for (const { seq, data } of client.held) {
      if (seq <= client.lastSeq) continue;
      client.lastSeq = seq;
      send(client, data);
    }
    client.held = [];
    client.live = true;
  } catch (err) {
    if (client.ws.readyState === client.ws.OPEN) console.error("Catch-up failed:", err);
    client.ws.terminate(); // it will reconnect and ask again
  }
}

async function join(ws: WebSocket, socket: Duplex, matchId: string, since: number | undefined) {
  const client: Client = { ws, socket, matchId, lastSeq: 0, live: false, held: [], alive: true };
  ws.on("pong", () => (client.alive = true));
  ws.on("error", () => ws.terminate());
  ws.on("close", () => clients.delete(client));

  clients.add(client); // join before reading, so a ball saved during the read is held, not lost
  try {
    const last = await getLastSeq(matchId);
    client.lastSeq = Math.min(since ?? last, last);
  } catch (err) {
    console.error("Join failed:", err);
    return ws.terminate();
  }
  await catchUp(client);
}

export function attachHub(server: Server) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024, perMessageDeflate: false });
  subscribe(({ matchId, seq, data }) => (seq === null ? deliver(matchId, data) : deliverBall(matchId, seq, data)));

  server.on("upgrade", async (req, socket, head) => {
    const onError = () => socket.destroy();
    socket.on("error", onError);
    const refuse = (status: string) => socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (url.pathname !== "/ws") return refuse("404 Not Found");
      const since = sinceSchema.safeParse(url.searchParams.get("since") ?? undefined);
      if (!since.success) return refuse("400 Bad Request");
      const match = await getMatch(url.searchParams.get("matchId") ?? "");
      if (!match) return refuse("404 Not Found");
      socket.off("error", onError);
      wss.handleUpgrade(req, socket, head, (ws) => void join(ws, socket, match.id, since.data));
    } catch (err) {
      console.error("WebSocket upgrade failed:", err);
      refuse("500 Internal Server Error");
    }
  });

  const pinger = setInterval(() => {
    for (const client of clients) {
      if (!client.alive) {
        client.ws.terminate();
        continue;
      }
      client.alive = false;
      client.ws.ping();
    }
  }, PING_EVERY_MS);

  return function close() {
    clearInterval(pinger);
    for (const { ws } of clients) ws.close(1012, "Server restarting");
  };
}
