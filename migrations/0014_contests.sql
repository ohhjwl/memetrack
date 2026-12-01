-- Weekly paper-trading contests. Every week (Monday 00:00 UTC to the next
-- Monday) each trader gets a fresh $10,000 contest book. Paper fills that the
-- server ledger accepts are mirrored into the current week's book at the same
-- server price, so the contest can't be edited from the browser either.
-- Positions bought before the week started don't count.

create table if not exists contest_accounts (
  week text not null,             -- Monday of the week, YYYY-MM-DD (UTC)
  user_id text not null,
  cash double precision not null default 10000,
  trades integer not null default 0,
  sells integer not null default 0,
  wins integer not null default 0,
  realized double precision not null default 0,
  updated_at timestamptz not null default now(),
  primary key (week, user_id)
);

create table if not exists contest_positions (
  week text not null,
  user_id text not null,
  token_id text not null,
  qty double precision not null,
  cost double precision not null,
  last_price double precision not null default 0,
  primary key (week, user_id, token_id)
);

-- One row per finished week. Inserting it is the settlement lock, so two
-- servers settling at once can't both hand out prizes.
create table if not exists contest_weeks (
  week text primary key,
  entrants integer not null default 0,
  settled_at timestamptz not null default now()
);

-- Final standings kept as history: the top finishers plus everyone who won a prize.
create table if not exists contest_results (
  week text not null,
  user_id text not null,
  rank integer not null,
  pnl double precision not null,
  return_pct double precision not null,
  trades integer not null default 0,
  sells integer not null default 0,
  wins integer not null default 0,
  prize_days integer not null default 0,
  -- '' until the prize is handed out, then days / credit / none (already has open access)
  applied_as text not null default '',
  primary key (week, user_id)
);
create index if not exists contest_results_user_idx on contest_results (user_id, week desc);
