-- Invite link visits, for the "Invite friends" funnel (visits -> joined ->
-- active -> upgraded). One row per visitor per code per UTC day, so reloading
-- the link doesn't inflate the count. The visitor is a salted hash of IP +
-- browser; the raw address is never stored.
create table if not exists referral_visits (
  code text not null,
  visitor text not null,
  day date not null default (now() at time zone 'utc')::date,
  created_at timestamptz not null default now(),
  primary key (code, day, visitor)
);
create index if not exists referral_visits_code_idx on referral_visits (code, created_at desc);

-- Visits older than 180 days are not shown anywhere; this keeps the table small
-- when run by hand: delete from referral_visits where day < current_date - 180;
