import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sendNotification, WebPushError } from "web-push";
import { writeAhead } from "../src/ai/commentary.js";
import { templateHighlights, writeHighlights } from "../src/ai/summary.js";
import { pool } from "../src/db/pool.js";
import { computeScorecard } from "../src/scoring/scorecard.js";
import { bowl } from "../src/simulator/bowl.js";
import { endsInnings, SCRIPT, TEAMS } from "../src/simulator/script.js";
import { startApp } from "./helpers.js";

vi.mock("web-push", async (original) => ({ ...(await original<object>()), sendNotification: vi.fn() }));

let app: Awaited<ReturnType<typeof startApp>>;
let fan: string;
beforeAll(async () => {
  app = await startApp();
  fan = await app.signup();
});
afterAll(() => app.stop());

const firstInnings = computeScorecard(SCRIPT.filter((b) => b.innings === 1));

describe("wicket alerts", () => {
  const endpoint = "https://fcm.googleapis.com/fcm/send/abc";
  const keys = { p256dh: "key", auth: "auth" };
  const subscribe = (body: unknown, token?: string) => app.call("POST", "/matches/demo/push", body, token);

  it("needs a login, and a real push service so the server cannot be aimed elsewhere", async () => {
    expect((await app.call("GET", "/matches/demo/push")).body.key).toBeTypeOf("string");
    expect((await subscribe({ endpoint, keys })).status).toBe(401);
    for (const bad of ["http://fcm.googleapis.com/x", "https://localhost/x", "https://evil.com/fcm.googleapis.com",
      "https://fcm.googleapis.com.evil.com/x", "https://fcm.googleapis.com:8443/x", "https://evilpush.apple.com/x"]) {
      expect((await subscribe({ endpoint: bad, keys }, fan)).status, bad).toBe(400);
    }
  });

  it("sends one alert per wicket and forgets fans who turned it off", async () => {
    expect((await subscribe({ endpoint, keys }, fan)).status).toBe(201);
    expect((await subscribe({ endpoint, keys }, fan)).status).toBe(201); // again: still one row
    const send = vi.mocked(sendNotification).mockResolvedValue({ statusCode: 201, body: "", headers: {} });

    const firstWicket = SCRIPT.findIndex((b) => b.wicket);
    for (let i = 0; i <= firstWicket; i++) await bowl("demo");
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    const { title, body } = JSON.parse(String(send.mock.calls[0]![1]));
    const score = computeScorecard(SCRIPT.slice(0, firstWicket + 1)).innings[0]!;
    expect(title).toContain(SCRIPT[firstWicket]!.batter);
    expect(body).toContain(`${score.runs}/${score.wickets} after ${score.overs}`);

    send.mockRejectedValue(new WebPushError("gone", 410, {}, "", endpoint));
    for (let i = firstWicket + 1; !SCRIPT[i - 1]!.wicket || i === firstWicket + 1; i++) await bowl("demo");
    await vi.waitFor(async () =>
      expect((await pool.query("select 1 from push_subscriptions")).rows).toHaveLength(0));
    expect(send).toHaveBeenCalledTimes(2);
  });
});

describe("AI commentary", () => {
  it("writes many balls in one call and keeps only the faithful lines", async () => {
    vi.stubEnv("GROQ_API_KEY", "test").stubEnv("GROQ_MODEL", "test");
    const real = globalThis.fetch;
    const fetch = vi.fn(async (_url: string, init: { body: string }) => {
      const { balls } = JSON.parse(JSON.parse(init.body).messages[1].content);
      const lines = balls.map((b: any, i: number) => ({ id: b.id, line: i === 0 ? `${b.batter} drives it for 77!` : `${b.batter} faces ${b.bowler}.` }));
      return Response.json({ choices: [{ message: { content: JSON.stringify({ lines: [...lines, { id: 9999, line: "x" }] }) } }] });
    });
    vi.stubGlobal("fetch", fetch);
    expect(await writeAhead("demo", 240)).toBe(19); // wraps round the end of the script
    expect(fetch).toHaveBeenCalledTimes(1);
    const { rows } = await pool.query("select script_index from commentary_cache where source = 'ai' order by 1");
    expect(rows.map((r) => r.script_index)).toEqual([...Array(12).keys(), 241, 242, 243, 244, 245, 246, 247]);
    vi.stubGlobal("fetch", real);
    vi.unstubAllEnvs();
  });
});

describe("innings summary", () => {
  it("has exactly 3 highlights once an innings ends, even if the next one has started", async () => {
    expect((await app.call("GET", "/matches/demo/summary")).body).toEqual({ summary: null });
    const bowled = (await pool.query("select max(seq) as n from balls")).rows[0].n;
    for (let i = bowled; i < SCRIPT.length + 3; i++) await bowl("demo");
    const expected = templateHighlights(TEAMS, computeScorecard(SCRIPT));
    await vi.waitFor(async () => expect((await app.call("GET", "/matches/demo/summary")).body.summary).toEqual(
      { innings: 2, team: TEAMS[1], highlights: expected, source: "template" }));
    expect(SCRIPT.filter((_, i) => endsInnings(i))).toHaveLength(2);
  });

  it("rejects AI highlights that are not 3 or contain an invented number", async () => {
    vi.stubEnv("GROQ_API_KEY", "test").stubEnv("GROQ_MODEL", "test");
    const real = globalThis.fetch;
    const reply = (highlights: string[]) => vi.stubGlobal("fetch", async () =>
      Response.json({ choices: [{ message: { content: JSON.stringify({ highlights }) } }] }));
    const good = templateHighlights(TEAMS, firstInnings);
    reply(good);
    expect(await writeHighlights(TEAMS, firstInnings)).toEqual(good);
    reply(good.slice(0, 2));
    expect(await writeHighlights(TEAMS, firstInnings)).toBeNull();
    reply([good[0], good[1], "Ishan Velkar hit 999 runs."]);
    expect(await writeHighlights(TEAMS, firstInnings)).toBeNull();
    vi.stubGlobal("fetch", real);
    vi.unstubAllEnvs();
  });
});
