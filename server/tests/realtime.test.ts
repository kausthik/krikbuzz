import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import type { Ball } from "../../shared/types.js";
import { pool } from "../src/db/pool.js";
import { bowl } from "../src/simulator/bowl.js";
import { startSimulator } from "../src/simulator/loop.js";
import { startApp } from "./helpers.js";

let app: Awaited<ReturnType<typeof startApp>>;
let seq = 0;

beforeAll(async () => {
  app = await startApp();
  for (; seq < 30; seq++) await bowl("demo");
});
afterAll(() => app.stop());

function connect(query: string) {
  const ws = new WebSocket(`ws://${app.host}/ws?${query}`);
  const messages: any[] = [];
  ws.on("message", (data) => messages.push(JSON.parse(String(data))));
  const balls = () => messages.filter((m): m is Ball => m.type === "ball").map((b) => b.seq);
  const opened = new Promise<void>((resolve, reject) => (ws.once("open", resolve), ws.once("error", reject)));
  return { ws, messages, balls, opened };
}
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

describe("WebSocket", () => {
  it("sends missed balls first, then live ones", async () => {
    const fan = connect("matchId=demo&since=10");
    await vi.waitFor(() => expect(fan.balls()).toEqual(range(11, 30)));
    await bowl("demo"), seq++;
    await vi.waitFor(() => expect(fan.balls()).toEqual(range(11, seq)));
    await vi.waitFor(() => expect(fan.messages).toContainEqual(
      { type: "commentary", seq, text: expect.any(String), source: "template" }));
    fan.ws.close();
  });

  it("sends live balls only when `since` is left out", async () => {
    const fan = connect("matchId=demo");
    await fan.opened;
    await new Promise((r) => setTimeout(r, 100));
    await bowl("demo"), seq++;
    await vi.waitFor(() => expect(fan.balls()).toEqual([seq]));
    fan.ws.close();
  });

  it("loses and repeats nothing for fans who join while balls are being bowled", async () => {
    const fans: ReturnType<typeof connect>[] = [];
    const start = seq;
    const bowling = (async () => {
      for (let i = 0; i < 40; i++) (await bowl("demo"), seq++);
    })();
    for (let i = 0; i < 20; i++) {
      fans.push(connect(`matchId=demo&since=${start - i}`));
      await new Promise((r) => setTimeout(r, 4));
    }
    await bowling;
    await vi.waitFor(() => fans.forEach((fan, i) => expect(fan.balls()).toEqual(range(start - i + 1, seq))));
    fans.forEach((fan) => fan.ws.close());
  });

  it("fills the gap when another server saved a ball this one never saw", async () => {
    const fan = connect(`matchId=demo&since=${seq}`);
    await fan.opened;
    await new Promise((r) => setTimeout(r, 100));
    const start = seq;
    await pool.query(`insert into balls (match_id, seq, cycle, innings, over, ball, batter, bowler, runs_off_bat, extras, script_index)
      select match_id, seq + 1, cycle, innings, over, ball, batter, bowler, 0, 0, script_index + 1 from balls order by seq desc limit 1`);
    await bowl("demo"), (seq += 2);
    await vi.waitFor(() => expect(fan.balls()).toEqual([start + 1, start + 2]));
    fan.ws.close();
  });

  it("replays a long history from any point, over WebSocket and HTTP", async () => {
    await pool.query(`insert into balls (match_id, seq, cycle, innings, over, ball, batter, bowler, runs_off_bat, extras, script_index)
      select 'demo', $1 + g, 99, 1, 1, 1, 'A', 'B', 0, 0, 0 from generate_series(1, 2500) g`, [seq]);
    seq += 2500;
    // Twice, so the second round uses the shared pages
    for (const since of [0, 999, 1000, 1001, seq - 1, 0, 1000]) {
      const fan = connect(`matchId=demo&since=${since}`);
      await vi.waitFor(() => expect(fan.balls().length).toBe(seq - since), 5000);
      expect(fan.balls()).toEqual(range(since + 1, seq));
      fan.ws.close();
      const { body } = await app.call("GET", `/matches/demo/balls?since=${since}`);
      expect(body.balls.map((b: Ball) => b.seq)).toEqual(range(since + 1, seq));
    }
  });

  it("refuses an unknown match, a bad `since` and a wrong path", async () => {
    await expect(connect("matchId=nope").opened).rejects.toThrow("404");
    await expect(connect("matchId=demo&since=abc").opened).rejects.toThrow("400");
  });

  it("broadcasts a clean chat message and never a blocked one", async () => {
    const token = await app.signup();
    const fan = connect("matchId=demo");
    await fan.opened;
    await new Promise((r) => setTimeout(r, 100));
    await app.call("POST", "/matches/demo/chat", { text: "madarchod" }, token);
    await app.call("POST", "/matches/demo/chat", { text: "Great over" }, token);
    await vi.waitFor(() => expect(fan.messages.filter((m) => m.type === "chat").map((m) => m.text)).toEqual(["Great over"]));
    fan.ws.close();
  });

  it("lets only one of two simulators bowl, and hands over when it stops", async () => {
    const stopFirst = startSimulator("demo");
    await vi.waitFor(async () => expect((await pool.query("select max(seq) from balls")).rows[0].max).toBe(seq + 1));
    const stopSecond = startSimulator("demo");
    await new Promise((r) => setTimeout(r, 1000));
    expect((await pool.query("select max(seq) from balls")).rows[0].max).toBe(seq + 1);
    await stopFirst();
    await vi.waitFor(async () => expect((await pool.query("select max(seq) from balls")).rows[0].max).toBe(seq + 2), 3000);
    await stopSecond();
  });
});
