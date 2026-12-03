-- Launch sniper: auto-buy brand-new Solana launches that pass your safety
-- filters, with a hard daily spend cap.
--
-- Paper snipes are filled on the server through the normal paper ledger
-- (paper_trades.client_id = 'snipe:<sniper_buys.id>', source 'snipe') at the
-- server's own price, by /api/alerts/run and by an open desk. A stop loss /
-- take profit on the rule becomes a paper_orders bracket on the bought amount
-- (group id = the snipe id).
--
-- Wallet snipes can't be signed by the server (no keys are ever stored), so a
-- launch that passes becomes a 'pending' sniper_buys row: the desk shows it as
-- a one-tap prompt and the user's wallet signs the swap. Prompts expire fast,
-- because a late snipe is not a snipe.
--
-- Numbered 0024 so it can't collide with other features built at the same time.

create table if not exists sniper_rules (
  id text primary key,
  user_id text not null,
  label text not null default '',
  -- 'paper' (filled by the server) or 'wallet' (one-tap prompt, the wallet signs)
  mode text not null default 'paper',
  enabled boolean not null default true,
  -- Per buy. Paper: dollars. Wallet: SOL.
  amount double precision not null,
  -- Hard cap on everything this rule spends per UTC day (same unit). Never 0.
  daily_cap double precision not null,
  max_per_hour integer not null default 3,
  max_open integer not null default 5,
  -- Safety score floor (0 to 100) and whether the launch check (bundles,
  -- snipers, deployer history) must have run and come back clean.
  min_score integer not null default 60,
  deep_check boolean not null default true,
  min_liquidity double precision not null default 5000,
  min_mcap double precision not null default 0,
  max_mcap double precision not null default 0,
  -- Only coins younger than this many minutes.
  max_age_min integer not null default 10,
  -- 'all' | 'pump' | 'dex'
  venue text not null default 'all',
  -- Buys in the last 5 minutes, a cheap "anyone else here?" check.
  min_buys5 integer not null default 0,
  stop_loss_pct double precision not null default 0,
  take_profit_pct double precision not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists sniper_rules_user_idx on sniper_rules (user_id);
create index if not exists sniper_rules_on_idx on sniper_rules (enabled) where enabled = true;

-- Every snipe decision: bought, skipped (with the reason), or a wallet prompt.
-- One row per rule and coin, ever: a rule never buys the same launch twice.
create table if not exists sniper_buys (
  id text primary key,
  rule_id text not null,
  user_id text not null,
  token_id text not null,
  chain text not null,
  address text not null,
  symbol text not null,
  mode text not null,
  -- paper: filled | skipped | failed. wallet: pending | sent | skipped | dismissed | expired | failed
  status text not null,
  reason text,
  score integer,
  market_cap double precision not null default 0,
  liquidity double precision not null default 0,
  usd double precision not null default 0,
  sol double precision not null default 0,
  fill_price double precision,
  fill_qty double precision,
  signature text,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (rule_id, address)
);

create index if not exists sniper_buys_user_idx on sniper_buys (user_id, created_at desc);
create index if not exists sniper_buys_rule_day_idx on sniper_buys (rule_id, created_at);
create index if not exists sniper_buys_pending_idx on sniper_buys (user_id, status) where status = 'pending';
