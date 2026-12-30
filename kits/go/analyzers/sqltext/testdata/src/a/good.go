package a

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"slices"
	"store"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

func Parameter(r *http.Request, db *sql.DB) error {
	_, err := db.Exec("DELETE FROM users WHERE name = $1", r.FormValue("name"))

	return err
}

const active = "WHERE active"

func Constants(ctx context.Context, conn *pgx.Conn, byName bool) (pgx.Rows, error) {
	text := "SELECT id FROM users " + active + " ORDER BY id"
	if byName {
		text = "SELECT id FROM users " + active + " ORDER BY name"
	}

	return conn.Query(ctx, text)
}

// The callers are held to the rule, and not the function that runs their text.
func Whole(ctx context.Context, conn *pgx.Conn, text string) error { // want Whole:"2 false"
	_, err := conn.Exec(ctx, text)

	return err
}

func Placeholders(ctx context.Context, conn *pgx.Conn, ids []int64, name string) (pgx.Rows, error) {
	marks := make([]string, len(ids))
	args := []any{name}

	for i, id := range ids {
		marks[i] = "$" + strconv.Itoa(i+2)
		args = append(args, id)
	}

	return conn.Query(ctx, "SELECT id FROM users WHERE name = $1 AND id IN ("+strings.Join(marks, ",")+")", args...)
}

func Numbers(ctx context.Context, conn *pgx.Conn, limit int, since time.Time) (pgx.Rows, error) {
	return conn.Query(ctx, fmt.Sprintf("SELECT id FROM users WHERE seen > '%s' LIMIT %d", since.Format(time.RFC3339), limit))
}

func Quoted(ctx context.Context, conn *pgx.Conn, table, name string) error {
	if _, err := conn.Exec(ctx, "TRUNCATE "+pgx.Identifier{table}.Sanitize()); err != nil {
		return err
	}

	_, err := conn.Exec(ctx, "SET app.name = '"+strings.ReplaceAll(name, "'", "''")+"'")

	return err
}

var columns = map[string]string{"id": "id", "newest": "created_at DESC"}

func Listing(ctx context.Context, conn *pgx.Conn, order string) (pgx.Rows, error) {
	column, ok := columns[order]
	if !ok {
		column = "id"
	}

	return conn.Query(ctx, "SELECT id FROM users ORDER BY "+column)
}

func Contained(ctx context.Context, conn *pgx.Conn, order string) (pgx.Rows, error) {
	if !slices.Contains([]string{"id", "name"}, order) {
		order = "id"
	}

	return conn.Query(ctx, "SELECT id FROM users ORDER BY "+order)
}

func Switched(ctx context.Context, conn *pgx.Conn, order string) (pgx.Rows, error) {
	switch order {
	case "id", "name":
	default:
		return nil, nil
	}

	return conn.Query(ctx, "SELECT id FROM users ORDER BY "+order)
}

func Compared(ctx context.Context, conn *pgx.Conn, order string) (pgx.Rows, error) {
	if order != "id" && order != "name" {
		return nil, nil
	}

	return conn.Query(ctx, "SELECT id FROM users ORDER BY "+order)
}

var word = regexp.MustCompile(`^[a-z_]+$`)

func Matched(ctx context.Context, conn *pgx.Conn, order string) (pgx.Rows, error) {
	if !word.MatchString(order) {
		return nil, nil
	}

	return conn.Query(ctx, "SELECT id FROM users ORDER BY "+order)
}

// The owner of the program picks its settings, and the arguments of a constructor.
type Config struct{ Schema string }

type Store struct {
	conn   *pgx.Conn
	schema string
	config Config
}

func NewStore(conn *pgx.Conn, schema string, config Config) *Store { // want NewStore:"1 true"
	return &Store{conn: conn, schema: schema, config: config}
}

func (s *Store) Count(ctx context.Context) (pgx.Rows, error) {
	if _, err := s.conn.Exec(ctx, "SET search_path = "+s.config.Schema); err != nil {
		return nil, err
	}

	return s.conn.Query(ctx, "SELECT count(*) FROM "+s.schema+".users")
}

type state int

func (s state) column() string {
	if s == 0 {
		return "id"
	}

	return "name"
}

func Enum(ctx context.Context, conn *pgx.Conn, by state) (pgx.Rows, error) {
	return conn.Query(ctx, "SELECT id FROM users ORDER BY "+by.column())
}

func dropTable(ctx context.Context, conn *pgx.Conn, table string) error {
	_, err := conn.Exec(ctx, "DROP TABLE "+table)

	return err
}

func Clean(ctx context.Context, conn *pgx.Conn) error {
	for _, table := range []string{"users", "orders"} {
		if err := dropTable(ctx, conn, table); err != nil {
			return err
		}
	}

	return nil
}

// Not a query: the method has the name, and no driver.
type search struct{}

func (search) Query(text string) string { return text } // want Query:"0 false"

func Search(s search, name string) int { return len(s.Query("name:" + name)) }

// OrderBy gets its text from its callers, and those in this package give it a constant.
func OrderBy(column string) string { return " ORDER BY " + column } // want OrderBy:"0 true"

func Sorted(ctx context.Context, conn *pgx.Conn) (pgx.Rows, error) {
	return conn.Query(ctx, "SELECT id FROM users"+OrderBy("id"))
}

// Page only returns a text, also when a part of it comes from another package.
func Page(column string) string { return store.Before(column) + " LIMIT 10" } // want Page:"0 true"

func Known(ctx context.Context, conn *pgx.Conn, order string) (pgx.Rows, error) {
	if _, ok := columns[order]; !ok {
		return nil, nil
	}

	return conn.Query(ctx, "SELECT id FROM users ORDER BY "+order)
}

var allowed = map[string]bool{"id": true, "name": true}

func Allowed(ctx context.Context, conn *pgx.Conn, order string) (pgx.Rows, error) {
	if !allowed[order] {
		return nil, nil
	}

	return conn.Query(ctx, "SELECT id FROM users ORDER BY "+order)
}

func escape(name string) string {
	var b strings.Builder
	b.WriteByte('"')
	for _, r := range name {
		if r == '"' {
			b.WriteRune(r)
		}
		b.WriteRune(r)
	}
	b.WriteByte('"')

	return b.String()
}

func Escaped(ctx context.Context, conn *pgx.Conn, table, order, quotedColumn string) (pgx.Rows, error) { // want Escaped:"4 true"
	table = escape(table)

	return conn.Query(ctx, "SELECT "+quotedColumn+", "+escape("id")+" FROM "+table+" ORDER BY "+escape(order))
}

func Expected(ctx context.Context, conn *pgx.Conn) (pgx.Rows, error) {
	var b strings.Builder
	fmt.Fprint(&b, "active")

	return conn.Query(ctx, "SELECT id FROM users WHERE state = '"+b.String()+"'")
}

type named interface{ Name() string }

// What a package doesn't show passes, but not between single quotes.
func Unknown(ctx context.Context, conn *pgx.Conn, table named, column sql.NullString) (pgx.Rows, error) {
	return conn.Query(ctx, "SELECT id FROM users WHERE state = '"+strconv.Itoa(3)+"' AND "+table.Name()+" = "+column.String)
}

// Every call of the local function is here, with a constant.
func Local(ctx context.Context, conn *pgx.Conn) (pgx.Rows, error) {
	state := func(name string) string { return "state = '" + name + "'" }

	return conn.Query(ctx, "SELECT id FROM users WHERE "+state("active")+" OR "+state("new"))
}

func action(name string) (string, error) {
	switch name {
	case "", "CASCADE", "SET NULL":
		return name, nil
	}

	return "", errors.New("unknown action")
}

func Cased(ctx context.Context, conn *pgx.Conn, name string) error {
	onDelete, err := action(name)
	if err != nil {
		return err
	}

	_, err = conn.Exec(ctx, "ALTER TABLE orders ADD FOREIGN KEY (user_id) REFERENCES users ON DELETE "+onDelete)

	return err
}

// The other package wrote both.
func Theirs(ctx context.Context, conn *pgx.Conn, text string) (pgx.Rows, error) {
	node := store.Parse(text)

	return conn.Query(ctx, "SELECT id FROM users WHERE state IN ('"+strings.Join(store.States(), "', '")+"') "+node.Op+" name = $1", node.Term)
}

// A verb with a number names its argument.
func Numbered(ctx context.Context, conn *pgx.Conn, table named) (pgx.Rows, error) {
	return conn.Query(ctx, fmt.Sprintf("SELECT '%[2]s', id -- don't stop\n FROM %[1]s WHERE state = '%[2]s'", table.Name(), "active"))
}

var literal = strings.NewReplacer("\x00", "", `'`, `''`)

// The replacer escapes each quote of the text.
func ByReplacer(ctx context.Context, conn *pgx.Conn, name string) (pgx.Rows, error) {
	return conn.Query(ctx, "SELECT id FROM users WHERE name = '"+literal.Replace(name)+"'")
}
