import { TEAMS } from "../simulator/script.js";
import { transaction } from "./pool.js";

const SCHEMA = `
create table if not exists users (
  id            int generated always as identity primary key,
  email         text not null unique check (email = lower(email)),
  password_hash text not null,
  name          text not null,
  role          text not null default 'fan' check (role in ('fan', 'admin')),
  created_at    timestamptz not null default now()
);

create table if not exists matches (
  id     text primary key,
  name   text not null,
  teams  text[] not null,
  status text not null
);

create table if not exists balls (
  match_id     text not null references matches (id),
  seq          int not null,
  cycle        int not null,
  innings      int not null,
  over         int not null,
  ball         int not null,
  batter       text not null,
  bowler       text not null,
  runs_off_bat int not null,
  extras       int not null,
  extra_type   text check (extra_type in ('wide', 'noball')),
  wicket       text,
  script_index int not null,
  created_at   timestamptz not null default clock_timestamp(),
  primary key (match_id, seq)
);
create index if not exists balls_by_over on balls (match_id, cycle, innings, over);

create table if not exists predictions (
  user_id    int not null references users (id),
  match_id   text not null references matches (id),
  cycle      int not null,
  innings    int not null,
  over       int not null,
  bucket     text not null check (bucket in ('0-5', '6-10', '11+')),
  points     int,
  created_at timestamptz not null default clock_timestamp(),
  primary key (user_id, match_id, cycle, innings, over)
);
create index if not exists predictions_by_over on predictions (match_id, cycle, innings, over);

create table if not exists chat_messages (
  id         int generated always as identity primary key,
  match_id   text not null references matches (id),
  user_id    int not null references users (id),
  text       text not null,
  created_at timestamptz not null default now()
);
create index if not exists chat_by_match on chat_messages (match_id, id);

create table if not exists commentary_cache (
  match_id     text not null references matches (id),
  script_index int not null,
  text         text not null,
  source       text not null check (source in ('ai', 'template')),
  primary key (match_id, script_index)
);

create table if not exists innings_summaries (
  match_id    text not null references matches (id),
  innings     int not null,
  highlights  text[] not null check (cardinality(highlights) = 3),
  source      text not null check (source in ('ai', 'template')),
  finished_at timestamptz not null default clock_timestamp(),
  primary key (match_id, innings)
);

create table if not exists push_subscriptions (
  endpoint   text primary key,
  match_id   text not null references matches (id),
  user_id    int not null references users (id),
  p256dh     text not null,
  auth       text not null,
  expires_at timestamptz not null
);
`;

/** Safe to run on every start. The lock stops two servers creating tables at the same time. */
export function migrate(): Promise<void> {
  return transaction(async (db) => {
    await db.query("select pg_advisory_xact_lock(7001)");
    await db.query(SCHEMA);
    await db.query(
      `insert into matches (id, name, teams, status) values ('demo', $1, $2, 'live')
       on conflict (id) do nothing`,
      [TEAMS.join(" vs "), TEAMS],
    );
  });
}
