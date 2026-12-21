-- Views that check the caller's permissions and row-level security, and a
-- materialized view, which has no security_invoker option.
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
CREATE VIEW active_orders WITH (security_invoker = true) AS
SELECT id FROM orders WHERE deleted_at IS NULL;
CREATE OR REPLACE VIEW open_orders WITH (security_invoker = on) AS
SELECT id FROM orders WHERE status = 'open';
CREATE VIEW paid_orders WITH (security_invoker) AS
SELECT id FROM orders WHERE status = 'paid';
CREATE MATERIALIZED VIEW daily_orders AS
SELECT count(*) AS n FROM orders;
