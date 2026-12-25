import type { Ball, Match } from "../../../shared/types.js";
import { publishCommentary } from "../ai/commentary.js";
import { publishSummary } from "../ai/summary.js";
import { transaction } from "../db/pool.js";
import { BALL_COLUMNS, getLeaderboard } from "../db/queries.js";
import { pushWicket } from "../push.js";
import { BUCKETS, bucketFor, overRuns, pointsFor } from "../scoring/predictions.js";
import { broadcast, publishBall } from "../ws/hub.js";
import { endsInnings, endsOver, SCRIPT } from "./script.js";

let queue: Promise<unknown> = Promise.resolve();

/** Bowls the next scripted ball. Calls run one at a time, so balls go out in seq order. */
export function bowl(matchId: string): Promise<Ball> {
  const result = queue.then(() => bowlNext(matchId));
  queue = result.catch(() => {});
  return result;
}

async function bowlNext(matchId: string): Promise<Ball> {
  const { match, ball, index, cycle } = await transaction(async (db) => {
    // Predictions take a share lock on this row, so none can slip in while a ball is being saved.
    // It also keeps seq free of gaps and duplicates if two servers ever bowl at once.
    const { rows: [match] } = await db.query<Match>(
      "select id, name, teams, status from matches where id = $1 for update",
      [matchId],
    );
    const { rows: [last] } = await db.query<{ seq: number; cycle: number; script_index: number }>(
      "select seq, cycle, script_index from balls where match_id = $1 order by seq desc limit 1",
      [matchId],
    );
    const index = last ? (last.script_index + 1) % SCRIPT.length : 0;
    const cycle = last ? last.cycle + (index === 0 ? 1 : 0) : 1;
    const next = SCRIPT[index]!;

    const { rows: [ball] } = await db.query<Ball>(
      `insert into balls as b (match_id, seq, cycle, innings, over, ball, batter, bowler,
                               runs_off_bat, extras, extra_type, wicket, script_index)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       returning ${BALL_COLUMNS}`,
      [matchId, (last?.seq ?? 0) + 1, cycle, next.innings, next.over, next.ball, next.batter, next.bowler,
        next.runsOffBat, next.extras, next.extraType, next.wicket, index],
    );

    if (endsOver(index)) {
      // Same transaction as the ball: either both are saved or neither, so an over is scored exactly once
      const over = [matchId, cycle, next.innings, next.over];
      const { rows } = await db.query<Pick<Ball, "runsOffBat" | "extras">>(
        `select runs_off_bat as "runsOffBat", extras from balls
         where match_id = $1 and cycle = $2 and innings = $3 and over = $4`,
        over,
      );
      const actual = bucketFor(overRuns(rows));
      await db.query(
        `update predictions p set points = v.points
         from unnest($5::text[], $6::int[]) as v (bucket, points)
         where p.match_id = $1 and p.cycle = $2 and p.innings = $3 and p.over = $4
           and p.bucket = v.bucket and p.points is null`,
        [...over, BUCKETS, BUCKETS.map((bucket) => pointsFor(bucket, actual))],
      );
    }
    return { match: match!, ball: ball!, index, cycle };
  });

  // Saved first, then broadcast. Nothing below may delay or fail the ball.
  publishBall(matchId, ball);
  publishCommentary(matchId, ball, index).catch((err) => console.error("Commentary failed:", err));
  if (endsOver(index)) {
    getLeaderboard(matchId)
      .then((leaderboard) => broadcast(matchId, { type: "leaderboard", leaderboard }))
      .catch((err) => console.error("Leaderboard broadcast failed:", err));
  }
  if (endsInnings(index)) {
    publishSummary(match, cycle, ball.innings).catch((err) => console.error("Summary failed:", err));
  }
  if (ball.wicket) pushWicket(match, cycle, ball).catch((err) => console.error("Wicket alerts failed:", err));
  return ball;
}
