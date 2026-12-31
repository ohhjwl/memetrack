-- Trade journal: a private note and tags on a paper fill or wallet swap. One row per fill.
-- fill_key is "p:<paper fill id>" or "w:<swap signature>" (fillKey in portfolio-analytics-core.ts).
-- trade is a small snapshot of the trade (coin, side, dollars, P&L), so an entry still counts after
-- the paper book drops old fills and on devices that never had the fill. The browser wrote it, so
-- it is only ever shown back to its owner, never on a board or a public page.
-- edited_at is the browser's clock in ms: the newest edit wins across devices.

create table if not exists trade_journal (
  user_id text not null,
  fill_key text not null,
  tags jsonb not null default '[]'::jsonb,
  note text not null default '',
  trade jsonb,
  edited_at double precision not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, fill_key)
);
