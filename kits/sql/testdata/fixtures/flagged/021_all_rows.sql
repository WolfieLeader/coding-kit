-- want: all-rows
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
UPDATE orders SET status = (SELECT name FROM statuses WHERE id = 1);
