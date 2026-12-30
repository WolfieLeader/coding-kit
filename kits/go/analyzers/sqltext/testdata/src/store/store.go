// Package store has the functions that package a calls.
package store

import (
	"context"
	"database/sql"
	"fmt"
	"net"
	"net/http"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"
)

// Run is our own wrapper: its callers are held to the rule.
func Run(ctx context.Context, conn *pgx.Conn, text string) error { // want Run:"2 false"
	_, err := conn.Exec(ctx, text)

	return err
}

// Delete joins the filter to the text, whoever calls it.
func Delete(ctx context.Context, conn *pgx.Conn, table, name string) error {
	_, err := conn.Exec(ctx, "DELETE FROM "+table) // want `table becomes part of the query's text`
	_ = name

	return err
}

// Purge gets a piece of the query, and its callers are held to the rule.
func Purge(ctx context.Context, conn *pgx.Conn, where string) error { // want Purge:"2 true"
	_, err := conn.Exec(ctx, "DELETE FROM users WHERE "+where)

	return err
}

// ByName returns text for a query, which is judged where it is used.
func ByName(name string) string { return "name = '" + name + "'" } // want ByName:"0 true"

// Lower returns what it is given.
func Lower(name string) string { return name } // want Lower:"0 false"

// Where is a piece of a query: whoever fills it is held to the rule.
type Where struct{ SQL string }

// Filter is what a caller asks for.
type Filter struct {
	Name  string
	Order string
}

// Find shows that a struct from a caller is the caller's text.
func Find(ctx context.Context, conn *pgx.Conn, f Filter) (pgx.Rows, error) {
	return conn.Query(ctx, fmt.Sprintf("SELECT id FROM users ORDER BY %s", f.Order)) // want `f.Order becomes part of the query's text`
}

// Message is what the caller of an RPC fills in.
type Message struct{ name string }

func (*Message) ProtoReflect()     {}
func (m *Message) GetName() string { return m.name } // want GetName:"0"

// Before returns a piece of the query in Oldest, and in others.
func Before(expr string) string { return " ORDER BY " + expr } // want Before:"0 true" Before:"^&\\{0\\}$"

func Oldest(ctx context.Context, conn *pgx.Conn) (pgx.Rows, error) {
	return conn.Query(ctx, "SELECT id FROM users"+Before("created_at"))
}

var states = []string{"active", "new"}

// States is a list that this package wrote.
func States() []string { return states } // want States:"0"

// Label joins what it doesn't know.
func Label(row *sql.Row) string {
	var name string
	_ = row.Scan(&name)

	return "state_" + name
}

// Node is a part of a parsed search. Only this package fills Op, with a constant.
type Node struct {
	Op   string // want Op:"^&\\{2\\}$"
	Not  string // want Not:"^&\\{2\\}$"
	Term string
}

// Parse reads a search.
func Parse(text string) Node {
	if text == "" {
		return Node{Op: "OR", Not: "NOT"}
	}

	return Node{Op: "AND", Term: text}
}

// User has a name that someone gave to NewUser.
type User struct{ name string }

func NewUser(name string) *User { return &User{name} }

func (u *User) Name() string { return u.name }

// Range has the fields of a type that another package declares.
type Range net.IPNet

func All() Range { return Range{IP: net.IPv4zero} }

// Param returns a part of the request, and says so to the packages that call it.
func Param(r *http.Request, name string) string { return r.FormValue(name) } // want Param:"^&\\{4\\}$"

type key struct{}

// Tenant returns what this program put in the context.
func Tenant(ctx context.Context) string {
	name, _ := ctx.Value(key{}).(string)

	return name
}

// Page gets the request and returns a constant.
func Page(r *http.Request) string { // want Page:"^&\\{0\\}$"
	if r.FormValue("page") == "large" {
		return "100"
	}

	return "10"
}

// Tree holds itself, and Walk has no query.
type Tree map[string]Tree

func Walk(tree Tree, nodes []Nodes) {}

type Nodes []Nodes

func three() (string, string, string) { return "", "", "" }

func two() ([]string, string) { return nil, "" }

func Spread(ctx context.Context, conn *pgx.Conn) {
	conn.Exec(ctx, strings.ReplaceAll(three())+fmt.Sprint())
	fmt.Println(slices.Contains(two()))
}

// Fatal logs and ends the program, as in logrus.
func Fatal(args ...any) {}

// Table and Settings are ours, or the program owner's.
var Table = "users"

type Settings struct{ Schema string }

// Number gets the request and returns no text.
func Number(r *http.Request) int { return len(r.FormValue("page")) }

// Named returns a constant, and then a part of the request.
func Named(r *http.Request) (string, string) { return "users", r.FormValue("name") } // want Named:"^&\\{0\\}$"

// EscapeText doubles the quotes for a text that its caller puts between single quotes.
func EscapeText(text string) string { return strings.ReplaceAll(text, "'", "''") } // want EscapeText:"0 false"

// QuoteName returns a name between double quotes.
func QuoteName(name string) string { return `"` + strings.ReplaceAll(name, `"`, `""`) + `"` } // want QuoteName:"0"
