-- Coins people make on MemeTrack.
--
-- paper_coins: pretend coins that exist only here. Price comes from a pump.fun-style bonding curve
-- (v_usd x v_tokens stays constant), moved by real paper trades from MemeTrack accounts. They never
-- touch paper_trades / contests, so nobody can climb the leaderboard by trading a coin they made.
-- creator_id / owner_id are not called user_id on purpose: account deletion wipes every user_id row,
-- and a coin other people hold (or a real coin whose on-chain link points here) has to outlive its
-- maker's account. Deletion blanks the id instead (src/lib/account-data.ts).
create table if not exists paper_coins (
  id text primary key,
  creator_id text not null default '',
  name text not null,
  symbol text not null,
  description text not null default '',
  -- base64 data URL, checked by isSafeAvatar; served by /api/ci/<id>
  image text not null default '',
  website text not null default '',
  x_url text not null default '',
  telegram text not null default '',
  supply double precision not null,
  v_usd double precision not null,
  v_tokens double precision not null,
  start_price double precision not null,
  created_at timestamptz not null default now(),
  graduated_at timestamptz,
  removed_at timestamptz
);
create index if not exists paper_coins_created_idx on paper_coins (created_at desc) where removed_at is null;
create index if not exists paper_coins_creator_idx on paper_coins (creator_id, created_at desc);

create table if not exists paper_coin_trades (
  id bigserial primary key,
  coin_id text not null references paper_coins (id) on delete cascade,
  user_id text not null,
  client_id text not null,
  side text not null,
  price double precision not null default 0,
  -- curve price right after this trade (what the chart draws)
  price_after double precision not null default 0,
  qty double precision not null default 0,
  usd double precision not null default 0,
  pnl double precision not null default 0,
  created_at timestamptz not null default now(),
  unique (user_id, client_id)
);
create index if not exists paper_coin_trades_coin_idx on paper_coin_trades (coin_id, created_at desc);

create table if not exists paper_coin_positions (
  coin_id text not null references paper_coins (id) on delete cascade,
  user_id text not null,
  qty double precision not null,
  cost double precision not null,
  primary key (coin_id, user_id)
);
create index if not exists paper_coin_positions_user_idx on paper_coin_positions (user_id);

-- How much paper money an account can still put into made coins. Kept on the server so a script
-- can't pump a coin with money it doesn't have.
create table if not exists paper_coin_wallets (
  user_id text primary key,
  cash double precision not null default 10000
);

-- Real pump.fun launches: the name, picture and links the coin's on-chain metadata link points to
-- (/api/cm/<id>), plus what the owner's browser reported back. Never any key.
create table if not exists coin_launches (
  id text primary key,
  owner_id text not null default '',
  name text not null,
  symbol text not null,
  description text not null default '',
  image text not null default '',
  website text not null default '',
  x_url text not null default '',
  telegram text not null default '',
  wallet text not null default '',
  mint text not null default '',
  signature text not null default '',
  status text not null default 'draft',
  created_at timestamptz not null default now()
);
create index if not exists coin_launches_owner_idx on coin_launches (owner_id, created_at desc);
