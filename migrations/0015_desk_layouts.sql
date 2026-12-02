-- The trading desk layout (which panels show, columns, widths and heights),
-- saved to the account so it follows the user across computers. One row per
-- user; `layout` is the JSON written by src/lib/desk-layout.ts.

create table if not exists desk_layouts (
  user_id text primary key,
  layout jsonb not null,
  updated_at timestamptz not null default now()
);
