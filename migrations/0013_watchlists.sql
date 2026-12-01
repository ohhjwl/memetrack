-- Starred coins (the desk Watchlist), saved to the account so they follow the
-- user across devices. `ids` is an ordered array of "chain:address" strings.
-- `version` goes up on every write so two devices editing at once never lose
-- each other's changes (the server retries on a version clash).

create table if not exists watchlists (
  user_id text primary key,
  ids jsonb not null default '[]'::jsonb,
  version integer not null default 0,
  updated_at timestamptz not null default now()
);

-- Before this table, the alerts card mirrored each browser's stars into
-- alert_prefs.watch. Carry that over so nobody's starred list starts empty.
insert into watchlists (user_id, ids)
select user_id, watch from alert_prefs
where jsonb_typeof(watch) = 'array' and jsonb_array_length(watch) > 0
on conflict (user_id) do nothing;
