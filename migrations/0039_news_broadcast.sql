-- MemeTrack news: rare announcements the admin sends by push / Telegram to
-- people who turned alerts on (Admin desk "Announce"). Opt out in Settings >
-- Alerts "MemeTrack news". Each send is claimed per user in alert_log
-- ('news:<id>'), so a resumed send never doubles.

alter table alert_prefs add column if not exists news_on boolean not null default true;
