// Package flagged holds code that the profiles must report. A comment at the
// end of a line names the linters that report it.
package flagged

import (
	"errors"
	"fmt"
	"io"
	"os"
	"strconv"
)

// Remove drops the error of os.Remove.
func Remove(path string) {
	os.Remove(path) // want errcheck
}

// Save writes a file and never learns that the last bytes did not reach the disk.
func Save(root *os.Root, name string, data []byte) error {
	file, err := root.Create(name)
	if err != nil {
		return fmt.Errorf("create %s: %w", name, err)
	}
	defer file.Close() // want errcheck

	if _, err := file.Write(data); err != nil {
		return fmt.Errorf("write %s: %w", name, err)
	}

	return nil
}

// IsEOF compares an error with ==, which misses a wrapped io.EOF.
func IsEOF(err error) bool {
	return err == io.EOF // want errorlint
}

// Port returns nil after it found an error.
func Port(s string) error {
	port, err := strconv.Atoi(s)
	if err != nil {
		return nil // want nilerr
	}

	if port < 1 {
		return errors.New("port is not positive")
	}

	return nil
}

// Both checks the second error and returns the first, which is nil.
func Both(a, b string) error {
	_, err := strconv.Atoi(a)
	if err != nil {
		return fmt.Errorf("first: %w", err)
	}

	_, err2 := strconv.Atoi(b)
	if err2 != nil {
		return err // want nilnesserr
	}

	return nil
}

// Silence suppresses a linter without naming it or saying why.
func Silence(path string) {
	// want-below nolintlint
	os.Remove(path) //nolint
}

// Recover calls recover when the defer statement runs, not when the function
// panics, and returns a value from a deferred function, which goes nowhere.
func Recover(path string) error {
	defer recover() // want revive,errcheck

	defer func() error {
		return errors.New("lost") // want revive
	}() // want errcheck

	if _, err := os.Stat(path); err != nil {
		return fmt.Errorf("stat: %w", err)
	}

	return nil
}
