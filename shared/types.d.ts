export type Bucket = "0-5" | "6-10" | "11+";
export type WicketKind = "bowled" | "caught" | "lbw" | "run out" | "stumped";

export interface User {
  id: number;
  email: string;
  name: string;
  role: "fan" | "admin";
}

export interface Ball {
  type: "ball";
  seq: number;
  innings: number;
  /** 1-based */
  over: number;
  /** Legal-ball number within the over. A wide shares the number of the ball that replaces it. */
  ball: number;
  batter: string;
  bowler: string;
  runsOffBat: number;
  extras: number;
  extraType: "wide" | "noball" | null;
  wicket: WicketKind | null;
  createdAt: string;
  commentary?: string | null;
}

export interface Match {
  id: string;
  name: string;
  /** teams[0] bats first */
  teams: [string, string];
  status: string;
}

export interface Batter {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  out: WicketKind | null;
}

export interface Bowler {
  name: string;
  legalBalls: number;
  runs: number;
  wickets: number;
}

export interface Innings {
  runs: number;
  wickets: number;
  legalBalls: number;
  /** Cricket notation, for display only: "7.3" is 7 overs and 3 balls */
  overs: string;
  runRate: number;
  extras: number;
  batters: Batter[];
  bowlers: Bowler[];
  /** runsByOver[0] is over 1 */
  runsByOver: number[];
}

export interface Scorecard {
  innings: Innings[];
}

export interface MatchDetail extends Match {
  scorecard: Scorecard;
  lastSeq: number;
}

export interface Prediction {
  innings: number;
  over: number;
  bucket: Bucket;
  points: number | null;
}

export interface LeaderboardRow {
  userId: number;
  name: string;
  points: number;
  predictions: number;
}

export interface ChatMessage {
  id: number;
  userId: number;
  name: string;
  text: string;
  createdAt: string;
}

export interface InningsSummary {
  innings: number;
  team: string;
  highlights: [string, string, string];
  source: "ai" | "template";
}

export type ServerMessage =
  | Ball
  | { type: "commentary"; seq: number; text: string; source: "ai" | "template" }
  | ({ type: "chat" } & ChatMessage)
  | ({ type: "summary" } & InningsSummary)
  | { type: "leaderboard"; leaderboard: LeaderboardRow[] };
