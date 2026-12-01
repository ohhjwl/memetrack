-- Paid plans: a paid grant ends at plan_expires_at. Null means a manual admin
-- grant (no end date), which is how plans worked before payments.
alter table profiles add column if not exists plan_expires_at timestamptz;
alter table profiles add column if not exists plan_source text not null default '';
alter table profiles add column if not exists stripe_customer_id text not null default '';
alter table profiles add column if not exists stripe_subscription_id text not null default '';

-- Every payment that granted time, keyed by its provider reference (Stripe
-- invoice / checkout session id, or Solana transaction signature) so a webhook
-- retry or a double "I paid" click never grants twice.
create table if not exists payments (
  ref text primary key,
  user_id text not null,
  provider text not null,
  plan text not null,
  term text not null,
  amount_usd numeric not null default 0,
  amount_native text not null default '',
  currency text not null default 'usd',
  created_at timestamptz not null default now()
);
create index if not exists payments_user_idx on payments (user_id, created_at desc);

-- SOL / USDC checkouts. The reference is a random public key the payer's
-- transaction must include, which ties an on-chain transfer to one checkout.
create table if not exists crypto_checkouts (
  id text primary key,
  user_id text not null,
  plan text not null,
  term text not null,
  currency text not null,
  amount_raw text not null,
  amount_usd numeric not null,
  recipient text not null,
  reference text not null unique,
  status text not null default 'open',
  signature text not null default '',
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists crypto_checkouts_user_idx on crypto_checkouts (user_id, created_at desc);
