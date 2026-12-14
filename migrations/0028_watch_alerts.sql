-- Per-coin watchlist alerts: each starred coin can have its own move % and
-- window, a volume-spike alert, or be muted. Sent by /api/alerts/run through
-- the same push / Telegram delivery as the other alerts. Only starred coins
-- (watchlists.ids) are checked; a rule on an unstarred coin waits until it is
-- starred again.

create table if not exists watch_alerts (
  user_id text not null,
  token_id text not null,
  symbol text not null default '?',
  move_on boolean not null default true,
  move_pct numeric not null default 15,
  move_window text not null default 'h1',
  vol_on boolean not null default true,
  vol_mult numeric not null default 3,
  vol_window text not null default 'h1',
  vol_min numeric not null default 5000,
  muted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, token_id)
);
