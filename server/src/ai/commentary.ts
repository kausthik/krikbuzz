import { z } from "zod";
import type { Ball } from "../../../shared/types.js";
import { pool } from "../db/pool.js";
import { SCRIPT } from "../simulator/script.js";
import { broadcast } from "../ws/hub.js";
import { askGroq } from "./groq.js";
import { numbersAreFrom } from "./numbers.js";

type CommentaryBall = Pick<Ball, "batter" | "bowler" | "runsOffBat" | "extras" | "extraType" | "wicket">;

const runs = (n: number) => `${n} run${n === 1 ? "" : "s"}`;

export function templateLine(ball: CommentaryBall): string {
  const { batter, bowler, runsOffBat, extras, extraType, wicket } = ball;
  if (wicket) return `WICKET! ${batter} is out, ${wicket}. ${bowler} was the bowler.`;
  if (extraType === "wide") return `Wide from ${bowler}. ${runs(extras)} added.`;
  if (extraType === "noball") {
    return runsOffBat
      ? `No-ball from ${bowler}, and ${batter} scores ${runsOffBat} off it.`
      : `No-ball from ${bowler}.`;
  }
  if (runsOffBat === 6) return `SIX! ${batter} takes on ${bowler}.`;
  if (runsOffBat === 4) return `FOUR! ${batter} finds the boundary off ${bowler}.`;
  if (runsOffBat === 0) return `Dot ball. ${bowler} keeps ${batter} quiet.`;
  return `${batter} takes ${runs(runsOffBat)} off ${bowler}.`;
}

const PROMPT = `You write live cricket commentary. For each ball in "balls" write one lively sentence of at most 20 words, naming the batter or the bowler.
Use only facts in that ball. They do not say where the ball went, which shot was played, how it was bowled, who took a catch, or the score, so never mention those.
Use digits for numbers. Vary the wording between balls.
Reply with JSON only, one entry per ball: {"lines": [{"id": 0, "line": "..."}]}`;

// Details our data never contains. A line that mentions one was made up.
const INVENTED = /\b(cover|covers|mid-?(off|on|wicket)|long-?(off|on)|point|third|fine|square|leg side|off side|slips?|gully|straight|driv\w+|pull\w*|cuts?|cutting|sweep\w*|hook\w*|flick\w*|glanc\w+|loft\w*|edge\w*|yorker|bouncer|full|short|length|spin\w*|swing\w*|pace|seam\w*|googly|stands?|rope|keeper|fielder|crowd)\b/i;

export function isFaithful(line: string, ball: CommentaryBall): boolean {
  return line.length <= 200 && !INVENTED.test(line) && numbersAreFrom(line, JSON.stringify(ball)) &&
    (line.includes(ball.batter) || line.includes(ball.bowler));
}

// The free quota is only about 100 calls a day per model, shared with chat moderation and "Ask the
// match". So one call writes many balls, and the calls per server start are capped in case some
// lines keep being rejected.
const BALLS_PER_CALL = 20;
const CALL_EVERY_MS = 30_000;
let callsLeft = 25;
let lastCall = 0;

const replySchema = z.object({ lines: z.array(z.object({ id: z.number(), line: z.string().trim().min(1) })) });

/** Writes AI lines for the next scripted balls that have none, so they are ready before they are bowled. */
export async function writeAhead(matchId: string, fromIndex: number): Promise<number> {
  const { rows } = await pool.query<{ script_index: number }>(
    "select script_index from commentary_cache where match_id = $1 and source = 'ai'",
    [matchId],
  );
  const written = new Set(rows.map((row) => row.script_index));
  const missing = SCRIPT.map((_, i) => (fromIndex + i) % SCRIPT.length)
    .filter((i) => !written.has(i))
    .slice(0, BALLS_PER_CALL);
  if (missing.length === 0) return 0;

  const balls = missing.map((id) => {
    const { batter, bowler, runsOffBat, extras, extraType, wicket } = SCRIPT[id]!;
    return { id, batter, bowler, runsOffBat, extras, extraType, wicket };
  });
  const reply = replySchema.safeParse(await askGroq(PROMPT, JSON.stringify({ balls }), 20_000, 4000));
  if (!reply.success) return 0;
  // Each line is checked against its own ball only, without the id, which is not a fact about it
  const good = reply.data.lines.filter(({ id, line }) => {
    const ball = balls.find((b) => b.id === id);
    if (!ball) return false;
    const { id: _, ...facts } = ball;
    return isFaithful(line, facts);
  });
  for (const { id, line } of good) await save(matchId, id, line, "ai");
  return good.length;
}

function save(matchId: string, scriptIndex: number, text: string, source: "ai" | "template") {
  return pool.query(
    `insert into commentary_cache (match_id, script_index, text, source) values ($1, $2, $3, $4)
     on conflict (match_id, script_index) do update set text = excluded.text, source = excluded.source
     where commentary_cache.source <> 'ai'`,
    [matchId, scriptIndex, text, source],
  );
}

/** Runs after the ball is out. Each scripted ball gets its AI line once; every repeat reuses it. */
export async function publishCommentary(matchId: string, ball: Ball, scriptIndex: number) {
  const { rows: [cached] } = await pool.query<{ text: string; source: "ai" | "template" }>(
    "select text, source from commentary_cache where match_id = $1 and script_index = $2",
    [matchId, scriptIndex],
  );
  const line = cached ?? { text: templateLine(ball), source: "template" as const };
  if (!cached) await save(matchId, scriptIndex, line.text, line.source);
  broadcast(matchId, { type: "commentary", seq: ball.seq, ...line });

  if (line.source === "template" && callsLeft > 0 && Date.now() - lastCall > CALL_EVERY_MS) {
    lastCall = Date.now();
    callsLeft--;
    await writeAhead(matchId, scriptIndex + 1);
  }
}
