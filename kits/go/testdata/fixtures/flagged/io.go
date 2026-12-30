package flagged

import (
	"compress/zlib"
	"context"
	"crypto/md5" // want gosec
	"database/sql"
	"encoding/json/v2"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"go.yaml.in/yaml/v4"
)

// Status never closes the response body.
func Status(ctx context.Context, client *http.Client) (int, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://example.com/", http.NoBody)
	if err != nil {
		return 0, fmt.Errorf("build: %w", err)
	}

	resp, err := client.Do(req) // want bodyclose
	if err != nil {
		return 0, fmt.Errorf("send: %w", err)
	}

	return resp.StatusCode, nil
}

// Request builds a request that cannot be cancelled.
func Request(url string) (*http.Request, error) {
	return http.NewRequest(http.MethodGet, url, http.NoBody) // want noctx
}

// Address joins a host and a port in a way that breaks on IPv6.
func Address(host string, port int) string {
	return fmt.Sprintf("http://%s:%d/", host, port) // want nosprintfhostport
}

// Job keeps a context, which outlives the call it came from.
type Job struct {
	ctx context.Context // want containedctx
}

// Context returns the stored context.
func (j Job) Context() context.Context { return j.ctx }

type key struct{}

// Grow wraps the context once more on every iteration.
func Grow(ctx context.Context, values []string) context.Context {
	for _, value := range values {
		ctx = context.WithValue(ctx, key{}, value) // want fatcontext
	}

	return ctx
}

// Sum uses a broken hash.
func Sum(data []byte) [md5.Size]byte {
	return md5.Sum(data) // want gosec
}

// Names never checks rows.Err, so a failed read looks like the last row.
func Names(ctx context.Context, db *sql.DB) ([]string, error) {
	rows, err := db.QueryContext(ctx, "SELECT name FROM users") // want rowserrcheck
	if err != nil {
		return nil, fmt.Errorf("query: %w", err)
	}

	defer rows.Close()

	var names []string

	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			return nil, fmt.Errorf("scan: %w", err)
		}

		names = append(names, name)
	}

	return names, nil
}

// PoolNames makes the same mistake with pgx, the driver the kit picks.
func PoolNames(ctx context.Context, pool *pgxpool.Pool, team string) ([]string, error) {
	rows, err := pool.Query(ctx, "SELECT name FROM users WHERE team = @team", pgx.NamedArgs{"team": team}) // want rowserrcheck
	if err != nil {
		return nil, fmt.Errorf("query: %w", err)
	}

	defer rows.Close()

	var names []string

	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			return nil, fmt.Errorf("scan: %w", err)
		}

		names = append(names, name)
	}

	return names, nil
}

// Digest uses a broken hash under gosec's own comment, which names no linter
// and gives no reason.
func Digest(data []byte) [md5.Size]byte {
	return md5.Sum(data) // #nosec G401 // want gosec
}

// Any never closes the rows, so the connection is never returned.
func Any(ctx context.Context, db *sql.DB) (bool, error) {
	rows, err := db.QueryContext(ctx, "SELECT id FROM users") // want sqlclosecheck
	if err != nil {
		return false, fmt.Errorf("query: %w", err)
	}

	found := rows.Next()

	if err := rows.Err(); err != nil {
		return false, fmt.Errorf("read: %w", err)
	}

	return found, nil
}

// allUsers selects every column, whatever columns the table has tomorrow.
const allUsers = "SELECT * FROM users" // want unqueryvet

// Query returns the query.
func Query() string { return allUsers }

// Event has no field tags, so renaming a field changes the JSON.
type Event struct {
	Name string
}

// Encode marshals a struct without tags.
func Encode(e Event) ([]byte, error) {
	data, err := json.Marshal(e) // want musttag
	if err != nil {
		return nil, fmt.Errorf("encode: %w", err)
	}

	return data, nil
}

// EncodeYAML writes a struct without tags with each function of the kit's YAML pick.
func EncodeYAML(e Event, enc *yaml.Encoder, dumper *yaml.Dumper) error {
	_, marshalErr := yaml.Marshal(e) // want musttag
	_, dumpErr := yaml.Dump(e)       // want musttag

	return errors.Join(
		marshalErr,
		dumpErr,
		enc.Encode(e),  // want musttag
		dumper.Dump(e), // want musttag
	)
}

// DecodeYAML reads one with each of them.
func DecodeYAML(data []byte, dec *yaml.Decoder, loader *yaml.Loader) (Event, error) {
	var e Event

	err := errors.Join(
		yaml.Unmarshal(data, &e), // want musttag
		yaml.Load(data, &e),      // want musttag
		dec.Decode(&e),           // want musttag
		loader.Load(&e),          // want musttag
	)

	return e, err
}

// Log uses the process-wide logger, builds its message at run time and
// writes a key in camelCase.
func Log(logger *slog.Logger, name string) {
	slog.Info("started")                     // want sloglint
	logger.Info("hello " + name)             // want sloglint
	logger.Info("started", "userName", name) // want sloglint
}

// Endpoint joins an unescaped user segment into a URL path.
func Endpoint(base, user string) (string, error) {
	return url.JoinPath(base, user) // want gosec
}

// Unpack writes an archive to a file with no limit, so a few kilobytes can fill the disk.
func Unpack(w io.Writer, packed io.Reader) error {
	unpacked, err := zlib.NewReader(packed)
	if err != nil {
		return fmt.Errorf("open: %w", err)
	}

	if _, err := io.Copy(w, unpacked); err != nil { // want gosec
		return fmt.Errorf("unpack: %w", err)
	}

	return nil
}
