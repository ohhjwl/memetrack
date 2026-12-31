-- Recurring buys: a coin, an amount and a schedule.
--
-- Paper plans fill on the server through the paper ledger. Wallet plans never move
-- funds by themselves (MemeTrack holds no keys): when a buy is due the owner gets an
-- alert and an Approve card, and their wallet signs a normal Jupiter swap.

create table if not exists recurring_buys (
  id text primary key,
  user_id text not null,
  -- 'paper' or 'wallet'
  mode text not null,
  -- Wallet plans: the wallet that has to sign (public address only).
  wallet text,
  token_id text not null,
  chain text not null,
  address text not null,
  symbol text not null,
  -- Paper: dollars per buy. Wallet: SOL per buy.
  usd double precision not null default 0,
  sol double precision not null default 0,
  -- '4h', 'day', 'week', '2weeks', 'month'
  every text not null,
  -- The first buy; later ones keep its local time of day (tz is an IANA name).
  start_at timestamptz not null,
  tz text not null default 'UTC',
  next_at timestamptz not null,
  -- Stop after this many completed buys (null = until stopped).
  max_buys integer,
  -- active, paused, done, deleted
  status text not null default 'active',
  reason text,
  -- Misses before this don't count toward the automatic pause.
  resumed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists recurring_buys_due_idx on recurring_buys (next_at) where status = 'active';
create index if not exists recurring_buys_user_idx on recurring_buys (user_id, created_at desc);

create table if not exists recurring_buy_runs (
  id text primary key,
  plan_id text not null references recurring_buys (id) on delete cascade,
  user_id text not null,
  mode text not null,
  due_at timestamptz not null,
  -- filling (paper), due (waiting for approval), sending, filled, missed, skipped, failed,
  -- unsure (the wallet was asked, but the desk never reported back)
  status text not null,
  prompt_until timestamptz,
  price double precision,
  usd double precision,
  signature text,
  reason text,
  filled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- One buy per scheduled time, however many runs overlap.
  unique (plan_id, due_at)
);

create index if not exists recurring_buy_runs_live_idx on recurring_buy_runs (status) where status in ('filling', 'due', 'sending');
create index if not exists recurring_buy_runs_user_idx on recurring_buy_runs (user_id, created_at desc);
