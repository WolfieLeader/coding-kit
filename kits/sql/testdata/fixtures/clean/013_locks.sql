-- A new table may be unlogged, a sequence holds no rows, a prepared statement
-- shows the SQL that EXECUTE runs, and some locks let others read and write.
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
CREATE UNLOGGED TABLE scratch (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, lock text);
ALTER SEQUENCE order_numbers SET LOGGED;
CREATE TRIGGER orders_kept BEFORE TRUNCATE ON orders EXECUTE FUNCTION refuse();
PREPARE close_order AS UPDATE orders SET status = 'closed' WHERE id = $1;
EXECUTE close_order(1);
LOCK TABLE orders IN SHARE UPDATE EXCLUSIVE MODE;
