-- Wallets a member saved on the site (Wallets dialog in the desk header).
-- Public addresses and a name only. Private keys and seed phrases are never sent
-- to the server: the browser refuses them before anything is saved.

create table if not exists saved_wallets (
  user_id text not null,
  address text not null,
  label text not null default 'Wallet',
  source text not null default 'paste',
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, address)
);

create index if not exists saved_wallets_user_idx on saved_wallets (user_id, position);
