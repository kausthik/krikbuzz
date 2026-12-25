import { Router } from "express";
import { z } from "zod";
import type { Ball, MatchDetail } from "../../../shared/types.js";
import { getBallsSince, getCurrentCycleBalls, getMatches } from "../db/queries.js";
import { loadMatch, requireAdmin, requireUser, sinceSchema } from "../http.js";
import { computeScorecard } from "../scoring/scorecard.js";
import { bowl } from "../simulator/bowl.js";

export const matchRoutes = Router();

matchRoutes.get("/", async (_req, res) => {
  res.json(await getMatches());
});

matchRoutes.get("/:id", loadMatch, async (_req, res) => {
  const { match } = res.locals;
  const balls = await getCurrentCycleBalls(match.id);
  const detail: MatchDetail = { ...match, scorecard: computeScorecard(balls), lastSeq: balls.at(-1)?.seq ?? 0 };
  res.json(detail);
});

matchRoutes.get("/:id/balls", loadMatch, async (req, res) => {
  const since = sinceSchema.parse(req.query.since) ?? 0;
  // Written page by page, because the full history can be very long
  let opened = false;
  for await (const page of getBallsSince(res.locals.match.id, since)) {
    if (!opened) res.type("json");
    const chunk = (opened ? "," : '{"balls":[') + page.map((ball) => JSON.stringify(ball)).join(",");
    opened = true;
    if (!res.write(chunk)) {
      await new Promise<void>((resolve) => {
        res.once("drain", resolve);
        res.once("close", resolve);
      });
    }
    if (res.destroyed) return;
  }
  if (opened) res.end("]}");
  else res.json({ balls: [] });
});

const simulateSchema = z.object({ count: z.number().int().min(1).max(36).default(1) });

matchRoutes.post("/:id/simulate", requireUser, requireAdmin, loadMatch, async (req, res) => {
  const { count } = simulateSchema.parse(req.body ?? {});
  const balls: Ball[] = [];
  for (let i = 0; i < count; i++) balls.push(await bowl(res.locals.match.id));
  res.json({ balls });
});
