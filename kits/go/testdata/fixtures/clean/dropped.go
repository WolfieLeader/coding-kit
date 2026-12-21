package clean

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"os"

	"github.com/jackc/pgx/v5"
)

// The calls in this file return an error that nobody can act on. errcheck is
// told about each of them in settings.yaml, so they need no suppression.

// Fetch reads a page. A body that was read loses nothing when its Close fails.
func Fetch(ctx context.Context, client *http.Client, url string) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, http.NoBody)
	if err != nil {
		return nil, fmt.Errorf("build the request: %w", err)
	}

	resp, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("fetch %s: %w", url, err)
	}
	defer resp.Body.Close()

	page, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, fmt.Errorf("read %s: %w", url, err)
	}

	return page, nil
}

// Rename changes a user's name in a transaction. After Commit, Rollback
// returns sql.ErrTxDone and does nothing.
func (s *Store) Rename(ctx context.Context, id, name string) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("begin: %w", err)
	}
	defer tx.Rollback()

	if _, err := tx.ExecContext(ctx, "UPDATE users SET name = $1 WHERE id = $2", name, id); err != nil {
		return fmt.Errorf("rename user: %w", err)
	}

	if err := tx.Commit(); err != nil {
		return fmt.Errorf("commit: %w", err)
	}

	return nil
}

// Count returns the number of users. Rows.Err says what went wrong; Close does not change it.
func (s *Store) Count(ctx context.Context) (int, error) {
	rows, err := s.db.QueryContext(ctx, "SELECT id FROM users")
	if err != nil {
		return 0, fmt.Errorf("query users: %w", err)
	}
	defer rows.Close()

	count := 0
	for rows.Next() {
		count++
	}

	if err := rows.Err(); err != nil {
		return 0, fmt.Errorf("read users: %w", err)
	}

	return count, nil
}

// Finish commits a pgx transaction. Its Rollback after Commit returns pgx.ErrTxClosed and does nothing.
func Finish(ctx context.Context, tx pgx.Tx) error {
	defer tx.Rollback(ctx)

	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit: %w", err)
	}

	return nil
}

// Health answers a probe. A handler whose write fails has sent the status and has no one to tell.
func Health(w http.ResponseWriter, _ *http.Request) {
	w.WriteHeader(http.StatusOK)
	w.Write([]byte("ok"))
	io.WriteString(w, " ")
	fmt.Fprint(w, http.StatusOK)
	fmt.Fprintf(w, " %s", http.StatusText(http.StatusOK))
	fmt.Fprintln(w)
}

// Format writes the level for the fmt verbs. A Format method has no error to return.
func (l Level) Format(state fmt.State, verb rune) {
	state.Write([]byte(l.name))
	io.WriteString(state, " ")
	fmt.Fprint(state, verb)
	fmt.Fprintf(state, "%d", len(l.name))
	fmt.Fprintln(state)
}

// Has reports whether a folder holds a file. A directory handle has no data to lose on Close.
func Has(dir, name string) (bool, error) {
	root, err := os.OpenRoot(dir)
	if err != nil {
		return false, fmt.Errorf("open %s: %w", dir, err)
	}
	defer root.Close()

	if _, err := root.Stat(name); err != nil {
		return false, fmt.Errorf("stat %s: %w", name, err)
	}

	return true, nil
}

// Discard closes a body whose content is not wanted, written with a blank.
func Discard(body io.ReadCloser) {
	_ = body.Close()
}
