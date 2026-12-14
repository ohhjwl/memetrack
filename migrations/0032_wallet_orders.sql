-- Watched wallet orders: limit buys, breakout buys, take profits, stop losses and
-- trailing stops on a real Solana wallet. MemeTrack holds no keys, so these never
-- move funds by themselves: the server watches the price (every /api/alerts/run and
-- any open desk), and when an order hits it alerts the owner (push / Telegram) and
-- shows an Approve card on the desk. The owner's wallet signs a normal Jupiter swap
-- (platform fee applies) and the desk reports the signature back here.
--
-- On-chain Jupiter Trigger limit orders (auto-fill, no fee) are not stored here.

create table if not exists wallet_orders (
  id text primary key,
  user_id text not null,
  -- The wallet that has to sign (public address only).
  wallet text not null,
  token_id text not null,
  mint text not null,
  symbol text not null,
  -- 'buy' or 'sell'
  side text not null,
  -- 'limit' (buy below / sell above), 'stop' (sell below / buy above)
  kind text not null,
  above boolean not null,
  trigger_price double precision not null,
  metric text not null default 'price',
  target double precision not null default 0,
  -- Trailing stop: distance in percent and the highest price seen since armed.
  trail_pct double precision,
  peak_price double precision,
  -- Buys: SOL to spend. Sells: share of the wallet's balance when it fires (0-1).
  sol double precision not null default 0,
  fraction double precision not null default 0,
  -- Orders in one group cancel each other when one fills (take profit + stop loss).
  group_id text,
  -- 'ticket', 'copy', 'snipe' or 'device' (moved from this device's old stop list)
  source text not null default 'ticket',
  -- armed, triggered, sending, filled, cancelled, expired, missed, failed
  status text not null default 'armed',
  reason text,
  hit_price double precision,
  hit_at timestamptz,
  prompt_until timestamptz,
  rearms integer not null default 0,
  signature text,
  fill_price double precision,
  filled_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists wallet_orders_live_idx on wallet_orders (status, token_id) where status in ('armed', 'triggered', 'sending');
create index if not exists wallet_orders_user_idx on wallet_orders (user_id, created_at desc);
