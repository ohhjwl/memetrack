-- Crash reports from visitors' browsers (no third-party service). One row per
-- kind of error (fingerprint), counted; shown in Admin desk > Errors.
-- No user ids or IPs are stored. Rows unseen for 30 days are pruned.
create table if not exists client_errors (
  fingerprint text primary key,
  message text not null,
  stack text not null default '',
  source text not null default '',
  url text not null default '',
  user_agent text not null default '',
  release text not null default '',
  count integer not null default 1,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now()
);

create index if not exists client_errors_last_seen_idx on client_errors (last_seen desc);
