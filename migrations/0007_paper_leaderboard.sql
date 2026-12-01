-- Server-side paper trading ledger for the trader leaderboard.
-- The browser keeps its own paper book for the UI; every paper fill is also sent
-- here and re-priced by the server from DexScreener, so leaderboard numbers can't
-- be edited from the browser.

alter table profiles add column if not exists leaderboard_hidden boolean not null default false;

create table if not exists paper_accounts (
  user_id text primary key,
  cash double precision not null default 10000,
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists paper_positions (
  user_id text not null,
  token_id text not null,
  chain text not null,
  address text not null,
  symbol text not null,
  qty double precision not null,
  cost double precision not null,
  last_price double precision not null default 0,
  primary key (user_id, token_id)
);

create table if not exists paper_trades (
  id bigserial primary key,
  user_id text not null,
  client_id text not null,
  side text not null,
  token_id text not null,
  chain text not null,
  address text not null,
  symbol text not null,
  price double precision not null,
  qty double precision not null,
  usd double precision not null,
  pnl double precision not null default 0,
  source text not null default 'quick',
  created_at timestamptz not null default now(),
  unique (user_id, client_id)
);

create index if not exists paper_trades_user_time_idx on paper_trades (user_id, created_at desc);
create index if not exists paper_trades_time_idx on paper_trades (created_at desc);
