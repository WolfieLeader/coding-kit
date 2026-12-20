package flagged

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
)

// ErrEmpty is returned for an empty name.
var ErrEmpty = errors.New("empty name")

// Stop ends the process from library code.
func Stop() {
	os.Exit(1) // want forbidigo
}

// Must panics instead of returning its error.
func Must(name string) string {
	if name == "" {
		panic(ErrEmpty) // want forbidigo
	}

	return name
}

// Trace writes with the builtin.
func Trace(name string) {
	println(name) // want forbidigo
}

// Logger reaches for the process-wide logger.
func Logger() *slog.Logger {
	return slog.Default() // want forbidigo
}

// Root starts a new context and drops the caller's.
func Root() context.Context {
	return context.Background() // want forbidigo
}

// Client returns the shared client, which has no timeout.
func Client() *http.Client {
	return http.DefaultClient // want forbidigo
}
