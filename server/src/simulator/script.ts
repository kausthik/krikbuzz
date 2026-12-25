import type { Ball, WicketKind } from "../../../shared/types.js";

// The demo match: fixed, fictional, and the same every time it repeats.
// One string per over. 0-6 = runs off the bat, wd = wide, nb = no-ball, a number after
// either = extra runs on top. Wickets: Wb bowled, Wc caught, Wl lbw, Wr run out, Ws stumped.

export const TEAMS: [string, string] = ["Coromandel Comets", "Malwa Mavericks"];

const SQUADS = [
  ["Ishan Velkar", "Rudra Menonkar", "Tejas Bhavsar", "Kabir Sandhal", "Omkar Reddiar", "Farhan Qazmi",
    "Dev Patowar", "Nikhil Tamhane", "Yash Goverdhan", "Lokesh Parmani", "Arnav Dhuria"],
  ["Vihaan Kothiwal", "Samar Jadeshwar", "Aditya Rathwal", "Moksh Trivedani", "Zubin Daruwal", "Harsh Solanka",
    "Pranav Iyengkar", "Rehan Shaikhani", "Gautam Bissoy", "Mitul Chavdar", "Eshan Lohria"],
] as const;

const OVERS = [
  [
    "0 1 0 4 0 1", "1 0 wd 0 4 0 0", "0 Wb 1 0 2 1", "4 0 1 1 0 6", "1 1 0 nb2 4 0 1",
    "0 1 6 0 1 4", "1 0 1 1 2 0", "0 1 Wc 0 1 0", "1 1 4 0 1 1", "wd 2 1 0 1 1 1",
    "1 0 6 1 0 1", "0 1 1 Wl 0 0", "1 2 1 0 4 1", "6 1 0 wd1 1 1 0", "1 1 0 1 Wr 2",
    "4 1 6 0 1 1", "1 0 1 2 Wc 1", "6 4 1 nb 1 0 1", "1 Wb 2 6 1 1", "4 1 6 Wc 2 6",
  ],
  [
    "0 0 1 0 4 0", "4 1 0 0 1 0", "1 0 wd 6 0 1 1", "0 Wc 0 1 0 1", "1 4 0 1 0 2",
    "0 1 4 1 6 0", "1 1 0 1 0 1", "0 2 1 Ws 0 1", "1 0 4 1 1 0", "1 6 0 1 1 1",
    "1 1 wd 0 2 1 0", "4 0 1 1 Wb 0", "0 1 1 6 1 0", "1 nb4 1 0 1 2 1", "6 0 1 1 Wc 1",
    "1 4 1 0 6 1", "2 1 Wl 0 1 4", "1 6 wd 1 0 1 4", "1 2 Wr 4 1 6", "1 4 0 2 6",
  ],
] as const;

// Which bowler takes each over: four overs each, never two in a row
const BOWLING_ORDER = [0, 1, 0, 1, 2, 3, 2, 3, 4, 2, 4, 3, 4, 2, 3, 4, 0, 1, 0, 1];

const WICKETS: Record<string, WicketKind> = { b: "bowled", c: "caught", l: "lbw", r: "run out", s: "stumped" };

export type ScriptBall = Omit<Ball, "type" | "seq" | "createdAt" | "commentary">;

function buildInnings(innings: 1 | 2): ScriptBall[] {
  const batters = SQUADS[innings - 1]!;
  const bowlers = SQUADS[2 - innings]!.slice(6);
  const balls: ScriptBall[] = [];
  let striker = 0, nonStriker = 1, nextIn = 2;

  OVERS[innings - 1]!.forEach((over, overIndex) => {
    let legal = 0;
    for (const token of over.split(" ")) {
      const extraType = token.startsWith("wd") ? "wide" : token.startsWith("nb") ? "noball" : null;
      const wicket = token.startsWith("W") ? WICKETS[token[1]!]! : null;
      const runs = wicket ? 0 : Number(extraType ? token.slice(2) : token);
      balls.push({
        innings,
        over: overIndex + 1,
        ball: legal + 1,
        batter: batters[striker]!,
        bowler: bowlers[BOWLING_ORDER[overIndex]!]!,
        runsOffBat: extraType === "wide" ? 0 : runs,
        extras: extraType === "wide" ? 1 + runs : extraType === "noball" ? 1 : 0,
        extraType,
        wicket,
      });
      if (!extraType) legal++;
      if (wicket) striker = nextIn++;
      else if (runs % 2) [striker, nonStriker] = [nonStriker, striker];
    }
    [striker, nonStriker] = [nonStriker, striker];
  });
  return balls;
}

export const SCRIPT: ScriptBall[] = [...buildInnings(1), ...buildInnings(2)];

export const endsInnings = (index: number) => SCRIPT[index + 1]?.innings !== SCRIPT[index]!.innings;

/** True when no more balls follow in this over, including when the innings stops part-way. */
export function endsOver(index: number): boolean {
  const ball = SCRIPT[index]!, next = SCRIPT[index + 1];
  return !next || next.over !== ball.over || next.innings !== ball.innings;
}
