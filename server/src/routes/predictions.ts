import { Router } from "express";
import { z } from "zod";
import type { Prediction } from "../../../shared/types.js";
import { pool, transaction } from "../db/pool.js";
import { getLeaderboard } from "../db/queries.js";
import { HttpError, loadMatch, requireUser } from "../http.js";
import { BUCKETS } from "../scoring/predictions.js";
import { MAX_OVERS } from "../scoring/scorecard.js";

const predictionSchema = z.object({
  innings: z.number().int().min(1).max(2),
  over: z.number().int().min(1).max(MAX_OVERS),
  bucket: z.enum(BUCKETS),
});

export const predictionRoutes = Router();

predictionRoutes.post("/:id/predictions", requireUser, loadMatch, async (req, res) => {
  const { innings, over, bucket } = predictionSchema.parse(req.body);
  const matchId = res.locals.match.id;

  const saved = await transaction(async (db) => {
    // Bowling takes this row "for update", so no ball can be saved between the check and the insert
    await db.query("select 1 from matches where id = $1 for share", [matchId]);
    const { rows: [last] } = await db.query<{ cycle: number; innings: number; over: number }>(
      "select cycle, innings, over from balls where match_id = $1 order by seq desc limit 1",
      [matchId],
    );
    if (last && (innings < last.innings || (innings === last.innings && over <= last.over))) {
      throw new HttpError(409, "That over has already started");
    }
    // The primary key decides who wins when two identical requests arrive together
    const { rows } = await db.query<Prediction>(
      `insert into predictions (user_id, match_id, cycle, innings, over, bucket)
       values ($1, $2, $3, $4, $5, $6) on conflict do nothing
       returning innings, over, bucket, points`,
      [res.locals.user.id, matchId, last?.cycle ?? 1, innings, over, bucket],
    );
    return rows[0];
  });
  if (!saved) throw new HttpError(409, "You have already predicted this over");
  res.status(201).json(saved);
});

/** The caller's own predictions in the current run of the match, newest over first. */
predictionRoutes.get("/:id/predictions", requireUser, loadMatch, async (_req, res) => {
  const { rows } = await pool.query<Prediction>(
    `select innings, over, bucket, points from predictions
     where user_id = $1 and match_id = $2
       and cycle = coalesce((select cycle from balls where match_id = $2 order by seq desc limit 1), 1)
     order by innings desc, over desc`,
    [res.locals.user.id, res.locals.match.id],
  );
  res.json(rows);
});

predictionRoutes.get("/:id/leaderboard", loadMatch, async (_req, res) => {
  res.json(await getLeaderboard(res.locals.match.id));
});
