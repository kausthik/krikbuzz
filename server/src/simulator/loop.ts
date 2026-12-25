import pg from "pg";
import { getBallsSince, getLastSeq } from "../db/queries.js";
import { required } from "../env.js";
import { publishBall } from "../ws/hub.js";
import { bowl } from "./bowl.js";

const BALL_EVERY_MS = 2500;
const FOLLOW_EVERY_MS = 500;
const LOCK_KEY = 7002;

/**
 * Deploys can briefly run two servers. Only the one holding the advisory lock bowls; the other
 * passes on the balls it finds in the database until the lock is free.
 */
export function startSimulator(matchId: string) {
  let lock: pg.Client | null = null;
  let stopped = false;
  let timer: NodeJS.Timeout;
  let seen: number | null = null;

  async function holdsLock(): Promise<boolean> {
    if (lock) return true;
    // A session lock needs a direct connection: a pooler could hand it to someone else
    const client = new pg.Client({ connectionString: required("DATABASE_URL_DIRECT"), keepAlive: true });
    client.on("error", (err) => {
      console.error("Simulator lock connection lost:", err.message);
      if (lock === client) lock = null;
    });
    try {
      await client.connect();
      const { rows } = await client.query("select pg_try_advisory_lock($1) as ok", [LOCK_KEY]);
      if (rows[0].ok && !stopped) {
        lock = client;
        console.log("This server is now bowling");
        return true;
      }
    } catch (err) {
      await client.end().catch(() => {});
      throw err;
    }
    await client.end();
    return false;
  }

  async function follow() {
    seen ??= await getLastSeq(matchId);
    for await (const page of getBallsSince(matchId, seen)) {
      for (const ball of page) publishBall(matchId, ball);
      seen = page.at(-1)!.seq;
    }
  }

  async function tick() {
    const started = Date.now();
    let every = BALL_EVERY_MS;
    try {
      if (await holdsLock()) {
        await bowl(matchId);
      } else {
        every = FOLLOW_EVERY_MS;
        await follow();
      }
    } catch (err) {
      console.error("Simulator tick failed:", err);
    }
    if (!stopped) timer = setTimeout(tick, Math.max(0, every - (Date.now() - started)));
  }
  timer = setTimeout(tick, 0);

  return async function stop() {
    stopped = true;
    clearTimeout(timer);
    await lock?.end(); // closing the connection releases the lock
  };
}
