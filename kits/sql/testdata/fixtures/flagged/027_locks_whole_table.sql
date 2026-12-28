-- want: locks-whole-table
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
LOCK TABLE orders IN ACCESS EXCLUSIVE MODE;
ALTER TABLE orders SET UNLOGGED;
ALTER TABLE orders SET LOGGED;
LOCK TABLE orders IN SHARE MODE;
LOCK orders;
