-- New-launch alerts (push / Telegram) and a per-user hourly cap for them.
-- The last scheduler run is kept in alert_state ('last_run') so Settings can
-- show whether the alert checker is actually running.

alter table alert_prefs add column if not exists launch_on boolean not null default false;
alter table alert_prefs add column if not exists launch_min_score integer not null default 60;
alter table alert_prefs add column if not exists launch_min_liq numeric not null default 5000;
alter table alert_prefs add column if not exists launch_venue text not null default 'all';
alter table alert_prefs add column if not exists launch_cap integer not null default 10;

create index if not exists alert_log_user_sent_idx on alert_log (user_id, sent_at);
