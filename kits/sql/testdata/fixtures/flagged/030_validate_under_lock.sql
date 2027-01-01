-- want: validate-under-lock
-- The scan runs while users, and then orders too, is locked for all others.
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
ALTER TABLE users ADD COLUMN note text;
ALTER TABLE orders VALIDATE CONSTRAINT orders_account_fk;
