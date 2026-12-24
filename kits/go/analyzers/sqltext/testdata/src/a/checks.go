package a

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log"
	"net/http"
	"slices"
	"strings"
)

func Fallback(ctx context.Context, db *sql.DB, order, direction, by string) {
	if order != "name" && order != "id" {
		order = "id"
	}

	if direction != "DESC" {
		direction = "ASC"
	}

	switch by {
	case "month", "year":
	default:
		by = "year"
	}

	db.QueryContext(ctx, "SELECT "+by+" FROM users ORDER BY "+order+" "+direction)
}

func Stops(ctx context.Context, db *sql.DB, order, table, by string) {
	if order != "id" {
		panic("unknown order")
	}

	switch table {
	case "users":
	default:
		log.Fatalf("unknown table %s", table)
	}

	if by == "" || !validName(by) {
		return
	}

	db.QueryContext(ctx, "SELECT "+by+" FROM "+table+" ORDER BY "+order)
}

func Inside(ctx context.Context, db *sql.DB, order, table, by string) {
	if order == "id" || order == "name" {
		db.QueryContext(ctx, "SELECT id FROM users ORDER BY "+order)
	}

	if validName(table) {
		db.QueryContext(ctx, "SELECT id FROM "+table)
	} else if validName(by) {
		db.QueryContext(ctx, "SELECT id FROM users ORDER BY "+by)
	} else {
		return
	}
}

// In the else, the word is one of the three.
func Else(ctx context.Context, db *sql.DB, word, name string) {
	op := "AND"
	if word != "AND" && word != "OR" && word != "NOT" {
		fmt.Println(word)
	} else {
		op = word
	}

	db.QueryContext(ctx, "SELECT id FROM users WHERE active "+op+" name = $1", name)
}

var errStopped = errors.New("stopped")

func Stopped(ctx context.Context, db *sql.DB) {
	db.QueryContext(ctx, "SELECT id FROM jobs WHERE error NOT IN ('"+errStopped.Error()+"', '"+sql.ErrNoRows.Error()+"')")
}

func orders() []string { return []string{"id", "name"} }

func Lists(ctx context.Context, db *sql.DB, order, by string) error {
	if !slices.Contains(orders(), order) {
		return errors.New("unknown order")
	}

	if slices.Index([]string{"month", "year"}, by) < 0 {
		return errors.New("unknown time")
	}

	_, err := db.QueryContext(ctx, "SELECT "+by+" FROM users ORDER BY "+order)

	return err
}

// Every column passed, or the function ended.
func Each(ctx context.Context, db *sql.DB, columns, names []string) error {
	for _, column := range columns {
		if !allowed[column] {
			return fmt.Errorf("unknown column %q", column)
		}
	}

	for _, name := range names {
		if err := validate(name); err != nil {
			return err
		}
	}

	_, err := db.QueryContext(ctx, "SELECT "+strings.Join(columns, ", ")+" FROM "+strings.Join(names, ", "))

	return err
}

func validate(name string) error {
	if name == "" {
		return errors.New("no name")
	}

	return nil
}

func Collected(ctx context.Context, db *sql.DB, table string) error {
	var problems []error
	if err := validate(table); err != nil {
		problems = append(problems, err)
	}

	if len(problems) > 0 {
		return errors.Join(problems...)
	}

	_, err := db.QueryContext(ctx, "SELECT id FROM "+table)

	return err
}

func Number[T int | int64](ctx context.Context, db *sql.DB, id T) {
	db.QueryContext(ctx, fmt.Sprintf("SELECT id FROM users WHERE id = '%v'", id))
}

type sorting string

func (s sorting) valid() bool { return s == "id" || s == "name" }

func Method(r *http.Request, db *sql.DB) {
	by := sorting(r.FormValue("sort"))
	if !by.valid() {
		return
	}

	db.Query("SELECT id FROM users ORDER BY " + string(by))
}

// The set of columns only grows by what passed.
func Grown(r *http.Request, db *sql.DB) {
	columns := []string{r.FormValue("first")}
	if !slices.Contains(orders(), columns[0]) {
		return
	}

	columns[0] = strings.ToLower(columns[0])
	db.Query("SELECT " + columns[0] + " FROM users")
}

// Each line builds on the one before it, and the walk goes by each of them once.
func Long(ctx context.Context, db *sql.DB, columns string) {
	if !validName(columns) {
		return
	}

	columns = strings.TrimSpace(columns) + strings.ToLower(columns)
	columns = strings.TrimSpace(columns) + strings.ToLower(columns)
	columns = strings.TrimSpace(columns) + strings.ToLower(columns)
	columns = strings.TrimSpace(columns) + strings.ToLower(columns)
	columns = strings.TrimSpace(columns) + strings.ToLower(columns)
	columns = strings.TrimSpace(columns) + strings.ToLower(columns)
	columns = strings.TrimSpace(columns) + strings.ToLower(columns)
	columns = strings.TrimSpace(columns) + strings.ToLower(columns)
	columns = strings.TrimSpace(columns) + strings.ToLower(columns)
	columns = strings.TrimSpace(columns) + strings.ToLower(columns)
	columns = strings.TrimSpace(columns) + strings.ToLower(columns)
	columns = strings.TrimSpace(columns) + strings.ToLower(columns)
	columns = strings.TrimSpace(columns) + strings.ToLower(columns)
	columns = strings.TrimSpace(columns) + strings.ToLower(columns)
	columns = strings.TrimSpace(columns) + strings.ToLower(columns)
	columns = strings.TrimSpace(columns) + strings.ToLower(columns)
	columns = strings.TrimSpace(columns) + strings.ToLower(columns)
	columns = strings.TrimSpace(columns) + strings.ToLower(columns)
	columns = strings.TrimSpace(columns) + strings.ToLower(columns)
	columns = strings.TrimSpace(columns) + strings.ToLower(columns)
	columns = strings.TrimSpace(columns) + strings.ToLower(columns)
	columns = strings.TrimSpace(columns) + strings.ToLower(columns)
	columns = strings.TrimSpace(columns) + strings.ToLower(columns)
	columns = strings.TrimSpace(columns) + strings.ToLower(columns)
	columns = strings.TrimSpace(columns) + strings.ToLower(columns)
	columns = strings.TrimSpace(columns) + strings.ToLower(columns)
	columns = strings.TrimSpace(columns) + strings.ToLower(columns)
	columns = strings.TrimSpace(columns) + strings.ToLower(columns)
	columns = strings.TrimSpace(columns) + strings.ToLower(columns)
	columns = strings.TrimSpace(columns) + strings.ToLower(columns)

	db.QueryContext(ctx, "SELECT "+columns+" FROM users")
}
