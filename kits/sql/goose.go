package sql

import (
	"fmt"
	"path"
	"slices"
	"strconv"
	"strings"
)

// Migration is a goose migration file, read as goose v3.30.2 reads it
// (internal/sqlparser/parser.go).
type Migration struct {
	// Up is what goose runs going up: the file up to its Down annotation,
	// with the lines of the file, so a line in Up is the same line in the file.
	Up string
	// Transaction is false when the file says -- +goose NO TRANSACTION.
	Transaction bool
	// NoTransactionLine and DownLine are the lines of those annotations, or 0.
	NoTransactionLine int
	DownLine          int
	// Statements are the statements of Up, with the lines of the file.
	Statements []Statement
}

// ReadMigration reads a goose migration. goose reads an annotation from any
// line that starts with -- and holds +goose, with the dashes and +goose
// taken out, in any letter case. A file without annotations is read whole, in
// a transaction; goose validate reports it.
func ReadMigration(content string) Migration {
	m := Migration{Up: content, Transaction: true}
	lines := strings.SplitAfter(content, "\n")

	for i, line := range lines {
		annotation, ok := gooseAnnotation(line)
		if !ok {
			continue
		}

		switch {
		case strings.EqualFold(annotation, "NO TRANSACTION"):
			m.Transaction, m.NoTransactionLine = false, i+1
		case strings.EqualFold(annotation, "Down") && m.DownLine == 0:
			m.Up, m.DownLine = strings.Join(lines[:i], ""), i+1
		}
	}

	m.Statements = Split(m.Up)

	return m
}

func gooseAnnotation(line string) (string, bool) {
	if !strings.HasPrefix(strings.TrimSpace(line), "--") || !strings.Contains(line, "+goose") {
		return "", false
	}

	return strings.TrimSpace(strings.Replace(strings.ReplaceAll(line, "--", ""), "+goose", "", 1)), true
}

// Setting reports whether the statement is SET or RESET: it changes the
// session, and a NO TRANSACTION file may hold it next to its one statement.
func (s Statement) Setting() bool {
	return len(s.Words) > 0 && (s.Words[0] == "SET" || s.Words[0] == "RESET")
}

// Concurrent reports whether the statement builds, drops, detaches or
// repacks with CONCURRENTLY: it blocks no reads or writes for most of its
// work, cannot run in a transaction block, and leaves an INVALID index or a
// pending detach behind when it fails part way (PostgreSQL 19 docs, CREATE
// INDEX, ALTER TABLE and REPACK).
func (s Statement) Concurrent() bool {
	w := s.Words

	switch {
	case len(w) > 2 && w[0] == "CREATE" && w[1] == "INDEX":
		return w[2] == "CONCURRENTLY"
	case len(w) > 3 && w[0] == "CREATE" && w[1] == "UNIQUE" && w[2] == "INDEX":
		return w[3] == "CONCURRENTLY"
	case len(w) > 2 && w[0] == "DROP" && w[1] == "INDEX":
		return w[2] == "CONCURRENTLY"
	case len(w) > 1 && (w[0] == "REINDEX" || w[0] == "REPACK"):
		return slices.Contains(w, "CONCURRENTLY")
	case len(w) > 1 && w[0] == "ALTER" && w[1] == "TABLE":
		i := slices.Index(w, "DETACH")

		return i > 0 && i+1 < len(w) && w[i+1] == "PARTITION" && slices.Contains(w[i:], "CONCURRENTLY")
	}

	return false
}

// OutsideTransaction reports whether PostgreSQL refuses the statement inside
// a transaction block: the CONCURRENTLY forms, VACUUM, REINDEX SYSTEM and
// DATABASE, CREATE and DROP DATABASE and TABLESPACE, and ALTER SYSTEM
// (PostgreSQL 19 docs, the page of each command).
func (s Statement) OutsideTransaction() bool {
	if s.Concurrent() {
		return true
	}

	w := s.Words

	switch {
	case len(w) > 0 && w[0] == "VACUUM":
		return true
	case len(w) > 1 && w[0] == "REINDEX":
		return slices.Contains(w, "SYSTEM") || slices.Contains(w, "DATABASE")
	case len(w) > 1 && (w[0] == "CREATE" || w[0] == "DROP"):
		return w[1] == "DATABASE" || w[1] == "TABLESPACE"
	case len(w) > 1 && w[0] == "ALTER":
		return w[1] == "SYSTEM"
	}

	return false
}

// CheckMigration runs the kit's own checks on one goose migration: no Down
// section, nothing a transaction refuses in a file that runs in one, and
// exactly one such statement in a NO TRANSACTION file.
func (k *Kit) CheckMigration(file string, content string) []Finding {
	m := ReadMigration(content)

	var found []Finding

	if m.DownLine > 0 {
		found = append(found, k.Report(file, m.DownLine, "no-down", ""))
	}

	if m.Transaction {
		for _, s := range m.Statements {
			if s.OutsideTransaction() {
				found = append(found, k.Report(file, s.Line, "transaction", ""))
			}
		}

		return found
	}

	var work []Statement

	for _, s := range m.Statements {
		if !s.Setting() {
			work = append(work, s)
		}
	}

	switch {
	case len(work) != 1:
		found = append(found, k.Report(file, m.NoTransactionLine, "no-transaction", fmt.Sprintf("the file holds %d statements other than SET", len(work))))
	case !work[0].OutsideTransaction():
		found = append(found, k.Report(file, work[0].Line, "no-transaction", "this statement can run in a transaction"))
	}

	return found
}

// CheckStatements reports the statements squawk misses: SET EXPRESSION on a
// generated column and, for a project whose oldest PostgreSQL is 18, REPACK,
// which 18 does not have, and VACUUM FULL and CLUSTER, which squawk's
// prefer-repack reports only from 19 on.
func (k *Kit) CheckStatements(file, content string, postgres int) []Finding {
	var found []Finding

	for _, s := range ReadMigration(content).Statements {
		w := s.Words

		switch {
		case len(w) > 1 && w[0] == "ALTER" && w[1] == "TABLE" && setExpression(w):
			found = append(found, k.Report(file, s.Line, "set-expression", ""))
		case isCreateViewMissingSecurityInvoker(w):
			found = append(found, k.Report(file, s.Line, "view-security-invoker", ""))
		case postgres >= 19:
		case len(w) > 0 && w[0] == "REPACK":
			found = append(found, k.Report(file, s.Line, "postgres-19", ""))
		case len(w) > 0 && (w[0] == "CLUSTER" || w[0] == "VACUUM" && slices.Contains(w, "FULL")):
			found = append(found, k.Report(file, s.Line, "table-rewrite", ""))
		}
	}

	return found
}

// setExpression reports whether the words hold SET EXPRESSION.
func setExpression(w []string) bool {
	for i := range len(w) - 1 {
		if w[i] == "SET" && w[i+1] == "EXPRESSION" {
			return true
		}
	}

	return false
}

// isCreateViewMissingSecurityInvoker reports whether a statement is a non-materialized
// CREATE [OR REPLACE] [TEMP|TEMPORARY] [RECURSIVE] VIEW without WITH (security_invoker = true)
// before AS. Materialized views do not support security_invoker.
func isCreateViewMissingSecurityInvoker(w []string) bool {
	if len(w) < 3 || w[0] != "CREATE" {
		return false
	}

	i := 1
	if i+1 < len(w) && w[i] == "OR" && w[i+1] == "REPLACE" {
		i += 2
	}
	if i < len(w) && (w[i] == "TEMP" || w[i] == "TEMPORARY") {
		i++
	}
	if i < len(w) && w[i] == "RECURSIVE" {
		i++
	}
	if i >= len(w) || w[i] != "VIEW" {
		return false
	}

	header := w[i+1:]
	if asIdx := slices.Index(header, "AS"); asIdx >= 0 {
		header = header[:asIdx]
	}

	for j := range len(header) {
		if header[j] == "SECURITY_INVOKER" {
			if j+1 < len(header) {
				v := header[j+1]
				if v == "FALSE" || v == "OFF" || v == "0" {
					return true
				}
			}
			return false
		}
	}

	return true
}

// UpDownName reports a name of golang-migrate's layout, which keeps the down
// migration in a file of its own.
func UpDownName(file string) bool {
	return strings.HasSuffix(file, ".up.sql") || strings.HasSuffix(file, ".down.sql")
}

// CheckVersions reports the files of one folder whose goose version another
// file of the folder has too. A name goose cannot read a version from is
// goose validate's to report.
func (k *Kit) CheckVersions(files []string) []Finding {
	byVersion := map[int64][]string{}

	for _, file := range files {
		before, _, ok := strings.Cut(path.Base(file), "_")
		if !ok {
			continue
		}

		if v, err := strconv.ParseInt(before, 10, 64); err == nil {
			byVersion[v] = append(byVersion[v], file)
		}
	}

	var found []Finding

	for v, same := range byVersion {
		if len(same) > 1 {
			for _, file := range same {
				found = append(found, k.Report(file, 0, "migration-version", fmt.Sprintf("version %d is also the version of %s", v, strings.Join(slices.DeleteFunc(slices.Clone(same), func(o string) bool { return o == file }), ", "))))
			}
		}
	}

	return found
}

// ConcurrentTimeout reports whether a squawk timeout finding at a line of a
// migration is on a CONCURRENTLY statement in a NO TRANSACTION file. Such a
// build blocks neither reads nor writes while it runs, and a timeout that
// stops it part way leaves an INVALID index behind (PostgreSQL 19 docs,
// CREATE INDEX, Building Indexes Concurrently), so the kit lifts the two
// timeout rules there and the file sets both timeouts to 0.
func ConcurrentTimeout(content string, line int, rule string) bool {
	if rule != "require-lock-timeout" && rule != "require-statement-timeout" {
		return false
	}

	m := ReadMigration(content)
	if m.Transaction {
		return false
	}

	return slices.ContainsFunc(m.Statements, func(s Statement) bool { return s.Line == line && s.Concurrent() })
}
