-- Wallet tracker: wallets a user follows, and where the alert run last read
-- each wallet's history, so a buy is announced once.

create table if not exists wallet_follows (
  user_id text not null,
  address text not null,
  label text not null default '',
  alert_buys boolean not null default true,
  min_usd numeric not null default 0,
  created_at timestamptz not null default now(),
  primary key (user_id, address)
);

create index if not exists wallet_follows_address_idx on wallet_follows (address);

create table if not exists wallet_cursors (
  address text primary key,
  last_sig text not null,
  checked_at timestamptz not null default now()
);
