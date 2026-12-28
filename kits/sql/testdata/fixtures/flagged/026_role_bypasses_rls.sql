-- want: role-bypasses-rls
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
CREATE ROLE reports LOGIN BYPASSRLS;
CREATE USER helper WITH LOGIN SUPERUSER;
