-- In-app feedback (Settings > Account "Send feedback"), read in the admin
-- desk's Feedback tab. There is no support email, so this is the inbox.

create table if not exists feedback (
  id bigserial primary key,
  user_id text not null,
  kind text not null,
  message text not null,
  page text,
  release text,
  agent text,
  status text not null default 'new',
  created_at timestamptz not null default now()
);

create index if not exists feedback_status_idx on feedback (status, created_at desc);
create index if not exists feedback_user_idx on feedback (user_id, created_at desc);
