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
	"18": "postgres:18.7-alpine@sha256:160c9d77c84f677c94b26bd4756374f9e5a482a2d225b727776e4d8ad864bf58",
	"19": "postgres:19.0-alpine@sha256:5ff02674c0b20dbb699e58729e56619dec69c9f3f691f303b629c0326f552c89",
}

// templateSchema is a project the templates pass on: a runtime role that
// reads and writes the rows of a table another role owns, with a timeout for
// this database that wins over the one for all of them, and an index for its
// query.
const templateSchema = `
CREATE ROLE owner NOLOGIN;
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
RESET ROLE;
`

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
					"ALTER ROLE app SET TimeZone = 'Europe/Paris'", "ALTER ROLE app SET TimeZone = 'UTC'", "the session time zone is Europe/Paris",
				},
				{
					"roles.sql", "postgres",
					[]string{"PGOPTIONS=-c kit.runtime_role=app"},
					"",
					"GRANT TRUNCATE ON shop.orders TO app", "REVOKE TRUNCATE ON shop.orders FROM app", "TRUNCATE on shop.orders",
				},
				{
					"roles.sql", "postgres",
					[]string{"PGOPTIONS=-c kit.runtime_role=app"},
					"",
					"GRANT owner TO app", "REVOKE owner FROM app", "member of the owner of, shop.orders",
				},
				{
					"roles.sql", "postgres",
					[]string{"PGOPTIONS=-c kit.runtime_role=app"},
					"",
					"CREATE ROLE support BYPASSRLS ROLE app", "DROP ROLE support", "member of a privileged role: support",
				},
				{
					"roles.sql", "postgres",
					[]string{"PGOPTIONS=-c kit.runtime_role=app"},
					"",
					"ALTER ROLE app IN DATABASE app SET idle_in_transaction_session_timeout = 0",
					"ALTER ROLE app IN DATABASE app RESET idle_in_transaction_session_timeout",
					"no idle_in_transaction_session_timeout of its own",
				},
				{
					"query-plans.sql", "app", nil,
					"SELECT pg_temp.kit_check_plan('SELECT id FROM shop.orders WHERE account_id = $1', 'orders_account_idx');\n",
					"DROP INDEX shop.orders_account_idx", "CREATE INDEX orders_account_idx ON shop.orders (account_id)", "is not served by orders_account_idx",
				},
			} {
				data, err := os.ReadFile(filepath.Join("templates", tt.template))
				if err != nil {
					t.Fatal(err)
				}

				script := string(data) + tt.add

				db.run(t, tt.user, tt.env, script)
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

	if out, err := db.psql(t, user, env, script); err != nil {
		t.Fatalf("psql as %s: %v\n%s", user, err, out)
	}
}
