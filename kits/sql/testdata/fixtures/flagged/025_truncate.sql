-- want: truncate
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
TRUNCATE TABLE ONLY orders, old_orders RESTART IDENTITY;
