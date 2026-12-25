import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pool } from "../src/db/pool.js";
import { bowl } from "../src/simulator/bowl.js";
import { endsOver, SCRIPT } from "../src/simulator/script.js";
import { startApp } from "./helpers.js";

let app: Awaited<ReturnType<typeof startApp>>;
let fan: string, admin: string;

beforeAll(async () => {
  app = await startApp();
  fan = await app.signup();
  admin = await app.admin();
});
afterAll(() => app.stop());

const lastBall = async () =>
  (await pool.query("select seq, cycle, innings, over from balls order by seq desc limit 1")).rows[0];

describe("health and auth", () => {
  it("is healthy", async () => {
    expect(await app.call("GET", "/health")).toEqual({ status: 200, body: { status: "ok" } });
  });

  it("signs up a fan, ignores a role in the body, and never returns the hash", async () => {
    const { status, body } = await app.call("POST", "/auth/signup",
      { email: " New@Test.Local ", password: "secret1", name: "New", role: "admin" });
    expect(status).toBe(201);
    expect(body.token).toBeTypeOf("string");
    expect(body.user).toEqual({ id: expect.any(Number), email: "new@test.local", name: "New", role: "fan" });

    const login = await app.call("POST", "/auth/login", { email: "NEW@test.local", password: "secret1" });
    expect(login.status).toBe(200);
    expect(login.body.user).toEqual(body.user);
  });

  it("rejects bad input, duplicates and wrong passwords", async () => {
    const signup = (body: unknown) => app.call("POST", "/auth/signup", body);
    expect((await signup({ email: "nope", password: "secret1", name: "X" })).status).toBe(400);
    expect((await signup({ email: "x@test.local", password: "short", name: "X" })).status).toBe(400);
    expect((await signup("{bad json")).status).toBe(400);
    expect((await signup(undefined)).status).toBe(400);
    expect((await signup({ email: "FAN1@test.local", password: "secret1", name: "X" })).status).toBe(409);
    expect((await app.call("POST", "/auth/login", { email: "fan1@test.local", password: "wrong" })).status).toBe(401);
    expect((await app.call("POST", "/auth/login", { email: "ghost@test.local", password: "wrong" })).status).toBe(401);
  });
});

describe("access rules", () => {
  it.each([
    ["predictions", { innings: 1, over: 5, bucket: "0-5" }], ["chat", { text: "hi" }],
    ["ask", { question: "score?" }], ["simulate", {}],
  ])("POST %s needs a valid token and a real match", async (path, body) => {
    expect((await app.call("POST", `/matches/demo/${path}`, body)).status).toBe(401);
    expect((await app.call("POST", `/matches/demo/${path}`, body, "bad.token.here")).status).toBe(401);
    expect((await app.call("POST", `/matches/nope/${path}`, body, admin)).status).toBe(404);
  });

  it("lets only the admin simulate", async () => {
    expect((await app.call("POST", "/matches/demo/simulate", { count: 1 }, fan)).status).toBe(403);
    expect((await app.call("POST", "/matches/demo/simulate", { count: 37 }, admin)).status).toBe(400);
    const { status, body } = await app.call("POST", "/matches/demo/simulate", undefined, admin);
    expect(status).toBe(200);
    expect(body.balls).toHaveLength(1);
  });

  it("returns JSON 404 for unknown API paths", async () => {
    expect((await app.call("GET", "/nope")).status).toBe(404);
  });
});

describe("matches and balls", () => {
  it("lists the demo match", async () => {
    const { body } = await app.call("GET", "/matches");
    expect(body.map((m: any) => m.id)).toContain("demo");
  });

  it("returns every ball after `since`, in order", async () => {
    await app.call("POST", "/matches/demo/simulate", { count: 9 }, admin);
    const all = (await app.call("GET", "/matches/demo/balls")).body.balls;
    expect(all.map((b: any) => b.seq)).toEqual(all.map((_: any, i: number) => i + 1));
    expect(all[0]).toMatchObject({ type: "ball", innings: 1, over: 1 });
    const some = (await app.call("GET", "/matches/demo/balls?since=4")).body.balls;
    expect(some).toEqual(all.slice(4));
    expect((await app.call("GET", `/matches/demo/balls?since=${all.length}`)).body).toEqual({ balls: [] });
    expect((await app.call("GET", "/matches/demo/balls?since=abc")).status).toBe(400);
    expect((await app.call("GET", "/matches/nope/balls")).status).toBe(404);
  });

  it("returns the scorecard with its lastSeq", async () => {
    const { body } = await app.call("GET", "/matches/demo");
    const last = await lastBall();
    expect(body.lastSeq).toBe(last.seq);
    const total = SCRIPT.slice(0, last.seq).reduce((sum, b) => sum + b.runsOffBat + b.extras, 0);
    expect(body.scorecard.innings[0].runs).toBe(total);
  });
});

describe("predictions", () => {
  const predict = (body: unknown, token = fan) => app.call("POST", "/matches/demo/predictions", body, token);

  it("validates the bucket and over", async () => {
    expect((await predict({ innings: 1, over: 5, bucket: "5-6" })).status).toBe(400);
    expect((await predict({ innings: 1, over: 21, bucket: "0-5" })).status).toBe(400);
    expect((await predict({ innings: 3, over: 1, bucket: "0-5" })).status).toBe(400);
  });

  it("saves only one of many identical predictions sent together", async () => {
    const statuses = (await Promise.all(Array.from({ length: 8 }, () =>
      predict({ innings: 2, over: 20, bucket: "0-5" })))).map((r) => r.status).sort();
    expect(statuses).toEqual([201, ...Array(7).fill(409)]);
    const { rows } = await pool.query("select count(*)::int as n from predictions where innings = 2 and over = 20");
    expect(rows[0].n).toBe(1);
  });

  it("locks an over from its first delivery", async () => {
    const last = await lastBall();
    expect((await predict({ innings: last.innings, over: last.over, bucket: "0-5" })).status).toBe(409);
    expect((await predict({ innings: 1, over: 1, bucket: "0-5" })).status).toBe(409);
  });

  it("never accepts a prediction saved after the over's first ball", async () => {
    const fans = await Promise.all(Array.from({ length: 6 }, () => app.signup()));
    const before = await lastBall();
    // Stop one ball before the next over, then race predictions against its first ball
    let index = before.seq - 1;
    while (!endsOver(index)) (await bowl("demo"), index++);
    const over = before.over + 1;
    await Promise.all([...fans.map((t) => predict({ innings: 1, over, bucket: "6-10" }, t)), bowl("demo")]);
    const { rows } = await pool.query(
      `select count(*)::int as late from predictions p join balls b
         on (b.cycle, b.innings, b.over, b.ball) = (p.cycle, p.innings, p.over, 1)
       where p.over = $1 and p.innings = 1 and p.created_at > b.created_at`, [over]);
    expect(rows[0].late).toBe(0);
    for (const t of fans) expect((await predict({ innings: 1, over, bucket: "0-5" }, t)).status).toBe(409);
  });

  it("scores an over once when it ends, and an innings that ends part-way", async () => {
    const [a, b, c] = await Promise.all([app.signup(), app.signup(), app.signup()]);
    const over = (await lastBall()).over + 1;
    await predict({ innings: 1, over, bucket: "0-5" }, a);
    await predict({ innings: 1, over, bucket: "6-10" }, b);
    await predict({ innings: 1, over, bucket: "11+" }, c);
    await predict({ innings: 2, over: 20, bucket: "11+" }, c);

    const runs = SCRIPT.filter((x) => x.innings === 1 && x.over === over).reduce((s, x) => s + x.runsOffBat + x.extras, 0);
    const right = runs <= 5 ? 0 : runs <= 10 ? 1 : 2;
    const seq = (await lastBall()).seq;
    const end = SCRIPT.findLastIndex((x) => x.innings === 1 && x.over === over) + 1;
    for (let i = seq; i < end; i++) {
      expect((await app.call("GET", "/matches/demo/predictions", undefined, a)).body[0].points).toBeNull();
      await bowl("demo");
    }
    const points = await Promise.all([a, b, c].map(async (t) =>
      (await app.call("GET", "/matches/demo/predictions", undefined, t)).body.find((p: any) => p.over === over).points));
    expect(points).toEqual([0, 1, 2].map((i) => [10, 3, 0][Math.abs(i - right)]));

    // Play to the end: innings 2 stops one ball short in over 20, which went for 13
    for (let i = end; i < SCRIPT.length; i++) await bowl("demo");
    const mine = (await app.call("GET", "/matches/demo/predictions", undefined, c)).body;
    expect(mine[0]).toEqual({ innings: 2, over: 20, bucket: "11+", points: 10 });

    const board = (await app.call("GET", "/matches/demo/leaderboard")).body;
    expect(board[0]).toMatchObject({ points: 10 + points[2]!, predictions: 2 });
    expect(JSON.stringify(board)).not.toContain("@");
  });

  it("starts a new cycle after the last ball, and lets fans predict the same over again", async () => {
    const before = await lastBall();
    await bowl("demo");
    expect(await lastBall()).toEqual({ seq: before.seq + 1, cycle: before.cycle + 1, innings: 1, over: 1 });
    expect((await predict({ innings: 2, over: 20, bucket: "0-5" })).status).toBe(201);
    expect((await app.call("GET", "/matches/demo")).body.scorecard.innings).toHaveLength(1);
  });
});

describe("chat", () => {
  const say = (text: string, token: string) => app.call("POST", "/matches/demo/chat", { text }, token);

  it("saves a clean message and blocks abuse with 422", async () => {
    const token = await app.signup();
    expect((await say("What a shot!", token)).status).toBe(201);
    expect((await say("tu chutiya hai", token)).status).toBe(422);
    expect((await say("   ", token)).status).toBe(400);
    const { body } = await app.call("GET", "/matches/demo/chat");
    expect(body.map((m: any) => m.text)).toEqual(["What a shot!"]);
  });

  it("allows 5 messages in 10 seconds and answers the 6th with 429, before moderation", async () => {
    const token = await app.signup();
    for (let i = 0; i < 5; i++) expect((await say(`message ${i}`, token)).status).toBe(201);
    expect((await say("tu chutiya hai", token)).status).toBe(429);
  });
});

describe("ask", () => {
  it("answers, refuses with 200, and validates", async () => {
    const ask = (question: unknown) => app.call("POST", "/matches/demo/ask", { question }, fan);
    const score = await ask("What is the score?");
    expect(score.status).toBe(200);
    expect(score.body.answer).toMatch(/Coromandel Comets are \d+\/\d+/);
    const weather = await ask("Will it rain today?");
    expect(weather.status).toBe(200);
    expect(weather.body.answer).toMatch(/only answer/);
    expect((await ask("")).status).toBe(400);
  });
});
