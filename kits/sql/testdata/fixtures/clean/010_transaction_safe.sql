-- Statements that read like the ones a transaction refuses, but run in one.
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
REFRESH MATERIALIZED VIEW CONCURRENTLY daily_orders;
COMMENT ON INDEX orders_ref_idx IS 'built CONCURRENTLY, VACUUM FULL';
