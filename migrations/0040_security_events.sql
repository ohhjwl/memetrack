-- Account security log (2026-12-17): sign-ins, failed sign-ins on a real account, password and
-- 2FA changes, shown to the owner in Settings > Account > Security ("Recent activity").
-- Written by the Better Auth hooks in src/lib/auth/server.ts (src/lib/auth/security-events.server.ts).
-- Only the last 90 days are kept. The address is stored as sent by the platform, only ever shown
-- back to the account owner.

create table if not exists security_events (
  id bigserial primary key,
  user_id text not null,
  kind text not null,
  ip text not null default '',
  user_agent text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists security_events_user_idx on security_events (user_id, created_at desc);

-- Reasons a rescan of a saved wallet's history is refused too often use safety_checks
-- (key rescan:<address>), which already exists, so nothing else is needed here.
