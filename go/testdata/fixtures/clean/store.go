// Package clean holds code that every profile must accept without a finding.
package clean

import (
	"context"
	"database/sql"
	"encoding/json/jsontext"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"time"
)

// ErrNotFound is returned when no user has the given id.
var ErrNotFound = errors.New("user not found")

const requestTimeout = 5 * time.Second

// User is one row of the users table.
type User struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// Store reads users from a database.
type Store struct {
	db  *sql.DB
	log *slog.Logger
}

// NewStore returns a Store that reads from db.
func NewStore(db *sql.DB, log *slog.Logger) *Store {
	return &Store{db: db, log: log}
}

// Names returns the names of all users.
func (s *Store) Names(ctx context.Context) ([]string, error) {
	rows, err := s.db.QueryContext(ctx, "SELECT name FROM users ORDER BY name")
	if err != nil {
		return nil, fmt.Errorf("query users: %w", err)
	}

	defer func() {
		if err := rows.Close(); err != nil {
			s.log.WarnContext(ctx, "close rows", "error", err)
		}
	}()

	var names []string

	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			return nil, fmt.Errorf("scan user: %w", err)
		}

		names = append(names, name)
	}

	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("read users: %w", err)
	}

	return names, nil
}

// Find returns the user with the given id, or ErrNotFound.
func (s *Store) Find(ctx context.Context, id string) (User, error) {
	user := User{ID: id}

	err := s.db.QueryRowContext(ctx, "SELECT name FROM users WHERE id = $1", id).Scan(&user.Name)
	if errors.Is(err, sql.ErrNoRows) {
		return User{}, ErrNotFound
	}

	if err != nil {
		return User{}, fmt.Errorf("find user %s: %w", id, err)
	}

	return user, nil
}

// Ping reports whether the service at url answers with 200.
func Ping(ctx context.Context, client *http.Client, url string) (bool, error) {
	ctx, cancel := context.WithTimeout(ctx, requestTimeout)
	defer cancel()

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, http.NoBody)
	if err != nil {
		return false, fmt.Errorf("build request: %w", err)
	}

	resp, err := client.Do(req)
	if err != nil {
		return false, fmt.Errorf("ping %s: %w", url, err)
	}

	if err := resp.Body.Close(); err != nil {
		return false, fmt.Errorf("close response: %w", err)
	}

	return resp.StatusCode == http.StatusOK, nil
}

// Label names a value. A switch with one case is a matter of style, so no
// rule reports it.
func Label(v any) string {
	switch v := v.(type) {
	case string:
		return v
	}

	return ""
}

// Text reports whether a JSON value is a string. The enum belongs to the
// standard library, which may add a kind: the default branch is the answer.
func Text(value jsontext.Value) bool {
	switch value.Kind() {
	case jsontext.KindString:
		return true
	default:
		return false
	}
}

// Weekend reports whether a day is in the weekend.
func Weekend(day time.Weekday) bool {
	switch day {
	case time.Saturday, time.Sunday:
		return true
	default:
		return false
	}
}
