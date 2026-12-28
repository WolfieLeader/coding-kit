-- Statements that read like the ones the privilege checks report: a role that
-- row-level security binds, a grant on the schema named public, a policy that
-- opens every row to readers or to one role, and a function that runs as its
-- caller.
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
CREATE ROLE reports LOGIN NOSUPERUSER NOBYPASSRLS;
GRANT USAGE ON SCHEMA public TO app_user;
GRANT TRUNCATE ON orders TO migrator;
CREATE POLICY every_product ON products FOR SELECT TO PUBLIC USING (true);
CREATE POLICY every_order ON orders TO migrator USING (true) WITH CHECK (true);
CREATE FUNCTION total(price bigint) RETURNS bigint LANGUAGE sql SECURITY INVOKER AS $$ SELECT price $$;
CREATE FUNCTION newest() RETURNS bigint LANGUAGE sql SECURITY DEFINER SET search_path = shop, pg_temp AS $$ SELECT 1 $$;
COMMENT ON TABLE orders IS 'GRANT ALL TO PUBLIC; TRUNCATE orders; LOCK TABLE orders;';
