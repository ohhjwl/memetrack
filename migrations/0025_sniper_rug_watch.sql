-- Live rug watch filters for the launch sniper.
--
-- live_watch: wait for the live rug watch (src/lib/rug-watch*.ts) and skip a
-- launch whose deployer is selling or moving coins, or whose bundle or sniper
-- wallets are dumping. Existing rules keep their old behaviour (off); new
-- rules from the desk start with it on.
-- max_insider_pct: skip when the deployer, bundle and snipers together still
-- hold more than this % of supply. 0 = off.
--
-- The watch itself needs no table: it is kept in safety_checks under
-- 'watch:<mint>' with the launch scans.

alter table sniper_rules add column if not exists live_watch boolean not null default false;
alter table sniper_rules add column if not exists max_insider_pct double precision not null default 0;
