-- Narrative heat alerts (push / Telegram): tell a user when a theme such as Dogs,
-- AI or Politics heats up past their chosen heat. The last heat of every theme
-- is kept in alert_state ('narr_heat') between alert runs.

alter table alert_prefs add column if not exists narr_on boolean not null default false;
alter table alert_prefs add column if not exists narr_heat integer not null default 70;
alter table alert_prefs add column if not exists narr_window text not null default 'h1';
-- Theme ids to watch; empty = every theme.
alter table alert_prefs add column if not exists narr_themes jsonb not null default '[]'::jsonb;
