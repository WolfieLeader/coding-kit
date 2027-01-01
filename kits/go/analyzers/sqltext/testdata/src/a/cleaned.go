package a

import (
	"conf"
	"context"
	"regexp"
	"strings"

	"github.com/jackc/pgx/v5"
)

var fields = []string{"id", "name"}

func listContains(s string, list []string) bool {
	for _, one := range list {
		if one == s {
			return true
		}
	}

	return false
}

// A helper of the program's own can look for a value in a list too.
func OwnContains(ctx context.Context, conn *pgx.Conn, order string) (pgx.Rows, error) {
	if !listContains(order, fields) {
		order = "id"
	}

	return conn.Query(ctx, "SELECT id FROM users ORDER BY "+order)
}

// The answer stands in a variable, and means no.
func OwnContainsLater(ctx context.Context, conn *pgx.Conn, order string) (pgx.Rows, error) {
	isOther := !listContains(order, fields)

	sort := "id"
	if !isOther {
		sort = "users." + order
	}

	return conn.Query(ctx, "SELECT id FROM users ORDER BY "+sort)
}

func WrongContainsLater(ctx context.Context, conn *pgx.Conn, order string) (pgx.Rows, error) {
	isOther := !listContains(order, fields)

	sort := "id"
	if isOther {
		sort = "users." + order // want "order becomes part of the query's text"
	}

	return conn.Query(ctx, "SELECT id FROM users ORDER BY "+sort)
}

var moreFields = []string{"id", "age"}

// Each list that the package gives it is one of its own.
func listed(order string, known []string) string {
	if !listContains(order, known) {
		order = "id"
	}

	return " ORDER BY " + order
}

func wrongListed(order string, known []string) string {
	if !listContains(order, known) {
		order = "id"
	}

	return " ORDER BY " + order // want "order becomes part of the query's text"
}

func ListedByOwn(ctx context.Context, conn *pgx.Conn, order string, sent []string) (pgx.Rows, error) {
	for _, part := range []string{listed(order, fields), listed(order, moreFields), listed("", nil)} {
		if rows, err := conn.Query(ctx, "SELECT id FROM users"+part); err == nil {
			return rows, nil
		}
	}

	if rows, err := conn.Query(ctx, "SELECT id FROM users"+wrongListed(order, fields)); err == nil {
		return rows, nil
	}

	return conn.Query(ctx, "SELECT id FROM users"+wrongListed(order, sent))
}

// A part of the text is enough for it, whatever its name says.
func containsAny(s string, list []string) bool {
	for _, one := range list {
		if strings.Contains(s, one) {
			return true
		}
	}

	return false
}

func WrongPart(ctx context.Context, conn *pgx.Conn, order string) (pgx.Rows, error) {
	if !containsAny(order, fields) {
		order = "id"
	}

	return conn.Query(ctx, "SELECT id FROM users ORDER BY "+order) // want "order becomes part of the query's text"
}

func prefixInList(s string, list []string) bool {
	for _, one := range list {
		if len(s) >= len(one) && s[:len(one)] == one {
			return true
		}
	}

	return false
}

func WrongPrefix(ctx context.Context, conn *pgx.Conn, order string) (pgx.Rows, error) {
	if !prefixInList(order, fields) {
		order = "id"
	}

	return conn.Query(ctx, "SELECT id FROM users ORDER BY "+order) // want "order becomes part of the query's text"
}

func notInList(s string, list []string) bool {
	for _, one := range list {
		if one == s {
			return false
		}
	}

	return true
}

// The helper says the opposite of what its last words say.
func WrongNotInList(ctx context.Context, conn *pgx.Conn, order string) (pgx.Rows, error) {
	if !notInList(order, fields) {
		order = "id"
	}

	return conn.Query(ctx, "SELECT id FROM users ORDER BY "+order) // want "order becomes part of the query's text"
}

// The caller sends the list too.
func WrongContains(ctx context.Context, conn *pgx.Conn, order string, sent []string) (pgx.Rows, error) {
	if !listContains(order, sent) {
		order = "id"
	}

	return conn.Query(ctx, "SELECT id FROM users ORDER BY "+order) // want "order becomes part of the query's text"
}

var (
	noName  = regexp.MustCompile(`[^\w.]+`)
	noSlug  = regexp.MustCompile(`[^a-zA-Z0-9_\-]+`)
	noQuote = regexp.MustCompile(`[^\w']`)
	spaces  = regexp.MustCompile(`\s+`)
)

// Only letters, digits and a few signs are left, and none of them ends a name or a text.
func Cleaned(ctx context.Context, conn *pgx.Conn, column string) (pgx.Rows, error) {
	return conn.Query(ctx, "SELECT id FROM users WHERE "+noName.ReplaceAllString(column, "")+" IS NOT NULL")
}

// Between quotes a dash is one letter of the name. Outside of them two start a comment, and the rest of the query is gone.
func CleanedSlug(ctx context.Context, conn *pgx.Conn, slug string) (pgx.Rows, error) {
	return conn.Query(ctx, "SELECT id FROM users WHERE slug = '"+noSlug.ReplaceAllString(slug, "")+"'")
}

func WrongCleanedSlug(ctx context.Context, conn *pgx.Conn, slug string) (pgx.Rows, error) {
	return conn.Query(ctx, "SELECT id FROM users WHERE "+noSlug.ReplaceAllString(slug, "")+" = 1 AND team = 2") // want "becomes part of the query's text"
}

func WrongCleaned(ctx context.Context, conn *pgx.Conn, column string) (pgx.Rows, error) {
	if _, err := conn.Exec(ctx, "SET app.column = '"+noQuote.ReplaceAllString(column, "")+"'"); err != nil { // want "becomes part of the query's text"
		return nil, err
	}

	return conn.Query(ctx, "SELECT id FROM users ORDER BY "+spaces.ReplaceAllString(column, " ")) // want "becomes part of the query's text"
}

// A method makes it of what the owner filled in.
func SettingOfMethod(ctx context.Context, conn *pgx.Conn, c *conf.Config) (pgx.Rows, error) {
	return conn.Query(ctx, "SELECT id FROM read_parquet('"+c.EventsDir()+"/*.parquet')")
}

func WrongSettingOfMethod(ctx context.Context, conn *pgx.Conn, c *conf.Config, name string) (pgx.Rows, error) {
	return conn.Query(ctx, "SELECT id FROM read_parquet('"+c.DirOf(name)+"/*.parquet')") // want "becomes part of the query's text"
}
