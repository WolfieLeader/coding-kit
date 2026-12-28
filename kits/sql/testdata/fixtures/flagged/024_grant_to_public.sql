-- want: grant-to-public
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
GRANT SELECT ON orders TO PUBLIC;
GRANT EXECUTE ON FUNCTION total(bigint) TO app_user, public;
GRANT USAGE ON SCHEMA shop TO PUBLIC;
