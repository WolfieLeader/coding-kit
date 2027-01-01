package sql

import (
	"bytes"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// postgresImages are the PostgreSQL releases the templates run on, pinned by
// the digest of the image index (docker buildx imagetools inspect, 2026-12-15).
var postgresImages = map[string]string{
	"18": "postgres:18.7-alpine@sha256:8b91ad9fee480dd9c050dd82285299bd6922db2a7cf19afb00fdb936ec561ce5",
	"19": "postgres:19.0-alpine@sha256:6b82e2d3451fb17269ec8993e3aaad8e02f8d729c8c207a0a3cb83a3e938b6b8",
}

// templateSchema is a project the templates pass on: a runtime role that
// reads and writes the rows of a table another role owns, with a timeout for
// this database that wins over the one for all of them, and an index for its
// query. The policies of billing.notices let everyone read, limit nothing, or
// open the rows to a role that the runtime role is not in. The runtime role makes no temporary objects, and two roles that are
// no superuser run the posture test: migrator, which makes roles, and auditor,
// which makes nothing. An extension's views, a NOT ENFORCED constraint and a
// large object of the runtime role's are no finding.
const templateSchema = `
CREATE ROLE owner NOLOGIN;
CREATE ROLE migrator LOGIN CREATEROLE;
CREATE ROLE auditor LOGIN;
REVOKE TEMPORARY ON DATABASE app FROM PUBLIC;
GRANT CREATE, TEMPORARY ON DATABASE app TO migrator;
GRANT TEMPORARY ON DATABASE app TO auditor;
CREATE EXTENSION pg_stat_statements;
CREATE ROLE app LOGIN;
ALTER ROLE app SET TimeZone = 'UTC';
ALTER ROLE app SET statement_timeout = 0;
ALTER ROLE app IN DATABASE app SET statement_timeout = '5s';
ALTER ROLE app SET idle_in_transaction_session_timeout = '10s';
CREATE SCHEMA shop AUTHORIZATION owner;
SET ROLE owner;
CREATE TABLE shop.orders (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    account_id bigint NOT NULL,
    made timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX orders_account_idx ON shop.orders (account_id);
GRANT USAGE ON SCHEMA shop TO app;
GRANT SELECT, INSERT, UPDATE, DELETE ON shop.orders TO app;
ALTER TABLE shop.orders ADD CONSTRAINT orders_made_later CHECK (made > '2000-01-01') NOT ENFORCED;
CREATE FUNCTION shop.latest() RETURNS bigint LANGUAGE sql SECURITY DEFINER SET search_path = ''
    AS 'SELECT max(id) FROM shop.orders';
REVOKE ALL ON FUNCTION shop.latest() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION shop.latest() TO app;
CREATE VIEW shop.own_orders WITH (security_invoker = true) AS SELECT id FROM shop.orders;
RESET ROLE;
CREATE SCHEMA billing AUTHORIZATION owner;
SET ROLE owner;
CREATE TABLE billing.invoices (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    account_id bigint NOT NULL,
    note text NOT NULL DEFAULT ''
);
CREATE INDEX invoices_account_idx ON billing.invoices (account_id, id);
ALTER TABLE billing.invoices ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY own_account ON billing.invoices USING (account_id = (SELECT current_setting('app.account_id')::bigint));
CREATE TABLE billing.notices (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY);
ALTER TABLE billing.notices ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
CREATE POLICY anyone_reads ON billing.notices FOR SELECT USING (true);
CREATE POLICY no_limit ON billing.notices AS RESTRICTIVE USING (true) WITH CHECK (true);
CREATE POLICY owner_writes ON billing.notices TO owner USING (true) WITH CHECK (true);
GRANT USAGE ON SCHEMA billing TO app;
GRANT SELECT, INSERT, UPDATE, DELETE ON billing.invoices TO app;
RESET ROLE;
SELECT lo_create(4242);
ALTER LARGE OBJECT 4242 OWNER TO app;
` + gooseDefault + gooseRenamed

// md5Password is a password as PostgreSQL stored it before SCRAM.
const md5Password = "0123456789abcdef0123456789abcdef"

// skewedInvoices is what a project adds to query-plans-cost.sql: many small
// accounts and a large one, and its query in fresh and in stale statistics.
const skewedInvoices = `
BEGIN;
INSERT INTO billing.invoices (account_id) SELECT 1 + n / 10 FROM generate_series(0, 19999) AS n;
INSERT INTO billing.invoices (account_id) SELECT 1000000 FROM generate_series(1, 50000);
ANALYZE billing.invoices;
SET LOCAL ROLE app;
SET LOCAL app.account_id = 1000000;
SELECT pg_temp.kit_check_cost('SELECT id, note FROM billing.invoices ORDER BY id DESC LIMIT 20', max_rows => 100, max_pages => 100);
RESET ROLE;
SELECT pg_temp.kit_stale_statistics('billing', 'invoices', 'account_id');
SET LOCAL ROLE app;
SELECT pg_temp.kit_check_cost('SELECT id, note FROM billing.invoices ORDER BY id DESC LIMIT 20', max_rows => 100, max_pages => 100);
ROLLBACK;
`

// compiledInvoices adds a query that PostgreSQL compiles with JIT, as its
// caller allows. PostgreSQL 19 has jit off by default, so it turns it on.
const compiledInvoices = `
BEGIN;
SET LOCAL jit = on;
SET LOCAL jit_above_cost = 0;
SET LOCAL ROLE app;
SET LOCAL app.account_id = 1000000;
DO $$
DECLARE
    plan jsonb;
BEGIN
    EXECUTE 'EXPLAIN (ANALYZE, FORMAT JSON) SELECT id FROM billing.invoices' INTO plan;
    ASSERT plan #> '{0,JIT}' IS NOT NULL, 'the query was not compiled';
END
$$;
SELECT pg_temp.kit_check_cost('SELECT id FROM billing.invoices', NULL, NULL, NULL, allow_jit => true);
ROLLBACK;
`

// The table that goose makes, under its own name and under one that a project
// gave it with -table: its tstamp is a timestamp, and no option changes that
// (https://github.com/pressly/goose/blob/v3.30.2/internal/dialects/postgres.go#L20-L28).
const (
	gooseDefault = "CREATE TABLE goose_db_version (" + gooseColumns + ");\n"
	gooseRenamed = "CREATE TABLE shop.migrations (" + gooseColumns + ");\n"
	gooseColumns = `
    id integer PRIMARY KEY GENERATED BY DEFAULT AS IDENTITY,
    version_id bigint NOT NULL,
    is_applied boolean NOT NULL,
    tstamp timestamp NOT NULL DEFAULT now()
`
)

// TestTemplates runs each template on PostgreSQL 18 and 19: it passes on a
// project that keeps its rule, and fails once the project breaks it. Each
// template's own planted violations run first, every time. It needs docker,
// and runs when KIT_POSTGRES is set.
func TestTemplates(t *testing.T) {
	t.Parallel()

	if os.Getenv("KIT_POSTGRES") == "" {
		t.Skip("set KIT_POSTGRES=1 to run the templates on PostgreSQL 18 and 19 in docker")
	}

	for major, image := range postgresImages {
		t.Run("PostgreSQL "+major, func(t *testing.T) {
			t.Parallel()

			db := startPostgres(t, image)
			db.run(t, "postgres", nil, templateSchema)

			for _, tt := range []struct {
				template, user string
				env            []string
				add            string
				breakIt, fixIt string
				want           string
			}{
				{
					"utc.sql", "app", nil, "",
					"CREATE TABLE shop.naive (at timestamp)", "DROP TABLE shop.naive", "timestamp without time zone: shop.naive.at",
				},
				{
					"utc.sql", "app", nil, "",
					"ALTER TABLE shop.migrations ADD COLUMN at timestamp", "ALTER TABLE shop.migrations DROP COLUMN at",
					"timestamp without time zone: shop.migrations.at",
				},
				{
					"utc.sql", "app", nil, "",
					"CREATE TABLE shop.readings (tstamp timestamp)", "DROP TABLE shop.readings", "timestamp without time zone: shop.readings.tstamp",
				},
				{
					"utc.sql", "app", nil, "",
					"CREATE TABLE shop.readings (tstamp timestamp, version_id bigint, is_applied text)", "DROP TABLE shop.readings",
					"timestamp without time zone: shop.readings.tstamp",
				},
				{
					"utc.sql", "app", nil, "",
					"ALTER ROLE app SET TimeZone = 'Europe/Paris'", "ALTER ROLE app SET TimeZone = 'UTC'", "the session time zone is Europe/Paris",
				},
				{
					"utc.sql", "app", nil, "",
					"CREATE TABLE shop.spans (during tsrange)", "DROP TABLE shop.spans", "timestamp without time zone: shop.spans.during",
				},
				{
					"utc.sql", "app", nil, "",
					"CREATE TABLE shop.mspans (during tsmultirange)", "DROP TABLE shop.mspans", "timestamp without time zone: shop.mspans.during",
				},
				{
					"utc.sql", "app", nil, "",
					"CREATE TYPE shop.event_stamp AS (at timestamp)", "DROP TYPE shop.event_stamp", "timestamp without time zone: shop.event_stamp.at",
				},
				{
					"utc.sql", "app", nil, "",
					"CREATE DOMAIN shop.ts1 AS timestamp; CREATE DOMAIN shop.ts2 AS shop.ts1; CREATE TABLE shop.doms (at shop.ts2)",
					"DROP TABLE shop.doms; DROP DOMAIN shop.ts2; DROP DOMAIN shop.ts1",
					"timestamp without time zone: shop.doms.at",
				},
				{
					"roles.sql", "postgres",
					[]string{"PGOPTIONS=-c kit.runtime_role=app"},
					"BEGIN;\n" +
						"GRANT TEMPORARY ON DATABASE app TO app;\n" +
						"SET LOCAL ROLE app;\n" +
						"CREATE TEMP TABLE scratch (id bigint);\n" +
						"RESET ROLE;\n" +
						"DO $$ DECLARE p text[]; BEGIN p := pg_temp.kit_role_problems('app'); ASSERT cardinality(p) = 0, 'temp table false positive: ' || array_to_string(p, '; '); END $$;\n" +
						"ROLLBACK;\n",
					"SELECT 1", "SELECT 1",
					"",
				},
				{
					"roles.sql", "postgres",
					[]string{"PGOPTIONS=-c kit.runtime_role=app"},
					"",
					"GRANT TRUNCATE ON shop.orders TO app", "REVOKE TRUNCATE ON shop.orders FROM app",
					"TRUNCATE on shop.orders",
				},
				{
					"roles.sql", "postgres",
					[]string{"PGOPTIONS=-c kit.runtime_role=app"},
					"",
					"CREATE ROLE sneaky; GRANT TRUNCATE ON shop.orders TO sneaky; GRANT sneaky TO app WITH INHERIT FALSE, SET TRUE",
					"REVOKE TRUNCATE ON shop.orders FROM sneaky; DROP ROLE sneaky",
					"TRUNCATE on shop.orders",
				},
				{
					"roles.sql", "postgres",
					[]string{"PGOPTIONS=-c kit.runtime_role=app"},
					"",
					"CREATE ROLE sneaky; GRANT CREATE ON SCHEMA shop TO sneaky; GRANT sneaky TO app WITH INHERIT FALSE, SET TRUE",
					"REVOKE CREATE ON SCHEMA shop FROM sneaky; DROP ROLE sneaky",
					"CREATE on schema shop",
				},
				{
					"roles.sql", "postgres",
					[]string{"PGOPTIONS=-c kit.runtime_role=app"},
					"",
					"CREATE ROLE sneaky; GRANT CREATE ON SCHEMA shop TO sneaky; GRANT sneaky TO app WITH ADMIN TRUE, INHERIT FALSE, SET FALSE",
					"REVOKE CREATE ON SCHEMA shop FROM sneaky; DROP ROLE sneaky",
					"CREATE on schema shop",
				},
				{
					"roles.sql", "postgres",
					[]string{"PGOPTIONS=-c kit.runtime_role=app"},
					"BEGIN;\n" +
						"CREATE ROLE unused; GRANT TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ON shop.orders TO unused;\n" +
						"GRANT CREATE ON SCHEMA shop TO unused; GRANT CREATE ON DATABASE app TO unused;\n" +
						"GRANT unused TO app WITH INHERIT FALSE, SET FALSE;\n" +
						"DO $$ DECLARE p text[]; BEGIN p := pg_temp.kit_role_problems('app'); ASSERT cardinality(p) = 0, 'a role it cannot use: ' || array_to_string(p, '; '); END $$;\n" +
						"ROLLBACK;\n",
					"SELECT 1", "SELECT 1",
					"",
				},
				{
					"roles.sql", "postgres",
					[]string{"PGOPTIONS=-c kit.runtime_role=app"},
					"",
					"GRANT pg_monitor TO app", "REVOKE pg_monitor FROM app",
					"member of pg_monitor",
				},
				{
					"roles.sql", "postgres",
					[]string{"PGOPTIONS=-c kit.runtime_role=app"},
					"",
					"GRANT pg_read_all_stats TO app", "REVOKE pg_read_all_stats FROM app",
					"member of pg_read_all_stats",
				},
				{
					"roles.sql", "postgres",
					[]string{"PGOPTIONS=-c kit.runtime_role=app"},
					"",
					"GRANT pg_create_subscription TO app", "REVOKE pg_create_subscription FROM app",
					"member of pg_create_subscription",
				},
				{
					"roles.sql", "postgres",
					[]string{"PGOPTIONS=-c kit.runtime_role=app"},
					"",
					"GRANT pg_signal_backend TO app", "REVOKE pg_signal_backend FROM app",
					"member of pg_signal_backend",
				},
				{
					"roles.sql", "postgres",
					[]string{"PGOPTIONS=-c kit.runtime_role=app"},
					"",
					"GRANT pg_checkpoint TO app", "REVOKE pg_checkpoint FROM app",
					"member of pg_checkpoint",
				},
				{
					"roles.sql", "postgres",
					[]string{"PGOPTIONS=-c kit.runtime_role=app"},
					"",
					"GRANT owner TO app", "REVOKE owner FROM app",
					"member of the owner of, function shop.latest(), ",
				},
				{
					"roles.sql", "postgres",
					[]string{"PGOPTIONS=-c kit.runtime_role=app"},
					"",
					"CREATE ROLE support BYPASSRLS ROLE app", "DROP ROLE support",
					"member of a privileged role: support",
				},
				{
					"roles.sql", "postgres",
					[]string{"PGOPTIONS=-c kit.runtime_role=app"},
					"",
					"ALTER ROLE app IN DATABASE app SET idle_in_transaction_session_timeout = 0", "ALTER ROLE app IN DATABASE app RESET idle_in_transaction_session_timeout",
					"no idle_in_transaction_session_timeout of its own",
				},
				{
					"roles.sql", "postgres",
					[]string{"PGOPTIONS=-c kit.runtime_role=app"},
					"",
					"ALTER ROLE app PASSWORD 'md5" + md5Password + "'", "ALTER ROLE app PASSWORD NULL",
					"an MD5 password",
				},
				{
					"roles.sql", "migrator",
					[]string{"PGOPTIONS=-c kit.runtime_role=app"},
					"",
					"GRANT REFERENCES ON shop.orders TO app", "REVOKE REFERENCES ON shop.orders FROM app",
					"REFERENCES on shop.orders",
				},
				{
					"roles.sql", "auditor",
					[]string{"PGOPTIONS=-c kit.runtime_role=app"},
					"",
					"GRANT TRIGGER ON shop.orders TO app", "REVOKE TRIGGER ON shop.orders FROM app",
					"TRIGGER on shop.orders",
				},
				{
					"roles.sql", "migrator",
					[]string{"PGOPTIONS=-c kit.runtime_role=app"},
					"",
					"GRANT MAINTAIN ON shop.orders TO PUBLIC", "REVOKE MAINTAIN ON shop.orders FROM PUBLIC",
					"MAINTAIN on shop.orders",
				},
				{
					"roles.sql", "migrator",
					[]string{"PGOPTIONS=-c kit.runtime_role=app"},
					"",
					"CREATE TYPE shop.mood AS ENUM ('ok'); ALTER TYPE shop.mood OWNER TO app", "DROP TYPE shop.mood",
					"owns, or is a member of the owner of, type shop.mood",
				},
				{
					"roles.sql", "migrator",
					[]string{"PGOPTIONS=-c kit.runtime_role=app"},
					"",
					"ALTER FUNCTION shop.latest() RESET search_path", "ALTER FUNCTION shop.latest() SET search_path = ''",
					"SECURITY DEFINER with no fixed search_path: shop.latest()",
				},
				{
					"roles.sql", "postgres",
					[]string{"PGOPTIONS=-c kit.runtime_role=app"},
					"",
					"ALTER FUNCTION shop.latest() SET search_path = pg_temp, shop", "ALTER FUNCTION shop.latest() SET search_path = ''",
					"SECURITY DEFINER with no fixed search_path: shop.latest()",
				},
				{
					"roles.sql", "postgres",
					[]string{"PGOPTIONS=-c kit.runtime_role=app"},
					"",
					"ALTER FUNCTION shop.latest() SET SCHEMA 'shop'", "ALTER FUNCTION shop.latest() SET search_path = ''",
					"SECURITY DEFINER with no fixed search_path: shop.latest()",
				},
				{
					"roles.sql", "postgres",
					[]string{"PGOPTIONS=-c kit.runtime_role=app"},
					"",
					"CREATE DOMAIN shop.pos_int AS int; ALTER DOMAIN shop.pos_int ADD CONSTRAINT pos CHECK (VALUE > 0) NOT VALID",
					"DROP DOMAIN shop.pos_int",
					"constraints left NOT VALID: pos on shop.pos_int",
				},
				{
					"roles.sql", "postgres",
					[]string{"PGOPTIONS=-c kit.runtime_role=app"},
					"",
					"GRANT EXECUTE ON FUNCTION shop.latest() TO PUBLIC", "REVOKE EXECUTE ON FUNCTION shop.latest() FROM PUBLIC",
					"SECURITY DEFINER that PUBLIC may call: shop.latest()",
				},
				{
					"roles.sql", "auditor",
					[]string{"PGOPTIONS=-c kit.runtime_role=app"},
					"",
					"ALTER VIEW shop.own_orders SET (security_invoker = false)", "ALTER VIEW shop.own_orders SET (security_invoker = true)",
					"views without security_invoker: shop.own_orders",
				},
				{
					"roles.sql", "postgres",
					[]string{"PGOPTIONS=-c kit.runtime_role=app"},
					"",
					"CREATE MATERIALIZED VIEW shop.totals AS SELECT 1 AS n", "DROP MATERIALIZED VIEW shop.totals",
					"materialized views: shop.totals",
				},
				{
					"roles.sql", "migrator",
					[]string{"PGOPTIONS=-c kit.runtime_role=app"},
					"",
					"CREATE RULE keep AS ON DELETE TO shop.orders DO INSTEAD NOTHING", "DROP RULE keep ON shop.orders",
					"rules: keep on shop.orders",
				},
				{
					"roles.sql", "auditor",
					[]string{"PGOPTIONS=-c kit.runtime_role=app"},
					"",
					"ALTER TABLE shop.orders ADD CONSTRAINT positive CHECK (account_id > 0) NOT VALID", "ALTER TABLE shop.orders DROP CONSTRAINT positive",
					"constraints left NOT VALID: positive on shop.orders",
				},
				{
					"roles.sql", "migrator",
					[]string{"PGOPTIONS=-c kit.runtime_role=app -c kit.rls_schemas=billing"},
					"",
					"ALTER TABLE billing.invoices NO FORCE ROW LEVEL SECURITY", "ALTER TABLE billing.invoices FORCE ROW LEVEL SECURITY",
					"tables without ENABLE and FORCE ROW LEVEL SECURITY: billing.invoices",
				},
				{
					"roles.sql", "postgres",
					[]string{"PGOPTIONS=-c kit.runtime_role=app -c kit.rls_schemas=billing"},
					"",
					"ALTER SCHEMA billing RENAME TO billing_old", "ALTER SCHEMA billing_old RENAME TO billing",
					"no schema named billing",
				},
				{
					"roles.sql", "migrator",
					[]string{"PGOPTIONS=-c kit.runtime_role=app -c kit.rls_schemas=billing"},
					"",
					"CREATE POLICY every_row ON billing.invoices USING (true)", "DROP POLICY every_row ON billing.invoices",
					"policies that open every row for more than reading: every_row on billing.invoices",
				},
				{
					"roles.sql", "postgres",
					[]string{"PGOPTIONS=-c kit.runtime_role=app -c kit.rls_schemas=billing"},
					"",
					"CREATE POLICY any_change ON billing.invoices FOR UPDATE TO app USING (account_id = 1) WITH CHECK (('t'::boolean))", "DROP POLICY any_change ON billing.invoices",
					"policies that open every row for more than reading: any_change on billing.invoices",
				},
				{
					"roles.sql", "auditor",
					[]string{"PGOPTIONS=-c kit.runtime_role=app -c kit.rls_schemas=billing"},
					"",
					"CREATE ROLE support ROLE app; CREATE POLICY any_delete ON billing.invoices FOR DELETE TO owner, support USING (true)", "DROP POLICY any_delete ON billing.invoices; DROP ROLE support",
					"policies that open every row for more than reading: any_delete on billing.invoices",
				},
				{
					"query-plans.sql", "postgres", nil,
					"SET ROLE app;\nSELECT pg_temp.kit_check_plan('SELECT id FROM shop.orders WHERE account_id = $1', 'orders_account_idx');\n",
					"DROP INDEX shop.orders_account_idx", "CREATE INDEX orders_account_idx ON shop.orders (account_id)",
					"is not served by orders_account_idx",
				},
				{
					"query-plans.sql", "postgres", nil,
					"SET ROLE app;\nSELECT pg_temp.kit_check_plan('SELECT account_id FROM shop.orders WHERE account_id + 0 = $1', 'orders_account_idx');\n",
					"SELECT 1", "SELECT 1",
					"is not served by orders_account_idx",
				},
				{
					"query-plans.sql", "postgres", nil,
					"BEGIN;\n" +
						"CREATE TABLE shop.part_orders (id bigint, account_id bigint NOT NULL) PARTITION BY LIST (account_id);\n" +
						"CREATE TABLE shop.part_orders_1 PARTITION OF shop.part_orders FOR VALUES IN (1);\n" +
						"CREATE INDEX part_orders_id_idx ON shop.part_orders (id);\n" +
						"GRANT SELECT ON shop.part_orders TO app;\n" +
						"SET LOCAL ROLE app;\n" +
						"SELECT pg_temp.kit_check_plan('SELECT id FROM shop.part_orders WHERE id = $1', 'part_orders_id_idx');\n" +
						"SELECT pg_temp.kit_check_plan('SELECT account_id FROM shop.orders WHERE account_id + 0 = $1', 'orders_account_idx', allow_full_index => true);\n" +
						"ROLLBACK;\n",
					"SELECT 1", "SELECT 1",
					"",
				},
				{
					"query-plans.sql", "postgres", nil,
					"SET ROLE app;\nSET app.account_id = 1;\nSELECT pg_temp.kit_check_plan('SELECT id FROM billing.invoices ORDER BY id LIMIT 20', 'invoices_account_idx');\n",
					"DROP POLICY own_account ON billing.invoices; CREATE POLICY own_account ON billing.invoices USING (note = current_setting('app.account_id'))", "DROP POLICY own_account ON billing.invoices; CREATE POLICY own_account ON billing.invoices USING (account_id = (SELECT current_setting('app.account_id')::bigint))",
					"is not served by invoices_account_idx",
				},
				{
					"query-plans-cost.sql", "postgres",
					[]string{"PGOPTIONS=-c kit.runtime_role=app"},
					skewedInvoices,
					"DROP INDEX billing.invoices_account_idx", "CREATE INDEX invoices_account_idx ON billing.invoices (account_id, id)",
					"KIT01",
				},
				{
					"query-plans-cost.sql", "postgres",
					[]string{"PGOPTIONS=-c kit.runtime_role=app"},
					compiledInvoices + skewedInvoices,
					"ALTER DATABASE app SET jit = on; ALTER DATABASE app SET jit_above_cost = 0", "ALTER DATABASE app RESET jit; ALTER DATABASE app RESET jit_above_cost",
					"functions with JIT, want none",
				},
				{
					"query-plans-cost.sql", "postgres",
					[]string{"PGOPTIONS=-c kit.runtime_role=app"},
					"BEGIN;\n" +
						"CREATE TABLE billing.part_inv (id bigint NOT NULL, account_id bigint NOT NULL) PARTITION BY RANGE (id);\n" +
						"CREATE TABLE billing.part_inv_1 PARTITION OF billing.part_inv FOR VALUES FROM (1) TO (100000);\n" +
						"INSERT INTO billing.part_inv SELECT g, 1 FROM generate_series(1, 5000) AS g;\n" +
						"ANALYZE billing.part_inv;\n" +
						"SELECT pg_temp.kit_stale_statistics('billing', 'part_inv', 'account_id');\n" +
						"DO $$ BEGIN ASSERT (SELECT n_distinct FROM pg_stats WHERE schemaname = 'billing' AND tablename = 'part_inv' AND attname = 'account_id' AND inherited) = -1, 'parent stats not stale'; " +
						"ASSERT (SELECT n_distinct FROM pg_stats WHERE schemaname = 'billing' AND tablename = 'part_inv_1' AND attname = 'account_id' AND NOT inherited) = -1, 'partition stats not stale'; END $$;\n" +
						"ROLLBACK;\n",
					"SELECT 1", "SELECT 1",
					"",
				},
				{
					"query-plans-cost.sql", "postgres",
					[]string{"PGOPTIONS=-c kit.runtime_role=app"},
					"BEGIN;\n" +
						"SET LOCAL ROLE app;\nSET LOCAL work_mem = '64kB';\n" +
						"SELECT pg_temp.kit_check_cost('SELECT g, repeat(''x'', 200) AS pad FROM generate_series(1, 5000) AS g ORDER BY pad DESC', max_rows => NULL, max_pages => 10, max_underestimate => NULL);\n" +
						"ROLLBACK;\n",
					"SELECT 1", "SELECT 1",
					"pages, want at most 10",
				},
				{
					"query-plans-cost.sql", "postgres",
					[]string{"PGOPTIONS=-c kit.runtime_role=app"},
					"BEGIN;\n" +
						"CREATE TEMP TABLE kit_local_pages AS SELECT g AS id, repeat('x', 500) AS body FROM generate_series(1, 2000) AS g;\n" +
						"GRANT SELECT ON kit_local_pages TO app;\n" +
						"SET LOCAL ROLE app;\n" +
						"SELECT pg_temp.kit_check_cost('SELECT count(*) FROM kit_local_pages', max_rows => NULL, max_pages => 10, max_underestimate => NULL);\n" +
						"ROLLBACK;\n",
					"SELECT 1", "SELECT 1",
					"pages, want at most 10",
				},
			} {
				data, err := os.ReadFile(filepath.Join("templates", tt.template))
				if err != nil {
					t.Fatal(err)
				}

				script := string(data) + tt.add

				if tt.breakIt == "SELECT 1" && tt.want != "" {
					if out, err := db.psql(t, tt.user, tt.env, script); err == nil || !strings.Contains(out, tt.want) || !strings.Contains(out, "KIT01") {
						t.Errorf("%s: %v, want KIT01 with %q\n%s", tt.template, err, tt.want, out)
					}
					continue
				}
				db.run(t, tt.user, tt.env, script)
				if tt.want == "" {
					continue
				}
				db.run(t, "postgres", nil, tt.breakIt)

				if out, err := db.psql(t, tt.user, tt.env, script); err == nil || !strings.Contains(out, tt.want) || !strings.Contains(out, "KIT01") {
					t.Errorf("%s after %s: %v, want KIT01 with %q\n%s", tt.template, tt.breakIt, err, tt.want, out)
				}

				db.run(t, "postgres", nil, tt.fixIt)
			}
		})
	}
}

type postgres struct{ container string }

// startPostgres starts a container of the image, which the test removes, and
// waits until it takes connections over TCP: the image's entrypoint
// initializes the database on a server that listens on no TCP port, then
// restarts it.
func startPostgres(t *testing.T, image string) postgres {
	t.Helper()

	out, err := exec.CommandContext(t.Context(), "docker", "run", "--detach", "--rm",
		"--env", "POSTGRES_HOST_AUTH_METHOD=trust", "--env", "POSTGRES_DB=app", image).Output()
	if err != nil {
		t.Fatalf("docker run %s: %v", image, err)
	}

	db := postgres{container: strings.TrimSpace(string(out))}

	t.Cleanup(func() {
		if err := exec.Command("docker", "rm", "--force", db.container).Run(); err != nil {
			t.Errorf("remove the container %s: %v", db.container, err)
		}
	})

	// The wait runs in the container, under its own two-minute limit.
	wait := "timeout 120 sh -c 'until pg_isready --host 127.0.0.1 --dbname app; do sleep 1; done'"
	if out, err := exec.CommandContext(t.Context(), "docker", "exec", db.container, "sh", "-c", wait).CombinedOutput(); err != nil {
		t.Fatalf("%s took no connection in 2 minutes: %v\n%s", image, err, out)
	}

	return db
}

// psql runs a script in the container's app database as a user, stopping at
// the first error, and returns what psql printed.
func (db postgres) psql(t *testing.T, user string, env []string, script string) (string, error) {
	t.Helper()

	args := []string{"exec", "--interactive"}
	for _, e := range env {
		args = append(args, "--env", e)
	}

	args = append(args, db.container, "psql", "--no-psqlrc", "--quiet", "--set", "ON_ERROR_STOP=1", "--set", "VERBOSITY=verbose",
		"--host", "127.0.0.1", "--username", user, "--dbname", "app", "--file", "-")

	cmd := exec.CommandContext(t.Context(), "docker", args...)
	cmd.Stdin = strings.NewReader(script)

	var out bytes.Buffer

	cmd.Stdout, cmd.Stderr = &out, &out
	err := cmd.Run()

	return out.String(), err
}

func (db postgres) run(t *testing.T, user string, env []string, script string) {
	t.Helper()

	if script == "" {
		return // `docker exec` can wait for ever on an input that ends at once: twice, that took CI ten minutes.
	}

	if out, err := db.psql(t, user, env, script); err != nil {
		t.Fatalf("psql as %s: %v\n%s", user, err, out)
	}
}

// rlsSchema is a project the row-level security template passes on: tables of
// tenant 1, whose policy lets a tenant at its own rows alone, one of which the
// role reads two columns of, and not the tenant's; a view that reads as its
// caller; and three that don't: two the role can't read, and an extension's.
const rlsSchema = `
CREATE ROLE app_user LOGIN;
CREATE SCHEMA shop;
CREATE TABLE shop.accounts (id bigint PRIMARY KEY);
CREATE TABLE shop.users (id bigint PRIMARY KEY, tenant_id bigint NOT NULL REFERENCES shop.accounts);
CREATE TABLE shop.orders (id bigint PRIMARY KEY, tenant_id bigint NOT NULL REFERENCES shop.accounts, user_id bigint REFERENCES shop.users);
INSERT INTO shop.accounts VALUES (1), (2);
INSERT INTO shop.users VALUES (1, 1), (2, 2);
INSERT INTO shop.orders VALUES (1, 1, 1), (2, 2, 2);
CREATE TABLE shop.invoices (id bigint, tenant_id bigint NOT NULL, total bigint);
INSERT INTO shop.invoices VALUES (1, 1, 10);
CREATE VIEW shop.recent_orders WITH (security_invoker = on, check_option = local) AS SELECT * FROM shop.orders;
CREATE VIEW shop.all_orders AS SELECT * FROM shop.orders;
CREATE MATERIALIZED VIEW shop.order_counts AS SELECT tenant_id, count(*) FROM shop.orders GROUP BY tenant_id;
CREATE EXTENSION pg_stat_statements SCHEMA shop;
GRANT USAGE ON SCHEMA shop TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON shop.users, shop.orders TO app_user;
GRANT SELECT ON shop.recent_orders TO app_user;
GRANT SELECT (id, total) ON shop.invoices TO app_user;
ALTER TABLE shop.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop.invoices FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant ON shop.invoices USING (tenant_id = current_setting('app.tenant_id')::bigint);
ALTER TABLE shop.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop.users FORCE ROW LEVEL SECURITY;
ALTER TABLE shop.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop.orders FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant ON shop.users USING (tenant_id = current_setting('app.tenant_id')::bigint);
CREATE POLICY tenant ON shop.orders USING (tenant_id = current_setting('app.tenant_id')::bigint);
`

// TestRlsTemplate runs rls.sql on PostgreSQL 18 and 19: it passes on a
// project whose tenants cannot reach each other's rows, and fails once one
// can, or once it would have checked nothing. It needs docker, and runs when
// KIT_POSTGRES is set.
func TestRlsTemplate(t *testing.T) {
	t.Parallel()

	if os.Getenv("KIT_POSTGRES") == "" {
		t.Skip("set KIT_POSTGRES=1 to run the template on PostgreSQL 18 and 19 in docker")
	}

	data, err := os.ReadFile(filepath.Join("templates", "rls.sql"))
	if err != nil {
		t.Fatal(err)
	}

	const (
		options = "PGOPTIONS=-c kit.runtime_role=app_user -c kit.tenant_schemas=shop -c kit.tenant_a=1 -c kit.tenant_b=99"
		owned   = "tenant_id = current_setting('app.tenant_id')::bigint"
		restore = "DROP POLICY IF EXISTS wide ON shop.orders; DROP POLICY IF EXISTS tenant ON shop.orders; CREATE POLICY tenant ON shop.orders USING (" + owned + ")"
	)

	for major, image := range postgresImages {
		t.Run("PostgreSQL "+major, func(t *testing.T) {
			t.Parallel()

			db := startPostgres(t, image)
			db.run(t, "postgres", nil, rlsSchema)

			for _, tt := range []struct {
				name, options  string
				breakIt, fixIt string
				want           string
			}{
				{
					"a table with row-level security off", "",
					"ALTER TABLE shop.orders DISABLE ROW LEVEL SECURITY", "ALTER TABLE shop.orders ENABLE ROW LEVEL SECURITY",
					"not enabled on shop.orders",
				},
				{
					"a table whose owner gets past it", "",
					"ALTER TABLE shop.orders NO FORCE ROW LEVEL SECURITY", "ALTER TABLE shop.orders FORCE ROW LEVEL SECURITY",
					"not forced on shop.orders",
				},
				{
					"a new table that nobody secured", "",
					"CREATE TABLE shop.notes (id bigint, tenant_id bigint)", "DROP TABLE shop.notes",
					"not enabled on shop.notes",
				},
				{
					"a partition, which a query can name", "",
					"CREATE TABLE shop.events (tenant_id bigint) PARTITION BY LIST (tenant_id); CREATE TABLE shop.events_1 PARTITION OF shop.events FOR VALUES IN (1);" +
						"INSERT INTO shop.events VALUES (1); ALTER TABLE shop.events ENABLE ROW LEVEL SECURITY; ALTER TABLE shop.events FORCE ROW LEVEL SECURITY",
					"DROP TABLE shop.events", "not enabled on shop.events_1",
				},
				{
					"a partition with RLS enabled but direct leaky policy", "",
					"CREATE TABLE shop.events (tenant_id bigint) PARTITION BY LIST (tenant_id); CREATE TABLE shop.events_1 PARTITION OF shop.events FOR VALUES IN (1);" +
						"INSERT INTO shop.events VALUES (1);" +
						"ALTER TABLE shop.events ENABLE ROW LEVEL SECURITY; ALTER TABLE shop.events FORCE ROW LEVEL SECURITY;" +
						"ALTER TABLE shop.events_1 ENABLE ROW LEVEL SECURITY; ALTER TABLE shop.events_1 FORCE ROW LEVEL SECURITY;" +
						"CREATE POLICY tenant ON shop.events USING (tenant_id = current_setting('app.tenant_id')::bigint);" +
						"CREATE POLICY wide ON shop.events_1 FOR SELECT USING (true);" +
						"GRANT SELECT, UPDATE, DELETE ON shop.events, shop.events_1 TO app_user",
					"DROP TABLE shop.events", "reads the rows of tenant 1 in shop.events_1",
				},
				{
					"a policy that lets an empty setting delete", "",
					"DROP POLICY tenant ON shop.orders; CREATE POLICY own_r ON shop.orders FOR SELECT USING (tenant_id::text = current_setting('app.tenant_id', true));" +
						"CREATE POLICY del_empty ON shop.orders FOR DELETE USING (current_setting('app.tenant_id', true) IN ('', tenant_id::text))",
					"DROP POLICY own_r ON shop.orders; DROP POLICY del_empty ON shop.orders; " + restore,
					"a session with an empty app.tenant_id deletes the rows of shop.orders",
				},
				{
					"a policy that lets an empty setting update", "",
					"DROP POLICY tenant ON shop.orders; CREATE POLICY own_r ON shop.orders FOR SELECT USING (tenant_id::text = current_setting('app.tenant_id', true));" +
						"CREATE POLICY upd_empty ON shop.orders FOR UPDATE USING (current_setting('app.tenant_id', true) IN ('', tenant_id::text))",
					"DROP POLICY own_r ON shop.orders; DROP POLICY upd_empty ON shop.orders; " + restore,
					"a session with an empty app.tenant_id updates the rows of shop.orders",
				},
				{
					"a policy that lets no setting delete", "",
					"DROP POLICY tenant ON shop.orders; CREATE POLICY own_r ON shop.orders FOR SELECT USING (tenant_id::text = current_setting('app.tenant_id', true));" +
						"CREATE POLICY del_null ON shop.orders FOR DELETE USING (coalesce(current_setting('app.tenant_id', true), tenant_id::text) = tenant_id::text)",
					"DROP POLICY own_r ON shop.orders; DROP POLICY del_null ON shop.orders; " + restore,
					"a session with no app.tenant_id deletes the rows of shop.orders",
				},
				{
					"a policy that lets no setting update", "",
					"DROP POLICY tenant ON shop.orders; CREATE POLICY own_r ON shop.orders FOR SELECT USING (tenant_id::text = current_setting('app.tenant_id', true));" +
						"CREATE POLICY upd_null ON shop.orders FOR UPDATE USING (coalesce(current_setting('app.tenant_id', true), tenant_id::text) = tenant_id::text)",
					"DROP POLICY own_r ON shop.orders; DROP POLICY upd_null ON shop.orders; " + restore,
					"a session with no app.tenant_id updates the rows of shop.orders",
				},
				{
					"a second policy that lets everyone read", "",
					"CREATE POLICY wide ON shop.orders FOR SELECT USING (true)", restore, "reads the rows of tenant 1 in shop.orders",
				},
				{
					"a policy that lets everyone update", "",
					"CREATE POLICY wide ON shop.orders FOR UPDATE USING (true)", restore, "updates rows that are not its own in shop.orders",
				},
				{
					"a policy that lets everyone delete", "",
					"CREATE POLICY wide ON shop.orders FOR DELETE USING (true)", restore, "deletes rows that are not its own in shop.orders",
				},
				{
					"a delete that only a foreign key stops", "",
					"CREATE POLICY wide ON shop.users FOR DELETE USING (true)", "DROP POLICY wide ON shop.users", "deletes rows that are not its own in shop.users",
				},
				{
					"a policy that lets a tenant write another one's rows", "",
					"DROP POLICY tenant ON shop.orders; CREATE POLICY tenant ON shop.orders USING (" + owned + ") WITH CHECK (true)",
					restore, "gives its rows in shop.orders to another tenant",
				},
				{
					"a policy that lets a tenant take the rows of a partitioned table, where it has no partition", "",
					"CREATE TABLE shop.parted (id bigint, tenant_id bigint NOT NULL) PARTITION BY LIST (tenant_id); CREATE TABLE shop.parted_1 PARTITION OF shop.parted FOR VALUES IN (1);" +
						"INSERT INTO shop.parted VALUES (1, 1);" +
						"ALTER TABLE shop.parted ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY; ALTER TABLE shop.parted_1 ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;" +
						"CREATE POLICY own_r ON shop.parted FOR SELECT USING (" + owned + ");" +
						"CREATE POLICY wide ON shop.parted FOR UPDATE USING (true) WITH CHECK (true);" +
						"GRANT SELECT, UPDATE ON shop.parted TO app_user",
					"DROP TABLE shop.parted", "tenant 99 updates rows that are not its own in shop.parted",
				},
				{
					"a table that the role reads some columns of", "",
					"CREATE POLICY wide ON shop.invoices FOR SELECT USING (true)", "DROP POLICY wide ON shop.invoices",
					"tenant 99 reads the rows of tenant 1 in shop.invoices",
				},
				{
					"a view that reads as its owner", "",
					"GRANT SELECT ON shop.all_orders TO app_user", "REVOKE SELECT ON shop.all_orders FROM app_user",
					"the view shop.all_orders reads as its owner",
				},
				{
					"a view that says it reads as its owner, with a column granted", "",
					"ALTER VIEW shop.recent_orders SET (security_invoker = false); REVOKE SELECT ON shop.recent_orders FROM app_user; GRANT SELECT (id) ON shop.recent_orders TO app_user",
					"ALTER VIEW shop.recent_orders SET (security_invoker = true); GRANT SELECT ON shop.recent_orders TO app_user",
					"the view shop.recent_orders reads as its owner",
				},
				{
					"a materialized view, which has no policies", "",
					"GRANT SELECT ON shop.order_counts TO app_user", "REVOKE SELECT ON shop.order_counts FROM app_user",
					"the materialized view shop.order_counts holds the rows of every tenant",
				},
				{
					"a policy that is open while the setting is empty", "",
					"ALTER POLICY tenant ON shop.orders USING (current_setting('app.tenant_id', true) IN ('', tenant_id::text))", restore,
					"a session with an empty app.tenant_id reads the rows of shop.orders",
				},
				{
					"a policy that is open until the setting is there", "",
					"ALTER POLICY tenant ON shop.orders USING (coalesce(current_setting('app.tenant_id', true), tenant_id::text) = tenant_id::text)", restore,
					"a session with no app.tenant_id reads the rows of shop.orders",
				},
				{
					"a role that row-level security passes over", "",
					"ALTER ROLE app_user BYPASSRLS", "ALTER ROLE app_user NOBYPASSRLS", "reads the rows of tenant 1 in shop.orders",
				},
				{
					"a table with no row to test with", "",
					"DELETE FROM shop.orders WHERE tenant_id = 1", "INSERT INTO shop.orders VALUES (1, 1, 1)", "no row of tenant 1 in shop.orders",
				},
				{
					"a setting that the policies don't read", "-c kit.tenant_setting=app.account_id", "", "",
					"cannot read its own rows in shop.orders",
				},
				{"a column that no table has", "-c kit.tenant_column=org_id", "", "", "no table in shop has the column org_id"},
				{"a schema that isn't there", "-c kit.tenant_schemas=shop,billing", "", "", "no schema named billing"},
				{"a second tenant that has rows", "-c kit.tenant_b=2", "", "", "tenant 2 has rows in shop.orders"},
				{"one tenant twice", "-c kit.tenant_b=1", "", "", "kit.tenant_a and kit.tenant_b"},
			} {
				env := []string{options + " " + tt.options}

				db.run(t, "postgres", []string{options}, string(data))
				db.run(t, "postgres", nil, tt.breakIt)

				if out, err := db.psql(t, "postgres", env, string(data)); err == nil || !strings.Contains(out, tt.want) || !strings.Contains(out, "KIT01") {
					t.Errorf("%s: %v, want KIT01 with %q\n%s", tt.name, err, tt.want, out)
				}

				db.run(t, "postgres", nil, tt.fixIt)
			}

			if out, err := db.psql(t, "app_user", []string{options}, string(data)); err == nil || !strings.Contains(out, "run it as a superuser") {
				t.Errorf("as the application's role: %v, want KIT01\n%s", err, out)
			}

			// Secure PARTITION BY LIST with no partition for tenant_b must pass (no 23514 false positive),
			// and whitespace in kit.tenant_schemas must be trimmed cleanly.
			db.run(t, "postgres", nil,
				"CREATE TABLE shop.list_events (id bigint, tenant_id bigint NOT NULL) PARTITION BY LIST (tenant_id);"+
					"CREATE TABLE shop.list_events_1 PARTITION OF shop.list_events FOR VALUES IN (1);"+
					"INSERT INTO shop.list_events VALUES (1, 1);"+
					"ALTER TABLE shop.list_events ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;"+
					"ALTER TABLE shop.list_events_1 ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;"+
					"CREATE POLICY tenant ON shop.list_events USING (tenant_id = current_setting('app.tenant_id')::bigint);"+
					"GRANT SELECT, INSERT, UPDATE, DELETE ON shop.list_events TO app_user")
			db.run(t, "postgres", []string{`PGOPTIONS=-c kit.runtime_role=app_user -c kit.tenant_schemas=shop,\ shop -c kit.tenant_a=1 -c kit.tenant_b=99`}, string(data))
			db.run(t, "postgres", nil, "DROP TABLE shop.list_events")

			// So must partitions that the role may write by name: PostgreSQL refuses a row that leaves one.
			for _, parted := range []string{
				"PARTITION BY LIST (tenant_id); CREATE TABLE shop.parted_1 PARTITION OF shop.parted FOR VALUES IN (1); CREATE TABLE shop.parted_2 PARTITION OF shop.parted DEFAULT;",
				"PARTITION BY HASH (tenant_id); CREATE TABLE shop.parted_1 PARTITION OF shop.parted FOR VALUES WITH (MODULUS 2, REMAINDER 0); CREATE TABLE shop.parted_2 PARTITION OF shop.parted FOR VALUES WITH (MODULUS 2, REMAINDER 1);",
			} {
				db.run(t, "postgres", nil, "CREATE TABLE shop.parted (id bigint, tenant_id bigint NOT NULL) "+parted+"INSERT INTO shop.parted VALUES (1, 1);")
				for _, table := range []string{"parted", "parted_1", "parted_2"} {
					db.run(t, "postgres", nil, "ALTER TABLE shop."+table+" ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY; CREATE POLICY tenant ON shop."+table+" USING ("+owned+");"+
						"GRANT SELECT, INSERT, UPDATE, DELETE ON shop."+table+" TO app_user")
				}
				db.run(t, "postgres", []string{options}, string(data))

				// A leak through each of them still fails.
				for _, table := range []string{"parted", "parted_1"} {
					db.run(t, "postgres", nil, "CREATE POLICY wide ON shop."+table+" FOR UPDATE USING (true) WITH CHECK (true)")
					want := "tenant 99 updates rows that are not its own in shop." + table
					if strings.Contains(parted, "HASH") && table == "parted_1" {
						// Tenant 1's row is in one of the two.
						want = "tenant 99 updates rows that are not its own in shop.parted_"
						db.run(t, "postgres", nil, "CREATE POLICY wide ON shop.parted_2 FOR UPDATE USING (true) WITH CHECK (true)")
					}
					if out, err := db.psql(t, "postgres", []string{options}, string(data)); err == nil || !strings.Contains(out, want) || !strings.Contains(out, "KIT01") {
						t.Errorf("an open policy on shop.%s: %v, want KIT01 with %q\n%s", table, err, want, out)
					}
					db.run(t, "postgres", nil, "DROP POLICY wide ON shop."+table)
				}
				db.run(t, "postgres", nil, "DROP TABLE shop.parted")
			}

			// Every write it tried is gone.
			db.run(t, "postgres", nil, "DO $$ BEGIN ASSERT (SELECT count(*) FROM shop.orders) = 2 AND (SELECT count(*) FROM shop.users) = 2; END $$")
		})
	}
}

// indexesSchema is a project that indexes.sql passes on: indexes that only look
// like another one, a unique index of the primary key and more that a foreign
// key or the replica identity uses, and a partitioned table, whose partitions
// each have a copy of its indexes.
const indexesSchema = `
CREATE SCHEMA shop;
CREATE EXTENSION btree_gist SCHEMA shop;
CREATE COLLATION shop.any_case (provider = icu, locale = 'und-u-ks-level2', deterministic = false);
CREATE TABLE shop.orders (id bigint PRIMARY KEY, account_id bigint NOT NULL, status text NOT NULL, at timestamptz NOT NULL, span tstzrange);
CREATE INDEX orders_at_idx ON shop.orders (at);
CREATE INDEX orders_at_desc_idx ON shop.orders (at DESC);
CREATE INDEX orders_at_brin ON shop.orders USING brin (at);
CREATE INDEX orders_at_open_idx ON shop.orders (at) WHERE status = 'open';
CREATE INDEX orders_at_paid_idx ON shop.orders (at) WHERE status = 'paid';
CREATE INDEX orders_at_status_idx ON shop.orders (at) INCLUDE (status);
CREATE INDEX orders_status_idx ON shop.orders (status);
CREATE INDEX orders_status_like_idx ON shop.orders (status text_pattern_ops);
CREATE INDEX orders_status_lower_idx ON shop.orders (lower(status));
CREATE INDEX orders_status_upper_idx ON shop.orders (upper(status));
CREATE UNIQUE INDEX orders_account_status_key ON shop.orders (account_id, status) INCLUDE (id);
ALTER TABLE shop.orders ADD CONSTRAINT orders_account_key UNIQUE (account_id, id),
    ADD CONSTRAINT orders_no_overlap EXCLUDE USING gist (account_id WITH =, span WITH &&),
    ADD CONSTRAINT orders_no_gap EXCLUDE USING gist (account_id WITH =, span WITH -|-);
CREATE TABLE shop.lines (order_id bigint, account_id bigint, FOREIGN KEY (account_id, order_id) REFERENCES shop.orders (account_id, id));
CREATE TABLE shop.codes (code text PRIMARY KEY, account_id bigint NOT NULL);
CREATE UNIQUE INDEX codes_any_case_key ON shop.codes (code COLLATE shop.any_case);
CREATE UNIQUE INDEX codes_replica_key ON shop.codes (account_id, code);
ALTER TABLE shop.codes REPLICA IDENTITY USING INDEX codes_replica_key;
CREATE TABLE shop.events (id bigint, at timestamptz NOT NULL, PRIMARY KEY (id, at)) PARTITION BY RANGE (at);
CREATE TABLE shop.events_1 PARTITION OF shop.events FOR VALUES FROM ('2026-01-01') TO ('2027-01-01');
CREATE TABLE shop.events_2 PARTITION OF shop.events FOR VALUES FROM ('2027-01-01') TO ('2028-01-01');
CREATE INDEX events_at_idx ON shop.events (at);
CREATE TABLE shop.no_key (id bigint);
CREATE UNIQUE INDEX no_key_id_key ON shop.no_key (id);
`

// TestIndexesTemplate runs indexes.sql on PostgreSQL 18 and 19: it passes on a
// project with no redundant index and no slow delete, and names the one a
// project adds, unless a list says that somebody looked at it. It needs docker,
// and runs when KIT_POSTGRES is set.
func TestIndexesTemplate(t *testing.T) {
	t.Parallel()

	if os.Getenv("KIT_POSTGRES") == "" {
		t.Skip("set KIT_POSTGRES=1 to run the template on PostgreSQL 18 and 19 in docker")
	}

	data, err := os.ReadFile(filepath.Join("templates", "indexes.sql"))
	if err != nil {
		t.Fatal(err)
	}

	const (
		redundant = " holds the whole primary key: its uniqueness is redundant with the primary key"

		// notes has a foreign key to an order, and both to an order and its account.
		notes = "CREATE TABLE shop.notes (id bigint, order_id bigint, account_id bigint, at timestamptz); "
		one   = notes + "ALTER TABLE shop.notes ADD CONSTRAINT fk FOREIGN KEY (order_id) REFERENCES shop.orders ON DELETE CASCADE; "
		both  = notes + "ALTER TABLE shop.notes ADD CONSTRAINT fk FOREIGN KEY (account_id, order_id) REFERENCES shop.orders (account_id, id) ON DELETE CASCADE; "

		slowOne  = "shop.notes has no index that finds rows by (order_id), so a delete from shop.orders can read all of it: shop.notes.fk ON DELETE CASCADE"
		slowBoth = "shop.notes has no index that finds rows by (account_id, order_id), so a delete from shop.orders can read all of it: shop.notes.fk ON DELETE CASCADE"

		tags = "CREATE TABLE shop.tags (code text CONSTRAINT fk REFERENCES shop.codes ON DELETE CASCADE); "

		// visits and the events it points to both have partitions.
		visits     = "CREATE TABLE shop.visits (event_id bigint, event_at timestamptz, at timestamptz) PARTITION BY RANGE (at); CREATE TABLE shop.visits_1 PARTITION OF shop.visits FOR VALUES FROM ('2026-01-01') TO ('2027-01-01'); CREATE TABLE shop.visits_2 PARTITION OF shop.visits FOR VALUES FROM ('2027-01-01') TO ('2028-01-01'); "
		visitsKey  = visits + "ALTER TABLE shop.visits ADD CONSTRAINT fk FOREIGN KEY (event_id, event_at) REFERENCES shop.events ON DELETE CASCADE; "
		slowVisits = " has no index that finds rows by (event_id, event_at), so a delete from shop.events can read all of it: "
	)

	for major, image := range postgresImages {
		t.Run("PostgreSQL "+major, func(t *testing.T) {
			t.Parallel()

			db := startPostgres(t, image)
			db.run(t, "postgres", nil, indexesSchema)

			for _, tt := range []struct {
				name, index string // the index, or statements, that the project adds
				allowed     string
				want        string // the whole message, "" when it passes
			}{
				{"nothing", "", "", ""},
				{"the same column", "CREATE INDEX extra ON shop.orders (at)", "", "shop.extra and shop.orders_at_idx on shop.orders are the same index"},
				{"the same expression", "CREATE INDEX extra ON shop.orders (lower(status))", "", "shop.extra and shop.orders_status_lower_idx on shop.orders are the same index"},
				{"the same predicate", "CREATE INDEX extra ON shop.orders (at) WHERE status = 'open'", "", "shop.extra and shop.orders_at_open_idx on shop.orders are the same index"},
				{"the same access method", "CREATE INDEX extra ON shop.orders USING brin (at)", "", "shop.extra and shop.orders_at_brin on shop.orders are the same index"},
				{"a BRIN index with other ranges", "CREATE INDEX extra ON shop.orders USING brin (at) WITH (pages_per_range = 8, autosummarize = on)", "", "shop.extra and shop.orders_at_brin on shop.orders are the same index"},
				{"a GIN index that writes otherwise", "CREATE INDEX extra1 ON shop.orders USING gin (to_tsvector('simple', status)); CREATE INDEX extra2 ON shop.orders USING gin (to_tsvector('simple', status)) WITH (fastupdate = off, gin_pending_list_limit = 128)", "", "shop.extra1 and shop.extra2 on shop.orders are the same index"},
				{"a GiST index that was built otherwise", "CREATE INDEX extra1 ON shop.orders USING gist (span); CREATE INDEX extra2 ON shop.orders USING gist (span) WITH (buffering = off)", "", "shop.extra1 and shop.extra2 on shop.orders are the same index"},
				{"an extension's options", "CREATE EXTENSION bloom SCHEMA shop; CREATE INDEX extra1 ON shop.orders USING bloom (status) WITH (length = 80); CREATE INDEX extra2 ON shop.orders USING bloom (status) WITH (length = 160)", "", ""},
				{"same AM reloptions", "CREATE INDEX extra1 ON shop.orders USING brin (account_id) WITH (pages_per_range = 8); CREATE INDEX extra2 ON shop.orders USING brin (account_id) WITH (pages_per_range = 8)", "", "shop.extra1 and shop.extra2 on shop.orders are the same index"},
				{"different opclass attoptions", "CREATE INDEX extra1 ON shop.orders USING brin (at timestamptz_minmax_multi_ops(values_per_range = 8)); CREATE INDEX extra2 ON shop.orders USING brin (at timestamptz_minmax_multi_ops(values_per_range = 64))", "", ""},
				{"same opclass attoptions", "CREATE INDEX extra1 ON shop.orders USING brin (at timestamptz_minmax_multi_ops(values_per_range = 8)); CREATE INDEX extra2 ON shop.orders USING brin (at timestamptz_minmax_multi_ops(values_per_range = 8))", "", "shop.extra1 and shop.extra2 on shop.orders are the same index"},
				{"the same column, packed otherwise", "CREATE INDEX extra ON shop.orders (at) WITH (fillfactor = 70)", "", "shop.extra and shop.orders_at_idx on shop.orders are the same index"},
				{"the same column, packed in two ways", "CREATE INDEX extra1 ON shop.orders (at, id) WITH (fillfactor = 70); CREATE INDEX extra2 ON shop.orders (at, id) WITH (deduplicate_items = off, fillfactor = 80)", "", "shop.extra1 and shop.extra2 on shop.orders are the same index"},
				{"a plain index beside a unique one", "CREATE INDEX extra ON shop.no_key (id)", "", "shop.extra and shop.no_key_id_key on shop.no_key are the same index"},
				{
					"an index of a partitioned table, once", "CREATE INDEX extra ON shop.events (at)", "",
					"shop.events_at_idx and shop.extra on shop.events are the same index",
				},
				{
					"an index of one partition", "CREATE INDEX extra ON shop.events_1 (at)", "",
					"shop.events_1_at_idx and shop.extra on shop.events_1 are the same index",
				},
				{"the primary key and more", "CREATE UNIQUE INDEX extra ON shop.orders (status, id)", "", "shop.extra on shop.orders" + redundant},
				{"the primary key and more, of some rows", "CREATE UNIQUE INDEX extra ON shop.orders (status, id) WHERE status = 'open'", "", "shop.extra on shop.orders" + redundant},
				{"a primary key of two columns", "CREATE UNIQUE INDEX extra ON shop.events (at, id)", "", "shop.extra on shop.events" + redundant},
				{"a plain index of the primary key and more", "CREATE INDEX extra ON shop.orders (status, id)", "", ""},
				{"half of the primary key", "CREATE UNIQUE INDEX extra ON shop.events_1 (id)", "", ""},
				{
					"the columns of a WITHOUT OVERLAPS primary key, compared the other way round",
					"CREATE TABLE shop.shifts (a int4range, b int4range, PRIMARY KEY (a, b WITHOUT OVERLAPS), UNIQUE (b, a WITHOUT OVERLAPS))", "", "",
				},
				{"a duplicate that is allowed", "CREATE INDEX extra ON shop.orders (at)", "shop.extra", ""},
				{"both allowed", "CREATE INDEX extra ON shop.orders (at); CREATE UNIQUE INDEX more ON shop.orders (status, id)", "shop.more, shop.orders_at_idx", ""},
				{"one of two allowed", "CREATE INDEX extra ON shop.orders (at); CREATE UNIQUE INDEX more ON shop.orders (status, id)", "shop.extra", "shop.more on shop.orders" + redundant},
				{"a name that excuses nothing", "", "shop.orders_at_idx", "kit.allowed_indexes names what is no finding: shop.orders_at_idx"},

				{"ON DELETE CASCADE, no index", one, "", slowOne},
				{
					"ON DELETE SET NULL and SET DEFAULT, no index",
					notes + "ALTER TABLE shop.notes ADD CONSTRAINT fk1 FOREIGN KEY (order_id) REFERENCES shop.orders ON DELETE SET NULL, ADD CONSTRAINT fk2 FOREIGN KEY (id) REFERENCES shop.orders ON DELETE SET DEFAULT", "",
					"shop.notes has no index that finds rows by (id), so a delete from shop.orders can read all of it: shop.notes.fk2 ON DELETE SET DEFAULT; " +
						"shop.notes has no index that finds rows by (order_id), so a delete from shop.orders can read all of it: shop.notes.fk1 ON DELETE SET NULL",
				},
				{"ON DELETE NO ACTION and RESTRICT", notes + "ALTER TABLE shop.notes ADD FOREIGN KEY (order_id) REFERENCES shop.orders, ADD FOREIGN KEY (id) REFERENCES shop.orders ON DELETE RESTRICT", "", ""},
				{"NOT ENFORCED", notes + "ALTER TABLE shop.notes ADD FOREIGN KEY (order_id) REFERENCES shop.orders ON DELETE CASCADE NOT ENFORCED", "", ""},
				{"NOT VALID", notes + "ALTER TABLE shop.notes ADD CONSTRAINT fk FOREIGN KEY (order_id) REFERENCES shop.orders ON DELETE CASCADE NOT VALID", "", slowOne},
				{"an index that leads with it", one + "CREATE INDEX extra ON shop.notes (order_id, at)", "", ""},
				{"an index that ends with it", one + "CREATE INDEX extra ON shop.notes (at, order_id)", "", slowOne},
				{"an index that only holds it", one + "CREATE INDEX extra ON shop.notes (at) INCLUDE (order_id)", "", slowOne},
				{"an index of an expression", one + "CREATE INDEX extra ON shop.notes ((order_id + 0), order_id)", "", slowOne},
				{"an index that failed to build", one + "CREATE INDEX extra ON shop.notes (order_id); UPDATE pg_index SET indisvalid = false WHERE indexrelid = 'shop.extra'::regclass", "", slowOne},
				{"an index of the rows that have it", one + "CREATE INDEX extra ON shop.notes (order_id) WHERE order_id IS NOT NULL", "", ""},
				{"an index of other rows", one + "CREATE INDEX extra ON shop.notes (order_id) WHERE at IS NOT NULL", "", slowOne},
				{"an index of some rows that have it", one + "CREATE INDEX extra ON shop.notes (order_id) WHERE order_id IS NOT NULL AND at IS NULL", "", slowOne},
				{"a hash index", one + "CREATE INDEX extra ON shop.notes USING hash (order_id)", "", ""},
				{"an exclusion constraint that leads with it", one + "ALTER TABLE shop.notes ADD EXCLUDE USING gist (order_id WITH =, at WITH =)", "", ""},
				{"a BRIN index", one + "CREATE INDEX extra ON shop.notes USING brin (order_id)", "", slowOne},
				{"a smaller integer", one + "ALTER TABLE shop.notes ALTER COLUMN order_id TYPE int; CREATE INDEX extra ON shop.notes (order_id)", "", ""},
				{"a smaller integer that GiST can't compare", one + "ALTER TABLE shop.notes ALTER COLUMN order_id TYPE int; CREATE INDEX extra ON shop.notes USING gist (order_id shop.gist_int4_ops)", "", slowOne},
				{"two columns, no index", both, "", slowBoth},
				{"two columns in another order", both + "CREATE INDEX extra ON shop.notes (order_id, account_id, at)", "", ""},
				{"two columns, and one between them", both + "CREATE INDEX extra ON shop.notes (account_id, at, order_id)", "", slowBoth},
				{"two columns, of the rows that have both", both + "CREATE INDEX extra ON shop.notes (account_id, order_id) WHERE account_id IS NOT NULL AND order_id IS NOT NULL", "", ""},
				{"two columns, and the one that is unique in the parent leads", both + "CREATE INDEX extra ON shop.notes (order_id, at)", "", ""},
				{"two columns, and the one that many parents share leads", both + "CREATE INDEX extra ON shop.notes (account_id, at)", "", slowBoth},
				{"partitions on both sides, once", visitsKey, "", "shop.visits" + slowVisits + "shop.visits.fk ON DELETE CASCADE"},
				{"partitions on both sides, and an index", visitsKey + "CREATE INDEX extra ON shop.visits (event_id, event_at)", "", ""},
				{"the key of one partition", visits + "ALTER TABLE shop.visits_1 ADD CONSTRAINT fk FOREIGN KEY (event_id, event_at) REFERENCES shop.events ON DELETE CASCADE", "", "shop.visits_1" + slowVisits + "shop.visits_1.fk ON DELETE CASCADE"},
				{"partitions with an index each", visitsKey + "CREATE INDEX extra1 ON shop.visits_1 (event_id, event_at); CREATE INDEX extra2 ON shop.visits_2 (event_id, event_at)", "", ""},
				{"partitions, and one without an index", visitsKey + "CREATE INDEX extra ON shop.visits_2 (event_id, event_at)", "", "shop.visits" + slowVisits + "shop.visits.fk ON DELETE CASCADE"},
				{
					"a partition with its columns in another order",
					visitsKey + "CREATE TABLE shop.visits_3 (at timestamptz, event_at timestamptz, event_id bigint); ALTER TABLE shop.visits ATTACH PARTITION shop.visits_3 FOR VALUES FROM ('2028-01-01') TO ('2029-01-01'); " +
						"CREATE INDEX ON shop.visits_1 (event_id, event_at); CREATE INDEX ON shop.visits_2 (event_id, event_at); CREATE INDEX ON shop.visits_3 (event_id, event_at)", "", "",
				},
				{"a partitioned table with no partition yet", "CREATE TABLE shop.visits (event_id bigint, event_at timestamptz, CONSTRAINT fk FOREIGN KEY (event_id, event_at) REFERENCES shop.events ON DELETE CASCADE) PARTITION BY RANGE (event_at)", "", "shop.visits" + slowVisits + "shop.visits.fk ON DELETE CASCADE"},
				{"an index with another collation", tags + "CREATE INDEX extra ON shop.tags (code COLLATE \"C\")", "", "shop.tags has no index that finds rows by (code), so a delete from shop.codes can read all of it: shop.tags.fk ON DELETE CASCADE"},
				{"an index for LIKE, which has the same =", tags + "CREATE INDEX extra ON shop.tags (code text_pattern_ops)", "", ""},
				{"ON UPDATE CASCADE alone", notes + "ALTER TABLE shop.notes ADD FOREIGN KEY (order_id) REFERENCES shop.orders ON UPDATE CASCADE", "", ""},
				{"a slow delete that is allowed", one, "shop.notes.fk", ""},
				{"a slow delete that is allowed and has its index", one + "CREATE INDEX extra ON shop.notes (order_id)", "shop.notes.fk", "kit.allowed_indexes names what is no finding: shop.notes.fk"},
			} {
				var env []string
				if tt.allowed != "" {
					env = []string{"PGOPTIONS=-c kit.allowed_indexes=" + strings.ReplaceAll(tt.allowed, " ", `\ `)}
				}

				// The project's change rolls back with the connection.
				out, err := db.psql(t, "postgres", env, "BEGIN;\n"+tt.index+";\n"+string(data))
				if tt.want == "" && err != nil || tt.want != "" && (err == nil || !strings.Contains(out, "ERROR:  KIT01: "+tt.want+"\n")) {
					t.Errorf("%s: %v, want %q\n%s", tt.name, err, tt.want, out)
				}
			}
		})
	}
}

// TestDrizzleDriftCatalog runs the CATALOG query from drizzle-schema-drift.test.ts
// on PostgreSQL 18 and 19 to verify it detects sequences and unvalidated NOT NULL constraints.
func TestDrizzleDriftCatalog(t *testing.T) {
	t.Parallel()

	if os.Getenv("KIT_POSTGRES") == "" {
		t.Skip("set KIT_POSTGRES=1 to run the template on PostgreSQL 18 and 19 in docker")
	}

	raw, err := os.ReadFile(filepath.Join("templates", "drizzle-schema-drift.test.ts"))
	if err != nil {
		t.Fatal(err)
	}

	src := string(raw)
	_, rest, ok := strings.Cut(src, "const CATALOG = `\n")
	if !ok {
		t.Fatal("CATALOG query not found in drizzle-schema-drift.test.ts")
	}

	catalogSQL, _, ok := strings.Cut(rest, "`;")
	if !ok {
		t.Fatal("unterminated CATALOG query in drizzle-schema-drift.test.ts")
	}

	catalogSQL = strings.ReplaceAll(catalogSQL, "${SCHEMAS.join(\",\")}", "public")

	for major, image := range postgresImages {
		t.Run("PostgreSQL "+major, func(t *testing.T) {
			t.Parallel()

			db := startPostgres(t, image)
			query := func(changes string) string {
				out, err := db.psql(t, "postgres", nil, "BEGIN;\nSET LOCAL search_path = '';\n"+changes+"\n"+catalogSQL+"\nROLLBACK;\n")
				if err != nil {
					t.Fatalf("catalog query failed: %v\n%s", err, out)
				}
				return strings.TrimSpace(out)
			}

			const base = "CREATE TABLE public.kit_planted (id bigint, note text);"
			if query(base) == query(base+"\nCREATE SEQUENCE public.kit_planted_seq INCREMENT BY 2;") {
				t.Errorf("CATALOG missed CREATE SEQUENCE")
			}

			validated := query(base + "\nALTER TABLE public.kit_planted ALTER COLUMN note SET NOT NULL;")
			notValid := query(base + "\nALTER TABLE public.kit_planted ADD CONSTRAINT note_nn NOT NULL note NOT VALID;")
			if validated == notValid {
				t.Errorf("CATALOG missed unvalidated NOT NULL constraint against validated one")
			}
		})
	}
}
