-- want: view-security-invoker
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
CREATE VIEW active_orders AS
SELECT id, tenant_id, status
FROM orders
WHERE deleted_at IS NULL;
CREATE VIEW open_orders WITH (security_invoker = off) AS
SELECT id FROM orders WHERE status = 'open';
