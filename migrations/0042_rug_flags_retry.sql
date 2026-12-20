-- Track record: remember when a flag's day-after check last failed (coin not found on DexScreener), so the
-- grading pass rotates through open flags instead of re-trying the same oldest 40 every run.
alter table rug_flags add column if not exists tried_at timestamptz;
