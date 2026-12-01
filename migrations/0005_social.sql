alter table profiles add column if not exists avatar text not null default '';
alter table profiles add column if not exists location text not null default '';
alter table profiles add column if not exists display_name text not null default '';

create table if not exists follows (
  follower_id text not null,
  following_id text not null,
  created_at timestamptz not null default now(),
  primary key (follower_id, following_id)
);

create index if not exists follows_following_idx on follows (following_id);
