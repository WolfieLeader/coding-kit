package a

import (
	"database/sql"
	"github.com/jmoiron/sqlx"
	"github.com/uptrace/bun"
	"gorm.io/gorm"
	"net/http"
)

func Fatalf(string) {}

func Ignored(db *sql.DB, a, b, c, d, e, f, g, h string, other bool) {
	if !validName(a) {
		Fatalf("no")
	}
	db.Query("SELECT " + a) // want "a becomes part"
	switch b {
	case "id":
	default:
		break
	}
	db.Query("SELECT " + b) // want "b becomes part"
	_, _ = columns[c]
	db.Query("SELECT " + c) // want "c becomes part"
	_ = validate(d)
	db.Query("SELECT " + d) // want "d becomes part"
	if _, ok := columns[e]; other {
		_ = ok
		return
	}
	db.Query("SELECT " + e) // want "e becomes part"
	if err := validate(f); other {
		_ = err
		return
	}
	db.Query("SELECT " + f) // want "f becomes part"
	if _, ok := columns[g]; !ok {
		db.Query("SELECT " + g) // want "g becomes part"
		return
	}
	if validName(h) || other {
		db.Query("SELECT " + h) // want "h becomes part"
	}
}

func CheckedLater(db *sql.DB, a, b string) {
	_, ok := columns[a]
	if !ok {
		return
	}
	err := validate(b)
	if err != nil {
		return
	}
	db.Query("SELECT " + a + " FROM " + b)
}

func Queries(r *http.Request, x *sqlx.DB, g *gorm.DB, b *bun.DB, q *bun.SelectQuery) {
	text := r.FormValue("text")
	x.NamedExec(text, nil) // want "text becomes part"
	x.PrepareNamed(text)   // want "text becomes part"
	g.Raw(text)            // want "text becomes part"
	g.Exec(text)           // want "text becomes part"
	g.Order(text)          // want "text becomes part"
	g.Where("name = ?", text)
	g.Get(text)
	b.NewRaw(text)                   // want "text becomes part"
	b.ExecContext(r.Context(), text) // want "text becomes part"
	q.Where(text)                    // want "text becomes part"
}

func NotRejected(db *sql.DB, name string) {
	if !validName(name) {
		ignored := 1
		_ = ignored
	}
	db.Query("SELECT " + name) // want "name becomes part"
}

func UnrelatedError(db *sql.DB, name string) {
	if err := validate(name); err != nil {
		_ = err
	}
	db.Query("SELECT " + name) // want "name becomes part"
}
