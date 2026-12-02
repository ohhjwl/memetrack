-- Launch forensics shared by every visitor (src/lib/launch-check.server.ts).
--   launch:<mint>      bundle and sniper wallets read from the coin's first trades (kept for good once done)
--   dev:<wallet>       how the deployer's earlier coins ended (refreshed every few hours)
-- Public chain data only, no user data.

create table if not exists safety_checks (
  key text primary key,
  data jsonb not null,
  checked_at timestamptz not null default now()
);
