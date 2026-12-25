import { Router } from "express";
import { z } from "zod";
import { answerQuestion } from "../ai/ask.js";
import { getCurrentCycleBalls } from "../db/queries.js";
import { loadMatch, rateLimit, requireUser } from "../http.js";
import { computeScorecard } from "../scoring/scorecard.js";

const askSchema = z.object({ question: z.string().trim().min(1).max(300) });

export const askRoutes = Router();

askRoutes.post("/:id/ask", requireUser, loadMatch, async (req, res) => {
  const { user, match } = res.locals;
  const { question } = askSchema.parse(req.body);
  rateLimit(`ask:${user.id}`, 10, 60_000);
  const card = computeScorecard(await getCurrentCycleBalls(match.id));
  res.json({ answer: await answerQuestion(question, match.teams, card) });
});
