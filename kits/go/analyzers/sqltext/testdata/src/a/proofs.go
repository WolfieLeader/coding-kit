package a

import (
	"database/sql"
	"errors"
	"log"
	"slices"
	"store"
)

func open() (int, error) { return 0, nil }

// The same err holds another answer first.
func ReusedError(db *sql.DB, col string) error {
	_, err := open()
	if err != nil {
		return err
	}

	err = validate(col)
	if err != nil {
		return err
	}

	_, err = db.Query("SELECT " + col)

	return err
}

func TwoChecks(db *sql.DB, a, b string) error {
	err := validate(a)
	if err != nil {
		return err
	}

	if err = validate(b); err != nil {
		return err
	}

	_, err = db.Query("SELECT " + a + " FROM " + b)

	return err
}

func NamedResult(db *sql.DB, col string, stop bool) (err error) {
	err = validate(col)
	if stop {
		return errors.New("stopped")
	}

	if err != nil {
		return err
	}

	_, err = db.Query("SELECT " + col)

	return err
}

// Only the last answer counts, and only when every way to the question has it.
func Overwritten(db *sql.DB, a, b, c string, strict bool) error {
	err := validate(a)
	_, err = open()
	if err != nil {
		return err
	}

	db.Query("SELECT " + a) // want "a becomes part"

	_, err = open()
	if strict {
		err = validate(b)
	}

	if err != nil {
		return err
	}

	db.Query("SELECT " + b) // want "b becomes part"

	return func() error {
		err = validate(c)
		if err != nil {
			return err
		}

		_, err = db.Query("SELECT " + c)

		return err
	}()
}

// slices.Index returns -1 for a value that is not in the list, and 0 for the first.
func Indexed(db *sql.DB, a, b, c, d, e string) {
	if slices.Index(orders(), a) == -1 {
		return
	}

	db.Query("SELECT " + a)

	if slices.Index(orders(), b) >= 0 {
		db.Query("SELECT " + b)
	}

	at := slices.Index(orders(), c)
	if at != -1 {
		db.Query("SELECT " + c)
	}

	if slices.Index(orders(), d) == 0 {
		return
	}

	db.Query("SELECT " + d) // want "d becomes part"

	if slices.Index(orders(), e) >= -1 {
		db.Query("SELECT " + e) // want "e becomes part"
	}
}

func Tagless(db *sql.DB, a, b, c string) {
	switch {
	case !validName(a):
		return
	case validName(b):
		db.Query("SELECT " + b)
	}

	db.Query("SELECT " + a)
	db.Query("SELECT " + b) // want "b becomes part"

	switch err := validate(c); {
	case err != nil:
		return
	}

	db.Query("SELECT " + c)
}

func TaglessDefault(db *sql.DB, a, b, c string) {
	switch {
	case validName(a):
	default:
		return
	}

	db.Query("SELECT " + a)

	switch {
	case validName(b):
	case validName(c):
	default:
		return
	}

	db.Query("SELECT " + b) // want "b becomes part"
}

// The switch ends, and the function goes on.
func TaglessPassed(db *sql.DB, a, b string, other bool) {
	switch {
	case !validName(a):
		break
	}

	db.Query("SELECT " + a) // want "a becomes part"

	switch {
	case other:
	case !validName(b):
		return
	}

	db.Query("SELECT " + b) // want "b becomes part"
}

func NextName(db *sql.DB, names []string) {
	for _, name := range names {
		switch name {
		case "id", "name":
		default:
			continue
		}

		db.Query("SELECT " + name)
	}
}

func mustValid(name string) {
	if !validName(name) {
		panic("not a name")
	}
}

func Panics(db *sql.DB, a, b string, strict bool) {
	mustValid(a)
	db.Query("SELECT " + a)

	if strict {
		mustValid(b)
		db.Query("SELECT " + b)
	}

	db.Query("SELECT " + b) // want "b becomes part"
}

// Nobody reads its answer.
func Unread(db *sql.DB, a string) {
	validate(a)
	db.Query("SELECT " + a) // want "a becomes part"
}

func AtOnce(db *sql.DB, a, b, c string) error {
	if err := errors.Join(validate(a), validate(b)); err != nil {
		return err
	}

	db.Query("SELECT " + a + " FROM " + b)

	cErr := validate(c)
	if err := errors.Join(cErr, nil); err != nil {
		return err
	}

	_, err := db.Query("SELECT " + c)

	return err
}

func SaysFalse(db *sql.DB, a, b, c string) {
	if validName(a) == false {
		return
	}

	db.Query("SELECT " + a)

	if validName(b) != false {
		db.Query("SELECT " + b)
	}

	if validName(c) == true {
		return
	}

	db.Query("SELECT " + c) // want "c becomes part"
}

func ran(db *sql.DB, text string) bool {
	_, err := db.Query(text)

	return err == nil
}

func AtOneGo(db *sql.DB, a, b, c string) bool {
	if validName(a) && ran(db, "SELECT "+a) {
		return true
	}

	return !validName(b) || ran(db, "SELECT "+b) || validName(c) || ran(db, "SELECT "+c) // want "c becomes part"
}

type logger struct{}

func (*logger) Fatalw(msg string, pairs ...any) {}
func (*logger) Fatalities() int                 { return 0 }

func Logged(db *sql.DB, own *logger, std *log.Logger, a, b, c, d string) {
	if !validName(a) {
		own.Fatalw("no name", "name", a)
	}

	if !validName(b) {
		store.Fatal("no name")
	}

	if !validName(c) {
		std.Panicf("no name")
	}

	db.Query("SELECT " + a + ", " + b + " FROM " + c)

	if !validName(d) {
		own.Fatalities()
	}

	db.Query("SELECT " + d) // want "d becomes part"
}

type column struct{ name string }

func parseColumn(name string) *column { return nil }

// What isn't there is nil, and an error that is nil is a yes.
func Pointers(db *sql.DB, a, b string) {
	if parseColumn(a) == nil {
		db.Query("SELECT " + a) // want "a becomes part"

		return
	}

	db.Query("SELECT " + a)

	if parseColumn(b) != nil {
		db.Query("SELECT " + b)
	}
}
