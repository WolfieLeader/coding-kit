-- The form that needs no PostgreSQL 18: a CHECK added NOT VALID, then
-- validated, lets SET NOT NULL skip its scan. The CHECK stays: dropping it is
-- a ban-drop-constraint finding.
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
ALTER TABLE accounts ADD CONSTRAINT accounts_name_nn CHECK (name IS NOT NULL) NOT VALID;
