-- Server-side alerts: price moves on starred coins, armed price targets, and
-- pump.fun coins close to graduating. Delivered as web push and/or Telegram.

create table if not exists alert_prefs (
  user_id text primary key,
  push_on boolean not null default false,
  tg_on boolean not null default false,
  tg_chat_id text,
  tg_code text,
  watch jsonb not null default '[]'::jsonb,
  move_on boolean not null default true,
  move_pct numeric not null default 15,
  move_window text not null default 'h1',
  grad_on boolean not null default false,
  grad_pct numeric not null default 90,
  grad_scope text not null default 'watch',
  updated_at timestamptz not null default now()
);

create index if not exists alert_prefs_tg_code_idx on alert_prefs (tg_code);

create table if not exists push_subs (
  endpoint text primary key,
  user_id text not null,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

create index if not exists push_subs_user_idx on push_subs (user_id);

create table if not exists alert_targets (
  id text primary key,
  user_id text not null,
  token_id text not null,
  symbol text not null,
  metric text not null default 'price',
  target numeric not null,
  above boolean not null,
  fired_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists alert_targets_user_idx on alert_targets (user_id);

-- One row per alert sent, used for cooldowns and "only once" rules.
create table if not exists alert_log (
  user_id text not null,
  key text not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, key)
);

create table if not exists alert_state (
  key text primary key,
  value text not null
);
