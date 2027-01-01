-- VALIDATE CONSTRAINT lets others read and write, and what comes after it
-- holds its lock for no scan. A CHECK on a column of its own is added NOT VALID.
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
ALTER TABLE orders VALIDATE CONSTRAINT orders_account_fk;
ALTER TABLE orders ADD COLUMN discount bigint;
ALTER TABLE orders ADD CONSTRAINT orders_discount_chk CHECK (discount >= 0) NOT VALID;
CREATE TEMPORARY TABLE IF NOT EXISTS picked (id bigint);
TRUNCATE picked;
