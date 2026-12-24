-- Each change says which rows it means, and one that inserts has none to name.
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
UPDATE orders SET status = 'open' WHERE status IS NULL;
DELETE FROM old_orders WHERE true;
WITH gone AS (DELETE FROM orders WHERE id < 10 RETURNING id)
INSERT INTO old_orders SELECT id FROM gone;
INSERT INTO statuses (id, name) VALUES (1, 'open') ON CONFLICT (id) DO UPDATE SET name = excluded.name;
MERGE INTO orders USING old_orders ON orders.id = old_orders.id WHEN MATCHED THEN DELETE;
DO $$
DECLARE last bigint;
BEGIN
	UPDATE orders SET status = 'closed' WHERE id = 1 RETURNING id INTO last;
END $$;
