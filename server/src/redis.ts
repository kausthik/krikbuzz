import { randomUUID } from "node:crypto";
import { createClient } from "redis";
import "./env.js";

// Optional. With REDIS_URL set, several servers can run behind one address and share live
// messages and rate limits. Without it, or while Redis is down, each server works alone.
const CHANNEL = "krikbuzz:live";
const ME = randomUUID();

const url = process.env.REDIS_URL;
const client = url
  ? createClient({ url, disableOfflineQueue: true, socket: { reconnectStrategy: (tries) => Math.min(tries * 200, 5000) } })
  : null;
const subscriber = client?.duplicate();
client?.on("error", (err: Error) => console.error("Redis:", err.message));
subscriber?.on("error", () => {}); // the same outage, already logged above

interface Envelope {
  from: string;
  matchId: string;
  /** Set for balls only */
  seq: number | null;
  data: string;
}

/** Calls `deliver` for every message sent by another server. Does not wait for Redis to be up. */
export function subscribe(deliver: (message: Envelope) => void) {
  if (!client || !subscriber) return;
  client.connect().catch(() => {});
  subscriber
    .connect()
    .then(() => subscriber.subscribe(CHANNEL, (raw) => {
      const message = JSON.parse(raw) as Envelope;
      if (message.from !== ME) deliver(message);
    }))
    .catch((err: Error) => console.error("Redis subscribe failed:", err.message));
}

export function publish(message: Omit<Envelope, "from">) {
  if (!client?.isReady) return;
  client.publish(CHANNEL, JSON.stringify({ from: ME, ...message })).catch(() => {});
}

// One script, so two servers cannot both count the same free slot
const WINDOW = `
redis.call('zremrangebyscore', KEYS[1], '-inf', ARGV[1] - ARGV[2])
if redis.call('zcard', KEYS[1]) >= tonumber(ARGV[3]) then return 0 end
redis.call('zadd', KEYS[1], ARGV[1], ARGV[4])
redis.call('pexpire', KEYS[1], ARGV[2])
return 1`;

/** True or false from the shared limit, or null when there is no Redis to ask. */
export async function takeSlot(key: string, max: number, windowMs: number): Promise<boolean | null> {
  if (!client?.isReady) return null;
  try {
    const args = [Date.now(), windowMs, max, randomUUID()].map(String);
    return (await client.eval(WINDOW, { keys: [`limit:${key}`], arguments: args })) === 1;
  } catch {
    return null;
  }
}

export function closeRedis() {
  for (const connection of [client, subscriber]) if (connection?.isOpen) connection.destroy();
}
