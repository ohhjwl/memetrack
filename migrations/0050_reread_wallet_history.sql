-- Wallet histories read before 2026-12-31 have holes: version 1 transactions were refused, and the
-- first RPC only keeps about a day of history, so a wallet could be marked as fully read too early.
-- Start every scan over. Swaps already saved stay (re-reading them changes nothing) and the missing
-- ones are added the next time the wallet's owner opens the desk.

update wallet_history_scans
set newest_sig = '', oldest_sig = '', done = false, capped = false, tx_seen = 0;
