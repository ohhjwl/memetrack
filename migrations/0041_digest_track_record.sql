-- Daily digest (opt-in) and the public rug-watch track record.
--
-- digest_on / digest_hour: a once-a-day push / Telegram summary of the watchlist, rug flags and the
-- paper book. Off by default (it is a message nobody asked for until they switch it on). digest_hour is
-- the UTC hour it goes out; the desk shows it in the user's own time.
alter table alert_prefs add column if not exists digest_on boolean not null default false;
alter table alert_prefs add column if not exists digest_hour smallint not null default 13;

-- Every rug-watch flag MemeTrack raised (dev sold, dev moved coins, liquidity drained, bundle dumping),
-- with the coin's price / market cap / liquidity at that moment and, a day later, how the coin did.
-- Public, no user ids: it only holds coin data. One row per flag (event_key from the rug watch).
create table if not exists rug_flags (
  event_key text primary key,
  mint text not null,
  symbol text not null default '',
  kind text not null,
  flagged_at timestamptz not null default now(),
  price_at_flag double precision,
  mc_at_flag double precision,
  liq_at_flag double precision,
  -- filled by the settle pass once the flag is a day old
  checked_at timestamptz,
  price_after double precision,
  liq_after double precision,
  -- pending | rugged | dumped | held | unknown
  outcome text not null default 'pending'
);
create index if not exists rug_flags_flagged_idx on rug_flags (flagged_at desc);
create index if not exists rug_flags_open_idx on rug_flags (flagged_at) where checked_at is null;
