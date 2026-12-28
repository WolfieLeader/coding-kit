-- want: unread-sql
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
DO $$ BEGIN EXECUTE 'ALTER TABLE orders DISABLE ROW LEVEL SECURITY'; END $$;
CREATE RULE keep AS ON DELETE TO orders DO INSTEAD NOTHING;
CREATE MATERIALIZED VIEW daily_orders AS SELECT count(*) AS n FROM orders;
