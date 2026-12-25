import type { Ball, Bucket } from "../../../shared/types.js";

export const BUCKETS = ["0-5", "6-10", "11+"] as const satisfies readonly Bucket[];

export const bucketFor = (runs: number): Bucket => (runs <= 5 ? "0-5" : runs <= 10 ? "6-10" : "11+");

/** Wides and no-balls count towards an over's runs. */
export const overRuns = (balls: Pick<Ball, "runsOffBat" | "extras">[]) =>
  balls.reduce((sum, b) => sum + b.runsOffBat + b.extras, 0);

/** 10 for the right bucket, 3 for the one next to it, otherwise 0. */
export function pointsFor(predicted: Bucket, actual: Bucket): number {
  const distance = Math.abs(BUCKETS.indexOf(predicted) - BUCKETS.indexOf(actual));
  return distance === 0 ? 10 : distance === 1 ? 3 : 0;
}
