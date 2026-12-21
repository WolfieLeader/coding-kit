-- want: transaction
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
CREATE INDEX CONCURRENTLY orders_ref_idx ON orders (ref);
VACUUM orders;
