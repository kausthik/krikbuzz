import { z } from "zod";
import type { Ball } from "../../../shared/types.js";
import { pool } from "../db/pool.js";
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

const PROMPT = `You write live cricket commentary: one lively sentence, at most 20 words, for the ball in the JSON.
Use only facts in the JSON. It does not say where the ball went, which shot was played, how it was bowled, who took a catch, or the score, so never mention those.
Use digits for numbers. Reply with JSON only: {"line": "..."}`;

// Details our data never contains. A line that mentions one was made up.
const INVENTED = /\b(cover|covers|mid-?(off|on|wicket)|long-?(off|on)|point|third|fine|square|leg side|off side|slips?|gully|straight|driv\w+|pull\w*|cuts?|cutting|sweep\w*|hook\w*|flick\w*|glanc\w+|loft\w*|edge\w*|yorker|bouncer|full|short|length|spin\w*|swing\w*|pace|seam\w*|googly|stands?|rope|keeper|fielder|crowd)\b/i;

export function isFaithful(line: string, ball: CommentaryBall): boolean {
  return line.length <= 200 && !INVENTED.test(line) && numbersAreFrom(line, JSON.stringify(ball)) &&
    (line.includes(ball.batter) || line.includes(ball.bowler));
}

// Free quota is about 30 calls a minute, shared with chat moderation and "ask the match".
// One call every 6 seconds leaves them room; the cache fills up over the first few repeats.
const CALL_EVERY_MS = 6000;
let lastCall = 0;

async function aiLine(ball: CommentaryBall): Promise<string | null> {
  if (Date.now() - lastCall < CALL_EVERY_MS) return null;
  lastCall = Date.now();
  const { batter, bowler, runsOffBat, extras, extraType, wicket } = ball;
  const facts = { batter, bowler, runsOffBat, extras, extraType, wicket };
  const reply = z.object({ line: z.string().trim().min(1) }).safeParse(await askGroq(PROMPT, JSON.stringify(facts), 4000));
  return reply.success && isFaithful(reply.data.line, facts) ? reply.data.line : null;
}

/** Runs after the ball is out. Each scripted ball gets its AI line once; every repeat reuses it. */
export async function publishCommentary(matchId: string, ball: Ball, scriptIndex: number) {
  const { rows: [cached] } = await pool.query<{ text: string; source: "ai" | "template" }>(
    "select text, source from commentary_cache where match_id = $1 and script_index = $2",
    [matchId, scriptIndex],
  );
  let line = cached;
  if (line?.source !== "ai") {
    const text = await aiLine(ball);
    line = text ? { text, source: "ai" } : { text: templateLine(ball), source: "template" };
    await pool.query(
      `insert into commentary_cache (match_id, script_index, text, source) values ($1, $2, $3, $4)
       on conflict (match_id, script_index) do update set text = excluded.text, source = excluded.source
       where commentary_cache.source <> 'ai'`,
      [matchId, scriptIndex, line.text, line.source],
    );
  }
  broadcast(matchId, { type: "commentary", seq: ball.seq, ...line });
}
