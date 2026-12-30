package a

import (
	"bufio"
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"slices"
	"store"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
)

// Who fills what a query is joined from.
var Schema string

var Kind = "admin"

func Ours(r *http.Request, db *sql.DB, settings store.Settings) {
	db.Query("SELECT id FROM " + Schema + "." + store.Table + " WHERE kind = '" + Kind + "'")
	db.Query("SELECT id FROM " + settings.Schema + ".users LIMIT " + fmt.Sprint(store.Number(r)))
}

func OpenStore(db *sql.DB, table string) { db.Exec("CREATE TABLE " + table) } // want OpenStore:"1 true"

type Policy struct{ Role string } // want Role:"^&\\{0\\}$"

func Allow(db *sql.DB, role string) {
	db.Exec("SET ROLE " + Policy{Role: role}.Role)
}

func Kept(c *gin.Context, db *sql.DB) { db.Exec("SET search_path TO " + c.GetString("tenant")) }

func File(f *os.File, db *sql.DB) { // want File:"0 false"
	line, _ := bufio.NewReader(f).ReadString('\n')
	db.Exec("INSERT INTO lines " + line)
}

func choose(r *http.Request, order *string) {
	*order = "id"
	if r.FormValue("order") == "name" {
		*order = "name"
	}
}

func Chosen(r *http.Request, db *sql.DB) {
	var order string
	choose(r, &order)
	db.Query("SELECT id FROM users ORDER BY " + order)
}

type user struct{ Name string } // want Name:"^&\\{2\\}$"

func Encoded(w io.Writer, db *sql.DB) {
	row := user{Name: "id"}
	json.NewEncoder(w).Encode(&row)
	db.Query("SELECT id FROM users ORDER BY " + row.Name)
}

// Each of these is somebody else's text.
type event struct{ Order string }

func Consumed(db *sql.DB, message []byte) error { // want Consumed:"1 false"
	var in event
	if err := json.Unmarshal(message, &in); err != nil {
		return err
	}

	_, err := db.Query("SELECT id FROM users ORDER BY " + in.Order) // want `in.Order becomes part`

	return err
}

type Name string

func (n Name) Find(db *sql.DB) {
	db.Query("SELECT id FROM users WHERE name = '" + string(n) + "'") // want `string\(n\) becomes part`
}

func sortedBy(db *sql.DB, order string) {
	db.Query("SELECT id FROM users ORDER BY " + order) // want `order becomes part`
}

var pages = map[string]func(*sql.DB, string){"sorted": sortedBy}

type item struct{ name string }

func Items(r *http.Request, db *sql.DB) {
	for _, i := range []*item{{name: r.FormValue("name")}} {
		db.Query("SELECT id FROM users ORDER BY " + i.name) // want `i.name becomes part`
	}
}

func Second(r *http.Request, db *sql.DB) {
	_, name := store.Named(r)
	db.Query("SELECT id FROM users ORDER BY " + name) // want `name becomes part`
}

func PassedOn(ctx context.Context, conn *pgx.Conn, order string) error {
	return store.Purge(ctx, conn, order) // want `order becomes part`
}

func WrittenOut(db *sql.DB, order string) {
	var text strings.Builder
	io.WriteString(&text, "SELECT id FROM users ORDER BY ")
	io.WriteString(&text, order) // want `order becomes part`
	db.Query(text.String())
}

func Replaced(db *sql.DB, order string) {
	db.Query(strings.NewReplacer("$order", order).Replace("SELECT id FROM users ORDER BY $order")) // want `strings.NewReplacer\("\$order", order\) becomes part`
	db.Query("SELECT id FROM users ORDER BY " + strings.ReplaceAll(order, ";", ";;"))              // want `strings.ReplaceAll\(order, ";", ";;"\) becomes part`
}

// The third quote opens a value, and the second one closes it.
func Between(db *sql.DB, kind string, row *sql.Row) {
	var name string
	row.Scan(&name)
	db.Query("SELECT id FROM users WHERE kind = '" + Kind + "' AND name = '" + name + "'") // want `name becomes part`
	db.Query("SELECT id FROM users WHERE kind = '" + Kind + "' ORDER BY " + name)
}

// What a check covers.
func InElse(db *sql.DB, order, by string) {
	if order == "id" {
		db.Query("SELECT id FROM users ORDER BY " + order)
	} else {
		db.Query("SELECT id FROM users ORDER BY " + order) // want `order becomes part`
	}

	if order != "id" || by != "name" {
		return
	}

	db.Query("SELECT " + by + " FROM users ORDER BY " + order)
}

func OneOfTwo(db *sql.DB, order, by string) {
	if order != "id" && by != "name" {
		return
	}

	db.Query("SELECT id FROM users ORDER BY " + order) // want `order becomes part`
}

func BothFine(db *sql.DB, order, by string) {
	if validName(order) && validName(by) {
		db.Query("SELECT " + by + " FROM users ORDER BY " + order)

		return
	}

	db.Query("SELECT " + by + " FROM users ORDER BY " + order) // want `by becomes part` `order becomes part`
}

func parseOrder(name string) string {
	if name == "id" {
		return name
	}

	return ""
}

func ParsedToNothing(db *sql.DB, order string) {
	if parseOrder(order) == "" {
		return
	}

	db.Query("SELECT id FROM users ORDER BY " + order)
}

func SeenBefore(db *sql.DB, orders, theirs []string) {
	seen := map[string]bool{}

	for _, order := range orders {
		if seen[order] || !slices.Contains(theirs, order) {
			continue
		}

		seen[order] = true
		db.Query("SELECT id FROM users ORDER BY " + order) // want `order becomes part`
	}
}

func InsideFunction(db *sql.DB, order string) {
	check := func() {
		if !validName(order) {
			return
		}
	}
	check()
	db.Query("SELECT id FROM users ORDER BY " + order) // want `order becomes part`
}

// Nothing to report here, and nothing to stop at.
func names(yield func(string) bool) { yield("id") }

func queryAndRow() (string, *sql.Row) { return "SELECT 1", nil }

func WriteString() {}

func Odd(ctx context.Context, conn *pgx.Conn, db *sql.DB, order string) {
	db.Query("SELECT " + strings.Join(slices.Collect(names), ", ") + fmt.Sprint(5))
	db.Query(queryAndRow())
	db.QueryContext(contextAndQuery())
	store.Run(contextConnAndText())
	WriteString()

	if validName(order) {
	} else {
		return
	}

	to := &order
	if !validName(order) {
		return
	}

	*to = "id"
	db.Query("SELECT id FROM users ORDER BY " + order)
}

func contextAndQuery() (context.Context, string) { return nil, "SELECT 1" }

func contextConnAndText() (context.Context, *pgx.Conn, string) { return nil, nil, "SELECT 1" }

func twoTexts() (string, string) { return "SELECT 1", "" }

func joinTexts(a, b string) string { return a + b }

func fromTwo(ctx context.Context, db *sql.DB) {
	_, _ = db.QueryContext(ctx, joinTexts(twoTexts()))
}

func numbered(ctx context.Context, conn *pgx.Conn, table named) {
	conn.Query(ctx, fmt.Sprintf("SELECT %[2]s FROM users WHERE state = '%[1]s'", table.Name(), "id")) // want `table.Name\(\) becomes part`
}

// Postgres reads a backslash as a letter.
var halfLiteral = strings.NewReplacer(`\`, `\\`, `'`, `\'`)

func halfEscaped(ctx context.Context, conn *pgx.Conn, r *http.Request) {
	conn.Query(ctx, "SELECT id FROM users WHERE name = '"+halfLiteral.Replace(r.FormValue("name"))+"'") // want `becomes part`
	conn.Query(ctx, "SELECT id FROM users WHERE name = "+literal.Replace(r.FormValue("name")))          // want `becomes part`
}
