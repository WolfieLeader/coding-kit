package a

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"store"
	"strings"

	"github.com/jackc/pgx/v5"
)

func Request(r *http.Request, db *sql.DB) error {
	_, err := db.Exec("DELETE FROM users WHERE name = '" + r.FormValue("name") + "'") // want `r.FormValue\("name"\) becomes part of the query's text: send it as a parameter, or pick one of your own constants with it`

	return err
}

func WholeText(r *http.Request, db *sql.DB) error {
	_, err := db.Exec(r.Header.Get("x-query")) // want `r.Header.Get\("x-query"\) becomes part`

	return err
}

func Direct(ctx context.Context, conn *pgx.Conn, name string) error {
	_, err := conn.Exec(ctx, "DELETE FROM users WHERE name = '"+name+"'") // want `name becomes part`

	return err
}

func Returned(ctx context.Context, db *sql.DB, order string) (*sql.Rows, error) {
	return db.QueryContext(ctx, fmt.Sprintf("SELECT id FROM users ORDER BY %s", order)) // want `order becomes part`
}

func Appended(ctx context.Context, conn *pgx.Conn, name string) (pgx.Rows, error) {
	text := "SELECT id FROM users WHERE active"
	if name != "" {
		text += " AND name = '" + name + "'" // want `name becomes part`
	}

	return conn.Query(ctx, text)
}

func filter(name string) string { return "name = '" + name + "'" } // want `name becomes part`

func Helper(ctx context.Context, conn *pgx.Conn, name string) error {
	_, err := conn.Exec(ctx, "DELETE FROM users WHERE "+filter(name))

	return err
}

func run(ctx context.Context, conn *pgx.Conn, text string) error {
	_, err := conn.Exec(ctx, text)

	return err
}

func Wrapper(ctx context.Context, conn *pgx.Conn, name string) error {
	return run(ctx, conn, "DELETE FROM users WHERE name = '"+name+"'") // want `name becomes part`
}

func Built(ctx context.Context, conn *pgx.Conn, name string) error {
	var b strings.Builder
	b.WriteString("DELETE FROM users WHERE name = '")
	b.WriteString(name) // want `name becomes part`
	b.WriteString("'")

	_, err := conn.Exec(ctx, b.String())

	return err
}

func Printed(ctx context.Context, conn *pgx.Conn, name string) error {
	var b bytes.Buffer
	fmt.Fprintf(&b, "DELETE FROM users WHERE name = '%s'", name) // want `name becomes part`

	_, err := conn.Exec(ctx, b.String())

	return err
}

func Joined(ctx context.Context, conn *pgx.Conn, names []string) error {
	_, err := conn.Exec(ctx, "DELETE FROM users WHERE name IN ('"+strings.Join(names, "','")+"')") // want `names becomes part`

	return err
}

func Listed(ctx context.Context, conn *pgx.Conn, names []string) error {
	var where []string
	for _, name := range names {
		where = append(where, "name = '"+name+"'") // want `name becomes part`
	}

	_, err := conn.Exec(ctx, "DELETE FROM users WHERE "+strings.Join(where, " OR "))

	return err
}

func Closure(ctx context.Context, conn *pgx.Conn, name string) error {
	remove := func(where string) error {
		_, err := conn.Exec(ctx, "DELETE FROM users WHERE "+where)

		return err
	}

	return remove("name = '" + name + "'") // want `name becomes part`
}

func Trimmed(ctx context.Context, conn *pgx.Conn, name string) error {
	name = strings.ToLower(strings.TrimSpace(name))
	_, err := conn.Exec(ctx, "DELETE FROM users WHERE name = '"+name+"'") // want `name becomes part`

	return err
}

func Queued(b *pgx.Batch, name string) {
	b.Queue("DELETE FROM users WHERE name = '" + name + "'") // want `name becomes part`
}

func Prepared(ctx context.Context, tx pgx.Tx, order string) error {
	_, err := tx.Prepare(ctx, "sorted", "SELECT id FROM users ORDER BY "+order) // want `order becomes part`

	return err
}

type body struct{ Name string } // want Name:"^&\\{4\\}$"

func Body(r *http.Request, db *sql.DB) error {
	var in body
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		return err
	}

	_, err := db.Exec("DELETE FROM users WHERE name = '" + in.Name + "'") // want `in.Name becomes part`

	return err
}

// A value from the database was somebody's input once.
func SecondOrder(ctx context.Context, conn *pgx.Conn, rows pgx.Rows) error {
	var name string
	if err := rows.Scan(&name); err != nil {
		return err
	}

	_, err := conn.Exec(ctx, "DELETE FROM users WHERE name = '"+name+"'") // want `name becomes part`

	return err
}

type repo struct {
	db    *sql.DB
	order string
}

func (r *repo) SetOrder(order string) { r.order = order }

func (r *repo) list() (*sql.Rows, error) {
	return r.db.Query("SELECT id FROM users ORDER BY " + r.order) // want `r.order becomes part`
}

// The check is of another value, or comes to nothing.
func WrongCheck(ctx context.Context, conn *pgx.Conn, name, order string) error {
	if !slices.Contains([]string{"id", "name"}, name) {
		return nil
	}

	seen := map[string]bool{}
	if seen[order] {
		return nil
	}

	switch order {
	case "id":
	default:
		order += " DESC"
	}

	_, err := conn.Exec(ctx, "SELECT id FROM users ORDER BY "+order) // want `order becomes part`

	return err
}

func OtherPackage(ctx context.Context, conn *pgx.Conn, name string) error {
	if err := store.Run(ctx, conn, "DELETE FROM users WHERE name = '"+name+"'"); err != nil { // want `name becomes part`
		return err
	}

	_, err := conn.Exec(ctx, "DELETE FROM users WHERE "+store.ByName(name)) // want `name becomes part`
	if err != nil {
		return err
	}

	_, err = conn.Exec(ctx, "SELECT id FROM users ORDER BY "+store.Lower(name)) // want `store.Lower\(name\) becomes part`

	return err
}

// Remove runs its text in the other package, and returns one too.
func Remove(ctx context.Context, conn *pgx.Conn, order string) (string, error) { // want Remove:"0"
	return "done", store.Run(ctx, conn, "SELECT id FROM users ORDER BY "+order) // want `order becomes part`
}

func Purged(r *http.Request, conn *pgx.Conn) error {
	return store.Purge(r.Context(), conn, r.FormValue("where")) // want `r.FormValue\("where"\) becomes part`
}

func RPC(ctx context.Context, conn *pgx.Conn, req *store.Message) error {
	_, err := conn.Exec(ctx, req.GetName()) // want `req.GetName\(\) becomes part`

	return err
}

func Named(ctx context.Context, conn *pgx.Conn, name sql.NullString) error {
	_, err := conn.Exec(ctx, "DELETE FROM users WHERE name = '"+name.String+"'") // want `name.String becomes part`

	return err
}

func Address(r *http.Request, db *sql.DB) error {
	_, err := db.Exec(r.URL.RawQuery) // want `r.URL.RawQuery becomes part`

	return err
}

func Callback(ctx context.Context, conn *pgx.Conn, each func(func(string) error) error) error {
	return each(func(name string) error {
		_, err := conn.Exec(ctx, "DELETE FROM users WHERE name = '"+name+"'") // want `name becomes part`

		return err
	})
}

// A lookup that nothing depends on is no check.
func Labelled(ctx context.Context, conn *pgx.Conn, order string) (string, error) { // want Labelled:"0"
	labels := map[string]string{"id": "Number"}
	label := labels[order]
	_, err := conn.Exec(ctx, "SELECT id FROM users ORDER BY "+order) // want `order becomes part`

	return label, err
}

func Compares(ctx context.Context, conn *pgx.Conn, order, last, column, table string) error {
	if order != "id" {
		last = "id"
	}

	if column == "id" {
		return nil
	}

	if table != last {
		return nil
	}

	_, err := conn.Exec(ctx, "SELECT "+column+" FROM "+table+" ORDER BY "+order) // want `column becomes part` `table becomes part` `order becomes part`

	return err
}

func Added(ctx context.Context, conn *pgx.Conn, order string) (pgx.Rows, error) {
	text := "SELECT id FROM users ORDER BY "
	text += order // want `order becomes part`

	return conn.Query(ctx, text)
}

func Interface(ctx context.Context, conn *pgx.Conn, by named) error {
	if _, err := conn.Exec(ctx, "DELETE FROM users WHERE name = '"+by.Name()+"'"); err != nil { // want `by.Name\(\) becomes part`
		return err
	}

	_, err := conn.Exec(ctx, fmt.Sprintf("DELETE FROM users WHERE age > %d AND name = '%s'", 3, by.Name())) // want `by.Name\(\) becomes part`

	return err
}

func addName(text *string, name string) {
	*text += " AND name = '" + name + "'" // want `name becomes part`
}

func Pointer(ctx context.Context, conn *pgx.Conn, name string) (pgx.Rows, error) {
	text := "SELECT id FROM users WHERE active"
	addName(&text, name)

	return conn.Query(ctx, text)
}

// The other method holds the order against a constant, and this one doesn't.
func (r *repo) isDefault() bool {
	if r.order != "id" {
		return false
	}

	return true
}

func (r *repo) sorted(order string) (*sql.Rows, error) {
	return r.db.Query("SELECT id FROM users ORDER BY " + order) // want `order becomes part`
}

func Expression(r *repo, order string) (*sql.Rows, error) {
	if (*repo).isDefault(r) {
		return (*repo).sorted(r, "id")
	}

	return (*repo).sorted(r, order)
}

// Row is filled here, and maybe elsewhere too.
type Row struct{ Name string } // want Name:"^&\\{2\\}$"

func Rows(ctx context.Context, conn *pgx.Conn, row Row) error {
	if row == (Row{Name: "root"}) {
		return nil
	}

	_, err := conn.Exec(ctx, "DELETE FROM users WHERE name = '"+row.Name+"'") // want `row.Name becomes part`

	return err
}

func Underscored(ctx context.Context, conn *pgx.Conn, name string) error {
	_, err := conn.Exec(ctx, "DROP TABLE "+strings.ReplaceAll(name, " ", "_")) // want `strings.ReplaceAll\(name, " ", "_"\) becomes part`

	return err
}

func Bytes(ctx context.Context, conn *pgx.Conn, raw []byte) error {
	_, err := conn.Exec(ctx, "DROP TABLE "+string(raw)) // want `string\(raw\) becomes part`

	return err
}

func Keys(ctx context.Context, conn *pgx.Conn, names map[string]int) error {
	for name := range names {
		if _, err := conn.Exec(ctx, "DROP TABLE "+name); err != nil { // want `name becomes part`
			return err
		}
	}

	return nil
}

type querier interface {
	Query(query string, args ...any) (*sql.Rows, error)
}

func OwnInterface(q querier, order string) (*sql.Rows, error) {
	return q.Query("SELECT id FROM users ORDER BY " + order) // want `order becomes part`
}

// The text of a query, by its name, is the other package's to hold to the rule.
func Piece(ctx context.Context, conn *pgx.Conn, name string) error {
	where := store.Where{SQL: "name = $1"}
	_, err := conn.Exec(ctx, "DELETE FROM users WHERE "+where.SQL, name)

	return err
}

func LocalFunction(ctx context.Context, conn *pgx.Conn, name string) (pgx.Rows, error) {
	state := func(text string) string { return "state = '" + text + "'" } // want `text becomes part`

	return conn.Query(ctx, "SELECT id FROM users WHERE "+state(name))
}

// Who calls the function that we give away is not known.
func GivenAway(ctx context.Context, conn *pgx.Conn, each func(func(string) string) string) (pgx.Rows, error) {
	return conn.Query(ctx, "SELECT id FROM users WHERE "+each(func(text string) string {
		_, _ = conn.Exec(ctx, "DELETE FROM users WHERE state = '"+text+"'") // want `text becomes part`

		return ""
	}))
}

// The first case is any text that is equal to another text of the caller.
func CasedByCaller(ctx context.Context, conn *pgx.Conn, name, other string) error {
	switch name {
	case other:
		_, err := conn.Exec(ctx, "DROP TABLE "+name) // want `name becomes part`

		return err
	case "users":
		name = other
	}

	_, err := conn.Exec(ctx, "DROP INDEX "+name) // want `name becomes part`

	return err
}

// The default is every other text.
func CasedByDefault(ctx context.Context, conn *pgx.Conn, name string) error {
	switch name {
	case "users", "":
		return nil
	default:
		_, err := conn.Exec(ctx, "DROP TABLE "+name) // want `name becomes part`
		if err != nil {
			panic(err)
		}
	}

	return nil
}

func TheirTerm(ctx context.Context, conn *pgx.Conn, text string) (pgx.Rows, error) {
	return conn.Query(ctx, "SELECT id FROM users WHERE "+store.Parse(text).Term) // want `store.Parse\(text\).Term becomes part`
}

func TheirLabel(ctx context.Context, conn *pgx.Conn, row *sql.Row) (pgx.Rows, error) {
	return conn.Query(ctx, "SELECT id FROM users WHERE label = '"+store.Label(row)+"'") // want `store.Label\(row\) becomes part`
}

// The other package fills it with a constant, and this one with a value from its caller.
func OverTheirs(ctx context.Context, conn *pgx.Conn, not string) (pgx.Rows, error) {
	node := store.Node{Not: not}

	return conn.Query(ctx, "SELECT id FROM users WHERE "+node.Not+" name = ''") // want `node.Not becomes part`
}

func TheirName(ctx context.Context, conn *pgx.Conn, user *store.User) (pgx.Rows, error) {
	return conn.Query(ctx, "SELECT id FROM users WHERE name = '"+user.Name()+"'") // want `user.Name\(\) becomes part`
}

// The name of the field says SQL, and this package joined a value into it.
func TheirPiece(ctx context.Context, conn *pgx.Conn, name string) error {
	where := store.Where{SQL: "name = '" + name + "'"} // want `name becomes part`
	_, err := conn.Exec(ctx, "DELETE FROM users WHERE "+where.SQL)

	return err
}
