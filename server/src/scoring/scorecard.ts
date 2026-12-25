import type { Ball, Batter, Bowler, Innings, Scorecard } from "../../../shared/types.js";

// Pure functions only: the browser imports this file too, so both sides count the same way.

export const MAX_OVERS = 20;

export type ScoringBall = Pick<
  Ball,
  "innings" | "over" | "batter" | "bowler" | "runsOffBat" | "extras" | "extraType" | "wicket"
>;

export const formatOvers = (legalBalls: number) => `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;

/** Runs per over from legal balls, to two decimals. Never divides by "7.3"-style overs. */
export const rate = (runs: number, legalBalls: number) =>
  legalBalls === 0 ? 0 : Math.round((runs / legalBalls) * 600) / 100;

/** Returns `list` with the named entry updated, adding it first if it is new. */
function upsert<T extends { name: string }>(list: T[], blank: T, update: (item: T) => T): T[] {
  return list.some((item) => item.name === blank.name)
    ? list.map((item) => (item.name === blank.name ? update(item) : item))
    : [...list, update(blank)];
}

export function applyBall(card: Scorecard, ball: ScoringBall): Scorecard {
  // Going back to innings 1 means the demo match has started again
  const previous = ball.innings < card.innings.length ? [] : card.innings;
  const now: Innings = previous[ball.innings - 1] ?? {
    runs: 0, wickets: 0, legalBalls: 0, overs: "0.0", runRate: 0, extras: 0,
    batters: [], bowlers: [], runsByOver: [],
  };

  const legal = ball.extraType === null ? 1 : 0;
  const total = ball.runsOffBat + ball.extras;
  const runs = now.runs + total;
  const legalBalls = now.legalBalls + legal;
  const wicket = ball.wicket ? 1 : 0;
  const runsByOver = [...now.runsByOver];
  runsByOver[ball.over - 1] = (runsByOver[ball.over - 1] ?? 0) + total;

  const blankBatter: Batter = { name: ball.batter, runs: 0, balls: 0, fours: 0, sixes: 0, out: null };
  const blankBowler: Bowler = { name: ball.bowler, legalBalls: 0, runs: 0, wickets: 0 };

  const next: Innings = {
    runs,
    wickets: now.wickets + wicket,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: rate(runs, legalBalls),
    extras: now.extras + ball.extras,
    batters: upsert(now.batters, blankBatter, (b) => ({
      ...b,
      runs: b.runs + ball.runsOffBat,
      // A no-ball counts as a ball faced, a wide does not
      balls: b.balls + (ball.extraType === "wide" ? 0 : 1),
      fours: b.fours + (ball.runsOffBat === 4 ? 1 : 0),
      sixes: b.sixes + (ball.runsOffBat === 6 ? 1 : 0),
      out: ball.wicket ?? b.out,
    })),
    bowlers: upsert(now.bowlers, blankBowler, (b) => ({
      ...b,
      legalBalls: b.legalBalls + legal,
      runs: b.runs + total,
      // A run out is not credited to the bowler
      wickets: b.wickets + (ball.wicket === "run out" ? 0 : wicket),
    })),
    runsByOver,
  };
  return { innings: [...previous.slice(0, ball.innings - 1), next] };
}

export const computeScorecard = (balls: ScoringBall[]): Scorecard =>
  balls.reduce(applyBall, { innings: [] });

/** What the side batting second needs, or null while the first innings is on. */
export function getChase(card: Scorecard) {
  const [first, second] = card.innings;
  if (!first || !second) return null;
  const target = first.runs + 1;
  const ballsLeft = MAX_OVERS * 6 - second.legalBalls;
  const runsNeeded = Math.max(0, target - second.runs);
  return { target, runsNeeded, ballsLeft, requiredRunRate: rate(runsNeeded, ballsLeft) };
}
