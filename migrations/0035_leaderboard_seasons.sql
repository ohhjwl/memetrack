-- Leaderboard seasons. Each weekly paper-trading contest (0014_contests.sql) is a
-- numbered season. This adds an admin-set prize schedule, the prize place each
-- winner took, and a record of hand-paid rewards (for example SOL) so the admin
-- can see who is owed and mark it sent.

-- Prize places in force from a week on, until a later schedule replaces it.
-- No rows = the standing 14 / 7 / 3 plan days.
create table if not exists season_prizes (
  from_week text not null,          -- Monday of the first week it applies to, YYYY-MM-DD (UTC)
  place integer not null,           -- 1-based, at most 5
  plan_days integer not null default 0,
  reward text not null default '',  -- hand-paid reward shown to traders, '' when none
  updated_at timestamptz not null default now(),
  primary key (from_week, place)
);

-- Prize place (1st, 2nd, ...) on each finished-week result, 0 = no prize.
alter table contest_results add column if not exists place integer not null default 0;
-- Hand-paid reward for that place and its delivery: '' none, owed, sent, void.
alter table contest_results add column if not exists reward text not null default '';
alter table contest_results add column if not exists reward_status text not null default '';
alter table contest_results add column if not exists reward_tx text not null default '';
alter table contest_results add column if not exists reward_at timestamptz;

-- Winners settled before this migration: place from their prize order.
update contest_results r set place = ranked.place
from (
  select week, user_id, row_number() over (partition by week order by prize_days desc, rank asc) as place
  from contest_results where prize_days > 0
) ranked
where r.week = ranked.week and r.user_id = ranked.user_id and r.place = 0;

create index if not exists contest_results_place_idx on contest_results (place, week desc) where place > 0;
create index if not exists contest_results_week_rank_idx on contest_results (week, rank);
