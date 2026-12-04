-- Rug warnings: push / Telegram when the dev of a coin you starred or hold
-- (paper) sells or moves coins, its liquidity is drained, or its bundle
-- wallets dump. Read from the live rug watch (safety_checks 'watch:<mint>').
-- On by default for everyone who has alerts on.

alter table alert_prefs add column if not exists rug_on boolean not null default true;
