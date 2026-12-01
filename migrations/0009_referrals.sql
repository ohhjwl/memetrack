-- Referral program. Every account gets a short invite code (made the first
-- time they open the Referrals card). A friend who signs up through the link
-- is tied to that code once, and the inviter earns plan time when the friend
-- joins and again when the friend first pays.

alter table profiles add column if not exists ref_code text;
create unique index if not exists profiles_ref_code_idx on profiles (ref_code) where ref_code is not null;

-- One row per invited account. referee_id is the primary key, so an account
-- can only ever be claimed by one inviter, once.
create table if not exists referrals (
  referee_id text primary key,
  referrer_id text not null,
  code text not null,
  ip_hash text not null default '',
  -- What happened to the signup reward: rewarded, capped, same_device, banned
  signup_status text not null default '',
  upgraded_at timestamptz,
  upgrade_ref text not null default '',
  upgrade_usd numeric not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists referrals_referrer_idx on referrals (referrer_id, created_at desc);

-- Every reward handed out. The id is "<kind>:<referee_id>", so each friend can
-- earn their inviter at most one signup reward and one upgrade reward, even if
-- a webhook or a payment check runs twice.
create table if not exists referral_rewards (
  id text primary key,
  referrer_id text not null,
  referee_id text not null,
  kind text not null,
  plan text not null default '',
  days integer not null default 0,
  credit_usd numeric not null default 0,
  -- "days" (added plan time), "credit" (Stripe balance off the next invoice),
  -- or "none" (inviter already has unlimited access).
  applied_as text not null default 'days',
  reversed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists referral_rewards_referrer_idx on referral_rewards (referrer_id, created_at desc);
