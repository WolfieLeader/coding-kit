package a

import (
	"bufio"
	"bytes"
	"context"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"net/http"
	"net/mail"
	"net/url"
	"slices"
	"store"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"github.com/gofiber/fiber/v2"
	"github.com/jmoiron/sqlx"
)

// What a function makes of the request is still the request.
func Decoded(r *http.Request, db *sql.DB) {
	name, _ := url.QueryUnescape(r.URL.RawQuery)
	db.Exec("DELETE FROM users WHERE name = '" + name + "'") // want `name becomes part`

	raw, _ := base64.StdEncoding.DecodeString(r.FormValue("cursor"))
	db.Query("SELECT id FROM users WHERE id > '" + string(raw) + "'") // want `string\(raw\) becomes part`

	text, _ := strconv.Unquote(r.FormValue("name"))
	db.Query("SELECT id FROM users WHERE name = '" + text + "'")                                    // want `text becomes part`
	db.Query("SELECT id FROM users WHERE name = '" + strconv.Quote(r.FormValue("name")) + "'")      // want `strconv.Quote\(r.FormValue\("name"\)\) becomes part`
	db.Query("SELECT id FROM users WHERE name = '" + string([]rune(r.FormValue("name"))[:9]) + "'") // want `string\(\[\]rune\(r.FormValue\("name"\)\)\[:9\]\) becomes part`
}

func ReadAll(r *http.Request, db *sql.DB) {
	text, _ := io.ReadAll(io.LimitReader(r.Body, 100))
	db.Exec(string(text)) // want `string\(text\) becomes part`

	lines := bufio.NewScanner(r.Body)
	for lines.Scan() {
		db.Exec(lines.Text()) // want `lines.Text\(\) becomes part`
	}
}

func Columns(r *http.Request, db *sql.DB) {
	var in map[string]any
	json.NewDecoder(r.Body).Decode(&in)

	for column, val := range in {
		db.Exec("UPDATE users SET "+column+" = $1", val) // want `column becomes part`
	}
}

func Unmarshalled(r *http.Request, db *sql.DB) {
	var in map[string]string
	text, _ := io.ReadAll(r.Body)
	json.Unmarshal(text, &in)
	db.Query("SELECT id FROM users ORDER BY " + in["sort"]) // want `in\["sort"\] becomes part`
}

type listInput struct {
	Sort string // want Sort:"^&\\{4\\}$"
	Size int
}

func WithDefault(r *http.Request, db *sql.DB) {
	in := listInput{Sort: "id"}
	json.NewDecoder(r.Body).Decode(&in)
	db.Query("SELECT id FROM users ORDER BY " + in.Sort) // want `in.Sort becomes part`
}

// The owner of the program fills in options, and here it is the request.
type ListOptions struct{ Sort string } // want Sort:"^&\\{4\\}$"

func Options(r *http.Request, db *sql.DB) {
	in := ListOptions{Sort: r.FormValue("sort")}
	db.Query("SELECT id FROM users ORDER BY " + in.Sort) // want `in.Sort becomes part`
}

func Router(c *gin.Context, db *sql.DB) {
	db.Query("SELECT id FROM users ORDER BY " + c.Query("sort")) // want `c.Query\("sort"\) becomes part`
	db.Query("SELECT id FROM " + c.GetString("schema") + ".users")

	var in struct{ Sort string }
	c.ShouldBindJSON(&in)
	db.Query("SELECT id FROM users ORDER BY " + in.Sort) // want `in.Sort becomes part`
}

// Get of Fiber's context reads a header, and Locals what a middleware put there.
func Fiber(c *fiber.Ctx, db *sql.DB) {
	db.Query("SELECT id FROM users ORDER BY " + c.Get("X-Sort")) // want `c.Get\("X-Sort"\) becomes part`
	db.Query("SELECT id FROM " + c.Locals("schema").(string) + ".users")
}

func Helpers(r *http.Request, db *sqlx.DB) {
	var ids []int
	db.Select(&ids, "SELECT id FROM users ORDER BY "+r.FormValue("sort")) // want `r.FormValue\("sort"\) becomes part`
}

func Theirs2(r *http.Request, db *sql.DB) {
	db.Query("SELECT id FROM users ORDER BY " + store.Param(r, "sort")) // want `store.Param\(r, "sort"\) becomes part`
	db.Query("SELECT id FROM " + store.Tenant(r.Context()) + ".users")
	db.Query("SELECT id FROM users LIMIT " + store.Page(r))
}

// The text of an error often repeats the value.
func Failed(r *http.Request, db *sql.DB) {
	_, err := strconv.Atoi(r.FormValue("size"))
	db.Exec("UPDATE jobs SET error = '" + err.Error() + "'")             // want `err.Error\(\) becomes part`
	db.Exec(fmt.Sprintf("UPDATE jobs SET error = '%v'", err))            // want `err becomes part`
	db.Exec("UPDATE jobs SET error = '" + errors.New("a").Error() + "'") // want `errors.New\("a"\).Error\(\) becomes part`
}

// Neither function minds a quote.
func Parsed(r *http.Request, db *sql.DB) {
	link, from, name := r.FormValue("link"), r.FormValue("from"), r.FormValue("name")
	if _, err := url.Parse(link); err != nil {
		return
	}

	if _, err := mail.ParseAddress(from); err != nil || !utf8.ValidString(name) {
		return
	}

	db.Query("SELECT id FROM links WHERE url = '" + link + "'")  // want `link becomes part`
	db.Query("SELECT id FROM users WHERE mail = '" + from + "'") // want `from becomes part`
	db.Query("SELECT id FROM users WHERE name = '" + name + "'") // want `name becomes part`
}

// The check is of another part, of another user, or of another value.
func OtherPart(r *http.Request, db *sql.DB) {
	parts := strings.Split(r.URL.Path, "/")
	if parts[0] != "v1" {
		return
	}

	db.Query("SELECT id FROM " + parts[1]) // want `parts\[1\] becomes part`
	db.Query("SELECT id FROM " + parts[0])
}

func FirstLetter(r *http.Request, db *sql.DB) {
	name := r.FormValue("name")
	switch name[0] {
	case 'a':
	default:
		return
	}

	db.Query("SELECT id FROM " + name) // want `name becomes part`
}

type member struct{ Role string } // want Role:"^&\\{4\\}$"

func OtherMember(r *http.Request, db *sql.DB) {
	me, in := member{Role: r.FormValue("me")}, member{Role: r.FormValue("role")}
	if me.Role != "admin" {
		return
	}

	db.Exec("GRANT " + in.Role + " TO bob") // want `in.Role becomes part`
}

func EitherOne(r *http.Request, db *sql.DB) {
	role, table := r.FormValue("role"), r.FormValue("table")
	if role != "admin" && table != "public" {
		return
	}

	db.Query("SELECT id FROM " + table) // want `table becomes part`
}

func SetLater(r *http.Request, db *sql.DB) {
	order := r.FormValue("order")
	if order != "id" && order != "name" {
		return
	}

	db.Query("SELECT id FROM users ORDER BY " + order)

	order = r.FormValue("then")
	db.Query("SELECT id FROM users ORDER BY " + order) // want `order becomes part`
}

func SetInstead(r *http.Request, db *sql.DB) {
	order := r.FormValue("order")
	if order != "id" {
		order = r.FormValue("then")
	}

	db.Query("SELECT id FROM users ORDER BY " + order) // want `order becomes part`
}

func validName(name string) bool { return name != "" }

func Noticed(r *http.Request, db *sql.DB) {
	name := r.FormValue("name")
	if !validName(name) {
		fmt.Println("odd")
	}

	db.Query("SELECT id FROM " + name) // want `name becomes part`
}

func WrongWay(r *http.Request, db *sql.DB) {
	name, order := r.FormValue("name"), r.FormValue("order")
	if validName(name) {
		return
	}

	if order == "id" || order == "name" {
		return
	}

	db.Query("SELECT id FROM " + name + " ORDER BY " + order) // want `name becomes part` `order becomes part`
}

type label string

func (l label) where() string { return "label = '" + string(l) + "'" } // want `string\(l\) becomes part`

func Receiver(r *http.Request, db *sql.DB) {
	db.Query("SELECT id FROM users WHERE " + label(r.FormValue("label")).where())
}

func Switched2(r *http.Request, db *sql.DB, in any) {
	switch in := in.(type) {
	case string:
		db.Query("SELECT id FROM users WHERE name = '" + in + "'") // want `in becomes part`
	case int:
		db.Query("SELECT id FROM users WHERE age = " + strconv.Itoa(in))
	}
}

var byName = func(name string) string { return "name = '" + name + "'" } // want `name becomes part`

func Functions(r *http.Request, db *sql.DB) {
	db.Query("SELECT id FROM users WHERE " + byName(r.FormValue("name")))

	text := func() string { return "SELECT id FROM " + r.FormValue("table") }() // want `r.FormValue\("table"\) becomes part`
	db.Query(text)

	pick := func(order string) string { return "SELECT id FROM users ORDER BY " + order } // want `order becomes part`
	db.Query(pick(r.FormValue("order")))

	pick = func(string) string { return "SELECT 1" }
	db.Query(pick("id"))

	_ = func() string { return "" }
	db.Query(adder(1)(2))
}

func adder(a int) func(int) string { return func(b int) string { return strconv.Itoa(a + b) } }

func pair(r *http.Request) (string, string) { return "users", r.FormValue("name") }

func both(table, name string) string {
	return "SELECT id FROM " + table + " WHERE name = '" + name + "'" // want `name becomes part`
}

func Spread(r *http.Request, db *sql.DB) { db.Query(both(pair(r))) }

type shop struct{ db *sql.DB }

func (s shop) remove(table string, names ...string) {
	s.db.Exec("DELETE FROM users WHERE name = '" + names[0] + "'") // want `names\[0\] becomes part`
}

func Expressions(r *http.Request, db *sql.DB) {
	shop.remove(shop{db}, "users", r.FormValue("name"))
	(*sql.DB).Query(db, "SELECT id FROM "+r.FormValue("table")) // want `r.FormValue\("table"\) becomes part`
}

func Writers(r *http.Request, db *sql.DB) {
	db.Query(string(fmt.Appendf(nil, "SELECT id FROM users WHERE name = '%s'", r.FormValue("name")))) // want `r.FormValue\("name"\) becomes part`

	var b bytes.Buffer
	b.Write([]byte(r.FormValue("table"))) // want `\[\]byte\(r.FormValue\("table"\)\) becomes part`
	db.Query(b.String())

	first := &strings.Builder{}
	second := first
	second.WriteString("SELECT id FROM " + r.FormValue("table")) // want `r.FormValue\("table"\) becomes part`
	db.Query(first.String())

	text := "SELECT id FROM "
	to := &text
	*to += r.FormValue("table") // want `r.FormValue\("table"\) becomes part`
	db.Query(text)
}

func Templates(r *http.Request, db *sql.DB) {
	db.Query(strings.NewReplacer("{name}", r.FormValue("name")).Replace("SELECT id FROM users WHERE name = '{name}'")) // want `strings.NewReplacer`
	db.Query(strings.ReplaceAll("SELECT id FROM {table}", "{table}", r.FormValue("table")))                            // want `r.FormValue\("table"\) becomes part`
	db.Query(fmt.Sprintf("SELECT id FROM links WHERE url = '%s'", r.URL))                                              // want `r.URL becomes part`
}

func Sequences(r *http.Request, db *sql.DB) {
	for name := range strings.SplitSeq(r.FormValue("names"), ",") {
		db.Query("SELECT id FROM " + name) // want `name becomes part`
	}

	for _, column := range slices.Sorted(maps.Keys(r.URL.Query())) {
		db.Query("SELECT id FROM users ORDER BY " + column) // want `column becomes part`
	}

	names := make(chan string, 1)
	names <- r.FormValue("name")
	name := <-names
	db.Query("SELECT id FROM " + name) // want `name becomes part`
}

type box[T any] struct{ val T }

func (b box[T]) get() T { return b.val }

func Generic(r *http.Request, db *sql.DB) {
	b := box[string]{val: r.FormValue("table")}
	db.Query("SELECT id FROM " + b.get()) // want `b.get\(\) becomes part`
}

func Turns(r *http.Request, db *sql.DB) {
	a, b := r.FormValue("a"), "id"
	for range 2 {
		a, b = b, a
	}

	db.Query("SELECT id FROM users ORDER BY " + a) // want `a becomes part`
	db.Query("SELECT id FROM users ORDER BY " + b) // want `b becomes part`
}

// A list of which one name was skipped still has it.
func Skipped(ctx context.Context, db *sql.DB, columns []string) {
	for _, column := range columns {
		if !validName(column) {
			continue
		}
	}

	db.QueryContext(ctx, "SELECT "+strings.Join(columns, ", ")+" FROM users") // want `columns becomes part`
}
