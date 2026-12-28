-- want: open-rls-policy
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
CREATE POLICY every_row ON orders USING (true);
CREATE POLICY any_change ON orders FOR UPDATE TO PUBLIC USING (tenant_id = 1) WITH CHECK (true);
