-- Copy trading: follow a Solana wallet or a MemeTrack trader and mirror their
-- buys (and, if asked, their sells) with your own size and limits.
--
-- Paper copies run on the server: /api/alerts/run and an open desk read each
-- source's new trades, and a buy that passes the rule is filled through the
-- normal paper ledger (paper_trades.client_id = 'copy:<copy_trades.id>'), at
-- the server's own DexScreener price. A stop loss / take profit on the rule
-- becomes a paper_orders bracket on the copied amount.
--
-- Wallet copies can't be signed by the server (no keys are ever stored), so a
-- buy that passes the rule becomes a 'pending' copy_trades row: the desk shows
-- it as a one-tap prompt and the user's wallet signs the swap. Prompts expire
-- after a few minutes, because a late copy of a memecoin buy is a bad copy.

create table if not exists copy_rules (
  id text primary key,
  user_id text not null,
  -- 'wallet' (any Solana wallet) or 'trader' (a MemeTrack paper trader)
  source_kind text not null,
  -- Wallet address, or the trader's public board id.
  source_id text not null,
  -- For 'trader': the account the board id belongs to. Never sent to the browser.
  source_user text,
  label text not null default '',
  -- 'paper' (filled by the server) or 'wallet' (one-tap prompt, the wallet signs)
  mode text not null default 'paper',
  enabled boolean not null default true,
  -- 'fixed': amount per copy. 'ratio': ratio % of the source's buy in dollars.
  size_kind text not null default 'fixed',
  -- Paper: dollars. Wallet: SOL.
  amount double precision not null default 0,
  ratio double precision not null default 0,
  max_per_trade double precision not null default 0,
  daily_cap double precision not null default 0,
  max_open integer not null default 0,
  min_source_usd double precision not null default 0,
  min_liquidity double precision not null default 0,
  min_mcap double precision not null default 0,
  max_mcap double precision not null default 0,
  stop_loss_pct double precision not null default 0,
  take_profit_pct double precision not null default 0,
  copy_sells boolean not null default true,
  once_per_coin boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, source_kind, source_id, mode)
);

create index if not exists copy_rules_source_idx on copy_rules (source_kind, source_id) where enabled = true;

-- Every copy decision: filled, skipped (with the reason), or a wallet prompt.
create table if not exists copy_trades (
  id text primary key,
  rule_id text not null,
  user_id text not null,
  -- The source trade: a transaction signature, or 'pt:<paper_trades.id>'.
  source_ref text not null,
  side text not null,
  token_id text not null,
  chain text not null,
  address text not null,
  symbol text not null,
  mode text not null,
  -- paper: filled | skipped | failed. wallet: pending | sent | skipped | dismissed | expired | failed
  status text not null,
  reason text,
  source_usd double precision not null default 0,
  -- Share of their position they sold (sells), 0 to 1.
  source_fraction double precision not null default 0,
  usd double precision not null default 0,
  sol double precision not null default 0,
  fill_price double precision,
  fill_qty double precision,
  fill_pnl double precision,
  signature text,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (rule_id, source_ref, side)
);

create index if not exists copy_trades_user_idx on copy_trades (user_id, created_at desc);
create index if not exists copy_trades_pending_idx on copy_trades (user_id, status) where status = 'pending';

-- Where the copy run last read each source, so a trade is copied once and
-- turning a rule on never replays the source's past.
create table if not exists copy_cursors (
  source_kind text not null,
  source_id text not null,
  last_ref text not null default '',
  checked_at timestamptz not null default now(),
  primary key (source_kind, source_id)
);
