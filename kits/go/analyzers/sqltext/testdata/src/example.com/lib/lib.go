// Package lib stands in for a library that runs the text it gets.
package lib

import "database/sql"

type Store struct{ DB *sql.DB }

func (s Store) Find(dest any, text string, args ...any) error {
	return s.DB.QueryRow(text, args...).Scan(dest)
}

func (s Store) Query(text string, args ...any) (*sql.Rows, error) { return s.DB.Query(text, args...) }

func (s Store) All(texts []string) {
	for _, text := range texts {
		s.DB.Exec(text)
	}
}

// SQL has the name of the kit's type, and anyone can fill it.
type SQL struct{ Text string }

func (q SQL) String() string { return q.Text }
