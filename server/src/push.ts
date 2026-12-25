import { sendNotification, setVapidDetails, WebPushError } from "web-push";
import { z } from "zod";
import type { Ball, Match } from "../../shared/types.js";
import { pool } from "./db/pool.js";
import { getCycleBalls } from "./db/queries.js";
import { computeScorecard } from "./scoring/scorecard.js";
import "./env.js";

const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, RENDER_EXTERNAL_URL } = process.env;
export const pushKey = VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY ? VAPID_PUBLIC_KEY : null;
if (VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) {
  setVapidDetails(RENDER_EXTERNAL_URL ?? "https://example.com", VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
}

// The server sends requests to this address, so accept only the browsers' own push services
const PUSH_HOST = /^(fcm\.googleapis\.com|([\w-]+\.)+(push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com))$/;

export const subscriptionSchema = z.object({
  endpoint: z.url({ protocol: /^https$/ }).max(1000).refine((url) => {
    const { hostname, port } = new URL(url);
    return port === "" && PUSH_HOST.test(hostname);
  }, "Unknown push service"),
  keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }),
});

/** Alerts stop by themselves after an hour: the demo match never ends, and nobody wants it all night. */
export async function saveSubscription(matchId: string, userId: number, sub: z.infer<typeof subscriptionSchema>) {
  const { rows } = await pool.query<{ expiresAt: string }>(
    `insert into push_subscriptions (endpoint, match_id, user_id, p256dh, auth, expires_at)
     values ($1, $2, $3, $4, $5, now() + interval '1 hour')
     on conflict (endpoint) do update set match_id = excluded.match_id, user_id = excluded.user_id,
       p256dh = excluded.p256dh, auth = excluded.auth, expires_at = excluded.expires_at
     returning expires_at as "expiresAt"`,
    [sub.endpoint, matchId, userId, sub.keys.p256dh, sub.keys.auth],
  );
  return rows[0]!;
}

export async function pushWicket(match: Match, cycle: number, ball: Ball) {
  if (!pushKey) return;
  await pool.query("delete from push_subscriptions where expires_at < now()");
  const { rows } = await pool.query<{ endpoint: string; p256dh: string; auth: string }>(
    "select endpoint, p256dh, auth from push_subscriptions where match_id = $1",
    [match.id],
  );
  if (rows.length === 0) return;

  const balls = (await getCycleBalls(match.id, cycle)).filter((b) => b.seq <= ball.seq);
  const now = computeScorecard(balls).innings.at(-1)!;
  const payload = JSON.stringify({
    title: `Wicket! ${ball.batter} is out`,
    body: `${ball.wicket}, bowler ${ball.bowler}. ${match.teams[ball.innings - 1]} ${now.runs}/${now.wickets} after ${now.overs} overs.`,
  });
  // shortcut: sends to everyone at once from this process, use a job queue beyond a few thousand fans
  await Promise.all(rows.map(async ({ endpoint, p256dh, auth }) => {
    try {
      await sendNotification({ endpoint, keys: { p256dh, auth } }, payload, { TTL: 60, timeout: 10_000 });
    } catch (err) {
      const status = err instanceof WebPushError ? err.statusCode : 0;
      if (status === 404 || status === 410) {
        await pool.query("delete from push_subscriptions where endpoint = $1", [endpoint]); // the fan turned it off
      } else {
        console.warn("Push failed:", status || (err as Error).message);
      }
    }
  }));
}
