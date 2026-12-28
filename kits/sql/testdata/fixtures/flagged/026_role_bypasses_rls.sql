-- want: ban-alter-role-options, role-bypasses-rls
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
CREATE ROLE reports LOGIN BYPASSRLS;
ALTER ROLE app_user WITH BYPASSRLS;
