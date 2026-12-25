import { z } from "zod";
import type { InningsSummary, Match, Scorecard } from "../../../shared/types.js";
import { pool } from "../db/pool.js";
import { computeScorecard } from "../scoring/scorecard.js";
import { getCycleBalls } from "../db/queries.js";
import { broadcast } from "../ws/hub.js";
import { buildStats, isGrounded } from "./ask.js";
import { askGroq } from "./groq.js";

type Highlights = [string, string, string];

export function templateHighlights(teams: [string, string], card: Scorecard): Highlights {
  const inn = buildStats(teams, card).innings.at(-1)!;
  const top = inn.batters.find((b) => b.name === inn.topScorer)!;
  const best = inn.bowlers.find((b) => b.name === inn.bestBowler)!;
  const over = [...inn.runsByOver].sort((a, b) => b.runs - a.runs)[0]!;
  return [
    `${top.name} top-scored for ${inn.battingTeam} with ${top.runs} off ${top.balls} balls.`,
    `${best.name} had the best bowling figures: ${best.wickets}/${best.runsConceded} in ${best.overs} overs.`,
    `Over ${over.over} was the biggest, with ${over.runs} runs.`,
  ];
}

const PROMPT = `You summarise one finished cricket innings using only the "stats" JSON (the last entry in "innings").
Write exactly 3 different highlights, each one sentence of at most 25 words, each naming a player or a team.
Copy numbers exactly as they appear. Never calculate, estimate or round. Never describe shots or anything not in stats.
Reply with JSON only: {"highlights": ["...", "...", "..."]}`;

const line = z.string().trim().min(1);
const replySchema = z.object({ highlights: z.tuple([line, line, line]) });

export async function writeHighlights(teams: [string, string], card: Scorecard): Promise<Highlights | null> {
  const stats = buildStats(teams, card);
  const reply = replySchema.safeParse(await askGroq(PROMPT, JSON.stringify({ stats }), 8000));
  if (!reply.success || !reply.data.highlights.every((h) => isGrounded(h, stats))) return null;
  return new Set(reply.data.highlights).size === 3 ? reply.data.highlights : null;
}

/** The most recently finished innings, which may belong to the previous run of the demo match. */
export async function getSummary(match: Match): Promise<InningsSummary | null> {
  const { rows: [row] } = await pool.query<Omit<InningsSummary, "team">>(
    "select innings, highlights, source from innings_summaries where match_id = $1 order by finished_at desc limit 1",
    [match.id],
  );
  return row ? { ...row, team: match.teams[row.innings - 1]! } : null;
}

/** Shows a template at once, then replaces it if the AI writes a good one. That is kept for every repeat. */
export async function publishSummary(match: Match, cycle: number, innings: number) {
  const card = computeScorecard((await getCycleBalls(match.id, cycle)).filter((b) => b.innings <= innings));
  const team = match.teams[innings - 1]!;
  const { rows: [saved] } = await pool.query<Omit<InningsSummary, "team">>(
    `insert into innings_summaries (match_id, innings, highlights, source) values ($1, $2, $3, 'template')
     on conflict (match_id, innings) do update set finished_at = clock_timestamp()
     returning innings, highlights, source`,
    [match.id, innings, templateHighlights(match.teams, card)],
  );
  broadcast(match.id, { type: "summary", ...saved!, team });
  if (saved!.source === "ai") return;

  const highlights = await writeHighlights(match.teams, card);
  if (!highlights) return;
  await pool.query(
    "update innings_summaries set highlights = $3, source = 'ai' where match_id = $1 and innings = $2",
    [match.id, innings, highlights],
  );
  broadcast(match.id, { type: "summary", innings, team, highlights, source: "ai" });
}
