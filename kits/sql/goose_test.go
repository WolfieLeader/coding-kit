package sql

import (
	"slices"
	"testing"
)

func TestStatementKinds(t *testing.T) {
	t.Parallel()

	for _, tt := range []struct {
		sql                 string
		concurrent, outside bool
	}{
		{"CREATE INDEX CONCURRENTLY i ON t (a)", true, true},
		{"CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS i ON t (a)", true, true},
		{"DROP INDEX CONCURRENTLY i", true, true},
		{"REINDEX INDEX CONCURRENTLY i", true, true},
		{"REPACK (CONCURRENTLY) t", true, true},
		{"ALTER TABLE t DETACH PARTITION p CONCURRENTLY", true, true},
		{"ALTER TABLE t DETACH PARTITION p FINALIZE", false, false},
		{"CREATE INDEX i ON t (a)", false, false},
		{"VACUUM t", false, true},
		{"REINDEX DATABASE app", false, true},
		{"CREATE DATABASE app", false, true},
		{"ALTER SYSTEM SET work_mem = '64MB'", false, true},
		{"COMMENT ON INDEX i IS 'built CONCURRENTLY'", false, false},
	} {
		s := Split(tt.sql)[0]
		if s.Concurrent() != tt.concurrent || s.OutsideTransaction() != tt.outside {
			t.Errorf("%s: concurrent %v, outside a transaction %v; want %v, %v", tt.sql, s.Concurrent(), s.OutsideTransaction(), tt.concurrent, tt.outside)
		}
	}
}

func TestReadMigration(t *testing.T) {
	t.Parallel()

	m := ReadMigration("-- +goose Up\n-- +goose NO TRANSACTION\nVACUUM t;\n\n-- +goose Down\nSELECT 1;\n")
	if m.Transaction || m.NoTransactionLine != 2 || m.DownLine != 5 || len(m.Statements) != 1 {
		t.Errorf("read %+v", m)
	}
}

func TestCheckVersions(t *testing.T) {
	t.Parallel()

	k := load(t)
	found := k.CheckVersions([]string{"m/001_a.sql", "m/1_b.sql", "m/002_c.sql", "m/x.sql"})

	var files []string
	for _, f := range found {
		files = append(files, f.File)
	}

	if slices.Sort(files); !slices.Equal(files, []string{"m/001_a.sql", "m/1_b.sql"}) {
		t.Errorf("reported %v, want 001_a and 1_b", found)
	}
}

func TestConcurrentTimeout(t *testing.T) {
	t.Parallel()

	alone := "-- +goose NO TRANSACTION\n-- +goose Up\nSET lock_timeout = 0;\nCREATE INDEX CONCURRENTLY i ON t (a);\n"
	inside := "-- +goose Up\nCREATE INDEX CONCURRENTLY i ON t (a);\n"

	for _, tt := range []struct {
		content, rule string
		line          int
		want          bool
	}{
		{alone, "require-lock-timeout", 4, true},
		{alone, "require-statement-timeout", 4, true},
		{alone, "ban-drop-table", 4, false},
		{alone, "require-lock-timeout", 3, false},
		{inside, "require-lock-timeout", 2, false},
	} {
		if got := ConcurrentTimeout(tt.content, tt.line, tt.rule); got != tt.want {
			t.Errorf("%q, %s at %d: %v, want %v", tt.content, tt.rule, tt.line, got, tt.want)
		}
	}
}

func TestUpDownName(t *testing.T) {
	t.Parallel()

	if !UpDownName("m/1_a.up.sql") || !UpDownName("m/1_a.down.sql") || UpDownName("m/1_a.sql") {
		t.Error("UpDownName misreads golang-migrate's layout")
	}
}

func TestViewSecurityInvoker(t *testing.T) {
	t.Parallel()

	k := load(t)
	cases := []struct {
		name string
		sql  string
		want bool
	}{
		{"missing", "CREATE VIEW active_orders AS SELECT id FROM orders;", true},
		{"false", "CREATE VIEW active_orders WITH (security_invoker = false) AS SELECT id FROM orders;", true},
		{"true", "CREATE VIEW active_orders WITH (security_invoker = true) AS SELECT id FROM orders;", false},
		{"on", "CREATE OR REPLACE VIEW active_orders WITH (security_invoker = on) AS SELECT id FROM orders;", false},
		{"bare_option", "CREATE VIEW active_orders WITH (security_invoker) AS SELECT id FROM orders;", false},
		{"materialized", "CREATE MATERIALIZED VIEW daily_totals AS SELECT count(*) FROM orders;", false},
	}

	for _, tc := range cases {
		found := k.CheckStatements("001_view.sql", "-- +goose Up\n"+tc.sql+"\n", 19)
		got := len(found) > 0 && found[0].Rule == "view-security-invoker"
		if got != tc.want {
			t.Errorf("%s: got flagged=%v (%v), want %v", tc.name, got, found, tc.want)
		}
	}
}
