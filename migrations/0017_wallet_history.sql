-- Full on-chain swap history of the wallets members save, for wallet P&L
-- (calendar, Portfolio, chart entry). Public chain data keyed by address only:
-- no user id is stored here. Which members may start a scan is checked
-- against saved_wallets.

create table if not exists wallet_history_scans (
  address text primary key,
  -- newest signature read; forward catch-up reads everything after it
  newest_sig text not null default '',
  -- oldest signature read so far while walking back through history
  oldest_sig text not null default '',
  -- reached the start of the wallet's history (or the transaction cap)
  done boolean not null default false,
  capped boolean not null default false,
  tx_seen integer not null default 0,
  swaps integer not null default 0,
  lease_until timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists wallet_swaps (
  address text not null,
  signature text not null,
  time_ms bigint not null,
  side text not null,
  mint text not null,
  qty double precision not null,
  sol double precision not null default 0,
  stable double precision not null default 0,
  symbol text not null default '',
  primary key (address, signature)
);

create index if not exists wallet_swaps_time_idx on wallet_swaps (address, time_ms desc);

-- Daily SOL/USD (UTC day), so old swaps are valued at the SOL price of their day.
create table if not exists sol_daily_prices (
  day text primary key,
  usd double precision not null
);
