// Package query is the kit's template for SQL whose text changes: a filter that is there or not, a
// sort order, the name of a table. Copy both files into your project as they are.
//
// A SQL holds text that was written in the code, and names that Name puts in quotes. The compiler
// refuses the rest, so a value can't become part of a query, and goes in as a parameter:
//
//	filters := []query.SQL{query.Text("active")}
//	if name != "" {
//		filters = append(filters, query.Text("name = @name"))
//	}
//	text := query.Join(" WHERE ", query.Text("SELECT id FROM users"), query.Join(" AND ", filters...))
//	rows, err := db.Query(ctx, text.String(), pgx.NamedArgs{"name": name})
//
// `coding-kit -sqltext.strict` holds every query of the project to text that was written in the
// code, or a SQL.
package query

import "strings"

// written has no name outside this package, so only a constant becomes one.
type written string

// SQL is a part of a query, or all of it.
type SQL struct{ text string }

// Text returns text that was written in the code.
func Text(text written) SQL { return SQL{string(text)} }

// Name returns the name of a table or a column in the quotes of PostgreSQL and SQLite. They make
// any name safe where a name goes, and not inside a text such as '…' or $$ … $$.
func Name(name string) SQL {
	name = strings.ReplaceAll(name, "\x00", "")

	return SQL{`"` + strings.ReplaceAll(name, `"`, `""`) + `"`}
}

// Join returns the parts with the text between them.
func Join(between written, parts ...SQL) SQL {
	texts := make([]string, len(parts))
	for i, p := range parts {
		texts[i] = p.text
	}

	return SQL{strings.Join(texts, string(between))}
}

// String returns the text, for the call that runs the query.
func (s SQL) String() string { return s.text }
