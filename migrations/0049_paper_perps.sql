-- Paper perps (Pro Mode): leveraged long / short practice with its own $10,000.
--
-- `book` holds the free cash, open positions and resting orders as one document. Every
-- change goes through `rev` (compare and set), so an open desk and the scheduler can't
-- both settle the same position. Nothing here touches the paper ledger, the leaderboard
-- or contests, and no real money or wallet is involved.

create table if not exists perp_accounts (
  user_id text primary key,
  book jsonb not null,
  rev integer not null default 0,
  -- Has an open position or a resting order, so the scheduler has to look at it.
  live boolean not null default false,
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists perp_accounts_live_idx on perp_accounts (updated_at) where live;

create table if not exists perp_fills (
  id text primary key,
  user_id text not null,
  coin text not null,
  -- The position's side: 'long' or 'short'.
  side text not null,
  -- open, close, limit, tp, sl, liq, delisted, cancelled
  kind text not null,
  size double precision not null default 0,
  price double precision not null default 0,
  fee double precision not null default 0,
  -- What the closed part made after opening fee, funding and closing fee. Null for opens.
  pnl double precision,
  at timestamptz not null
);

create index if not exists perp_fills_user_idx on perp_fills (user_id, at desc);
