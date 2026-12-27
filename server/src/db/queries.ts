import type { Ball, ChatMessage, LeaderboardRow, Match } from "../../../shared/types.js";
import { pool } from "./pool.js";

export const BALL_COLUMNS = `'ball' as type, b.seq, b.innings, b.over, b.ball, b.batter, b.bowler,
  b.runs_off_bat as "runsOffBat", b.extras, b.extra_type as "extraType", b.wicket,
  b.created_at as "createdAt"`;

const PAGE = 1000;

/** One stored ball, ready to send. */
export interface BallJson {
  seq: number;
  json: string;
}

// Old balls never change, so full pages are built once and shared by everyone who asks for history.
// About 0.5 MB a page with its WebSocket form, so this stays near 50 MB.
// The running query is stored, not just its result, so fans who ask together share one query.
const pages = new Map<string, Promise<BallJson[]>>();
const MAX_PAGES = 100;

async function readPage(matchId: string, seq: number): Promise<BallJson[]> {
  const { rows } = await pool.query<Ball>(
    `select ${BALL_COLUMNS}, c.text as commentary
     from balls b left join commentary_cache c using (match_id, script_index)
     where b.match_id = $1 and b.seq > $2 order by b.seq limit ${PAGE}`,
    [matchId, seq],
  );
  return rows.map((ball) => ({ seq: ball.seq, json: JSON.stringify(ball) }));
}

async function getPage(matchId: string, seq: number): Promise<BallJson[]> {
  // Only pages on a fixed grid are shared: a fan's own `since` is unlikely to be asked for twice
  if (seq % PAGE !== 0) return readPage(matchId, seq);
  const key = `${matchId}:${seq}`;
  const shared = pages.get(key);
  if (shared) {
    const page = await shared;
    // A page that is not full may be missing a ball saved since that query began, so read it again
    return page.length === PAGE ? page : readPage(matchId, seq);
  }
  const reading = readPage(matchId, seq);
  if (pages.size < MAX_PAGES) pages.set(key, reading);
  try {
    const page = await reading;
    if (page.length < PAGE) pages.delete(key);
    return page;
  } catch (err) {
    pages.delete(key);
    throw err;
  }
}

/**
 * Every ball with a seq greater than `seq`, in order. HTTP and WebSocket both use this.
 * It yields pages because the demo never stops: after a few days the full history is
 * too big to hold in memory at once.
 */
export async function* getBallsSince(matchId: string, seq: number): AsyncGenerator<BallJson[]> {
  while (true) {
    // The first page can start anywhere; cut it at the grid so the following ones can be shared
    const end = seq - (seq % PAGE) + PAGE;
    let page = await getPage(matchId, seq);
    if (seq % PAGE !== 0) page = page.filter((ball) => ball.seq <= end);
    if (page.length) yield page;
    if ((page.at(-1)?.seq ?? seq) < end) return;
    seq = end;
  }
}

export async function getLastSeq(matchId: string): Promise<number> {
  const { rows } = await pool.query<{ seq: number }>(
    "select coalesce(max(seq), 0) as seq from balls where match_id = $1",
    [matchId],
  );
  return rows[0]!.seq;
}

/** Balls of one run of the match: the current one unless `cycle` is given. */
export async function getCycleBalls(matchId: string, cycle?: number): Promise<Ball[]> {
  const { rows } = await pool.query<Ball>(
    `select ${BALL_COLUMNS} from balls b
     where b.match_id = $1
       and b.cycle = coalesce($2, (select cycle from balls where match_id = $1 order by seq desc limit 1))
     order by b.seq`,
    [matchId, cycle ?? null],
  );
  return rows;
}

export async function getMatches(): Promise<Match[]> {
  return (await pool.query<Match>("select id, name, teams, status from matches order by id")).rows;
}

export async function getMatch(id: string): Promise<Match | undefined> {
  return (await pool.query<Match>("select id, name, teams, status from matches where id = $1", [id])).rows[0];
}

export async function getLeaderboard(matchId: string): Promise<LeaderboardRow[]> {
  const { rows } = await pool.query<LeaderboardRow>(
    `select u.id as "userId", u.name, coalesce(sum(p.points), 0)::int as points,
            count(p.points)::int as predictions
     from predictions p join users u on u.id = p.user_id
     where p.match_id = $1
     group by u.id order by points desc, predictions, u.id limit 50`,
    [matchId],
  );
  return rows;
}

export async function getRecentChat(matchId: string): Promise<ChatMessage[]> {
  const { rows } = await pool.query<ChatMessage>(
    `select c.id, c.user_id as "userId", u.name, c.text, c.created_at as "createdAt"
     from chat_messages c join users u on u.id = c.user_id
     where c.match_id = $1 order by c.id desc limit 50`,
    [matchId],
  );
  return rows.reverse();
}
