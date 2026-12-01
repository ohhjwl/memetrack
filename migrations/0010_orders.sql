-- Paper trading orders: limit buys, breakout buys, take-profit / limit sells and
-- stop-losses. They live on the server so they keep working with the desk closed:
-- /api/alerts/run checks them every run, and an open desk checks its own every
-- few seconds. A fill goes through the same paper ledger as a normal paper trade
-- (paper_trades.client_id = 'ord:<order id>'), priced by the server, never the browser.
--
-- Real wallet limit orders are not stored here. They are on-chain Jupiter
-- Trigger orders that only the wallet owner can create or cancel.

create table if not exists paper_orders (
  id text primary key,
  user_id text not null,
  token_id text not null,
  chain text not null,
  address text not null,
  symbol text not null,
  -- 'buy' or 'sell'
  side text not null,
  -- 'limit' (buy below / sell above), 'stop' (sell below / buy above)
  kind text not null,
  -- true: fires when price >= trigger_price, false: when price <= trigger_price
  above boolean not null,
  trigger_price double precision not null,
  -- What the trader typed, kept for display: 'price' or 'mcap', and that number.
  metric text not null default 'price',
  target double precision not null,
  -- Buys: dollars to spend. Sells: the share of the bag picked when placing (0-1)
  -- and the token amount that share was then; that amount is what gets sold.
  usd double precision not null default 0,
  fraction double precision not null default 0,
  qty double precision not null default 0,
  -- Orders in the same group cancel each other when one fills (take-profit + stop-loss bracket).
  group_id text,
  status text not null default 'open',
  reason text,
  fill_price double precision,
  fill_qty double precision,
  fill_usd double precision,
  fill_pnl double precision,
  filled_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists paper_orders_open_idx on paper_orders (status, token_id) where status = 'open';
create index if not exists paper_orders_user_idx on paper_orders (user_id, created_at desc);
