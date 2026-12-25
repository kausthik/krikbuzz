import { describe, expect, it } from "vitest";
import { bucketFor, overRuns, pointsFor } from "../src/scoring/predictions.js";
import { applyBall, computeScorecard, getChase, type ScoringBall } from "../src/scoring/scorecard.js";
import { endsOver, SCRIPT } from "../src/simulator/script.js";

const ball = (change: Partial<ScoringBall> = {}): ScoringBall => ({
  innings: 1, over: 1, batter: "A", bowler: "B", runsOffBat: 0, extras: 0, extraType: null, wicket: null, ...change,
});
const wide = ball({ extras: 1, extraType: "wide" });

describe("scorecard", () => {
  it("scores 4, wide, 1, wicket, no-ball + 2, 0", () => {
    const { innings: [inn] } = computeScorecard([
      ball({ runsOffBat: 4 }), wide, ball({ runsOffBat: 1 }), ball({ wicket: "bowled" }),
      ball({ runsOffBat: 2, extras: 1, extraType: "noball" }), ball(),
    ]);
    expect(inn).toMatchObject({ runs: 9, wickets: 1, overs: "0.4", runRate: 13.5, extras: 2 });
    // The batter faces the no-ball but not the wide; the bowler is charged for everything
    expect(inn!.batters[0]).toMatchObject({ runs: 7, balls: 5, fours: 1, out: "bowled" });
    expect(inn!.bowlers[0]).toMatchObject({ runs: 9, legalBalls: 4, wickets: 1 });
  });

  it("is empty with no balls, and has a run rate of 0 before a legal ball", () => {
    expect(computeScorecard([])).toEqual({ innings: [] });
    expect(computeScorecard([wide]).innings[0]).toMatchObject({ runs: 1, overs: "0.0", runRate: 0 });
  });

  it("does not credit a run out to the bowler", () => {
    const { innings: [inn] } = computeScorecard([ball({ wicket: "run out" })]);
    expect(inn!.wickets).toBe(1);
    expect(inn!.bowlers[0]!.wickets).toBe(0);
  });

  it("starts again when the match goes back to innings 1", () => {
    const finished = computeScorecard(SCRIPT);
    expect(finished.innings).toHaveLength(2);
    expect(applyBall(finished, ball({ runsOffBat: 1 }))).toEqual(computeScorecard([ball({ runsOffBat: 1 })]));
  });
});

describe("prediction points", () => {
  it("1, 4, wide, 0, 6, wicket, 1 totals 13: 11+ wins and 6-10 gets 3", () => {
    const total = overRuns([
      ball({ runsOffBat: 1 }), ball({ runsOffBat: 4 }), wide, ball(), ball({ runsOffBat: 6 }),
      ball({ wicket: "caught" }), ball({ runsOffBat: 1 }),
    ]);
    expect(total).toBe(13);
    expect(bucketFor(total)).toBe("11+");
    expect(["11+", "6-10", "0-5"].map((b) => pointsFor(b as "11+", "11+"))).toEqual([10, 3, 0]);
  });

  it("has the right bucket edges", () => {
    expect([0, 5, 6, 10, 11].map(bucketFor)).toEqual(["0-5", "0-5", "6-10", "6-10", "11+"]);
  });
});

describe("demo script", () => {
  it("is a valid match: full overs, bowling limits, and a chase that ends on the last ball", () => {
    const legal = new Map<string, number>();
    for (const b of SCRIPT) {
      expect(b.batter).toBeTruthy();
      const key = `${b.innings}.${b.over}`;
      if (!b.extraType) legal.set(key, (legal.get(key) ?? 0) + 1);
    }
    expect(legal.size).toBe(40);
    expect([...legal].filter(([, n]) => n !== 6)).toEqual([["2.20", 5]]);
    expect(SCRIPT.filter((_, i) => endsOver(i))).toHaveLength(40);

    const card = computeScorecard(SCRIPT);
    for (const inn of card.innings) {
      expect(inn.wickets).toBeLessThan(10);
      for (const bowler of inn.bowlers) expect(bowler.legalBalls).toBeLessThanOrEqual(24);
    }
    expect(getChase(card)!.runsNeeded).toBe(0);
    expect(getChase(computeScorecard(SCRIPT.slice(0, -1)))!.runsNeeded).toBeGreaterThan(0);
  });
});
