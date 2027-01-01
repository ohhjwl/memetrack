-- Trailing stop losses on paper positions: the trigger follows the highest price seen since the
-- order was placed (peak_price) by trail_pct percent. Null on every other order.
alter table paper_orders add column if not exists trail_pct double precision;
alter table paper_orders add column if not exists peak_price double precision;
