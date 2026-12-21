package pgxrowsaffected

import (
	"strings"
	"testing"
)

// FuzzKeyedUpdate holds that a string literal's text, wherever it sits, never
// decides whether an UPDATE is keyed: an UPDATE of one row by its key stays
// one with any literal in its SET or WHERE clause, one whose WHERE clause
// holds only a literal term stays a bulk one, and a comment around any
// statement changes nothing.
func FuzzKeyedUpdate(f *testing.F) {
	for _, seed := range []struct{ lit, sql string }{
		{"paid", "UPDATE orders SET status = 'paid' WHERE id = $1 AND status = 'pending'"},
		{"/* x */", "UPDATE t SET a = $2 WHERE id = $1"},
		{"it's", "update t set a = 1 where id = @id;"},
		{"", "DELETE FROM t WHERE id = $1"},
	} {
		f.Add(seed.lit, seed.sql)
	}
	f.Fuzz(func(t *testing.T, lit, sql string) {
		quoted := "'" + strings.ReplaceAll(lit, "'", "''") + "'"
		for _, keyed := range []string{
			"UPDATE t SET c = " + quoted + " WHERE id = $1",
			"UPDATE t SET c = $2 WHERE id = $1 AND c = " + quoted,
		} {
			if !keyedUpdate(keyed) {
				t.Fatalf("not keyed: %q", keyed)
			}
		}
		if notKeyed := "UPDATE t SET c = $1 WHERE c = " + quoted; keyedUpdate(notKeyed) {
			t.Fatalf("keyed with no parameter term: %q", notKeyed)
		}
		if !strings.Contains(lit, "*/") {
			// The line comment holds no quote, which would close one sql left open.
			commented := "/* " + lit + " */ " + sql + "\n-- " + strings.NewReplacer("\n", " ", "'", "").Replace(lit)
			if keyedUpdate(sql) != keyedUpdate(commented) {
				t.Fatalf("a comment changed the answer for %q: %q", sql, commented)
			}
		}
	})
}
