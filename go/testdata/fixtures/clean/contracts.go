package clean

import (
	"database/sql/driver"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// The code in this file is right as written. Each case is one that a check
// the kit turned off reported, with a fix that would make the code worse.

// NullID is an ID that may be NULL. Scan takes a pointer receiver and Value a
// value one: with a pointer Value, an ID passed by value is not a
// driver.Valuer. recvcheck reported the pair.
type NullID struct {
	ID    int64
	Valid bool
}

// Scan reads the column.
func (n *NullID) Scan(src any) error {
	if src == nil {
		*n = NullID{}

		return nil
	}

	id, ok := src.(int64)
	if !ok {
		return fmt.Errorf("scan %T into a NullID", src)
	}

	*n = NullID{ID: id, Valid: true}

	return nil
}

// Value writes NULL as a nil value with a nil error, as driver.Valuer
// documents. nilnil reported it and asked for a sentinel error.
func (n NullID) Value() (driver.Value, error) {
	if !n.Valid {
		return nil, nil
	}

	return n.ID, nil
}

// Close drops the error of a close on purpose, through the blank identifier,
// which errcheck with check-blank reported.
func Close(c io.Closer) {
	_ = c.Close()
}

// Touch creates a project file the group and containers read. govet shadow
// reported the inner err, and gosec G306 the mode.
func Touch(path string) error {
	_, err := os.Stat(path)
	if errors.Is(err, fs.ErrNotExist) {
		if err := os.WriteFile(path, nil, 0o644); err != nil {
			return fmt.Errorf("create %s: %w", path, err)
		}

		return nil
	}

	if err != nil {
		return fmt.Errorf("look for %s: %w", path, err)
	}

	return nil
}

// Port reads a port from a file the operator names. gosec G304 reported the
// path.
func Port(dir string) (uint16, error) {
	path := filepath.Join(dir, "port")

	data, err := os.ReadFile(path)
	if err != nil {
		return 0, fmt.Errorf("read %s: %w", path, err)
	}

	n, err := strconv.ParseUint(strings.TrimSpace(string(data)), 10, 16)
	if err != nil {
		return 0, fmt.Errorf("parse %s: %w", path, err)
	}

	return uint16(n), nil
}

// Later says what is left to do. godox reported the note, and its easiest fix
// deletes it.
//
// TODO: read the port from the environment as well.
func Later() {}
