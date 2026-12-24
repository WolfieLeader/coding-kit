-- want: all-rows
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
WITH gone AS (DELETE FROM orders RETURNING id)
INSERT INTO old_orders SELECT id FROM gone WHERE id > 1;
