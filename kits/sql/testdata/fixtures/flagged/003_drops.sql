-- want: ban-drop-domain, ban-drop-extension, ban-drop-function, ban-drop-policy, ban-drop-schema, ban-drop-sequence, ban-drop-table, ban-drop-trigger, ban-drop-type, ban-drop-view, ban-truncate-cascade, truncate
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
DROP DOMAIN cents;
DROP EXTENSION citext;
DROP FUNCTION total(bigint);
DROP POLICY own_rows ON orders;
DROP SCHEMA reports;
DROP SEQUENCE order_numbers;
DROP TABLE archive;
DROP TRIGGER orders_touch ON orders;
DROP TYPE mood;
DROP VIEW active_orders;
TRUNCATE orders CASCADE;
