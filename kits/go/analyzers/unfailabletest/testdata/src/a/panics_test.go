package a

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
)

func TestFormatted(t *testing.T) {
	assert.Equalf(t, 30*time.Second, DefaultTimeout, "timeout of %s", "a")   // want "this assertion compares two constants"
	assert.EqualValuesf(t, 30*time.Second, DefaultTimeout, "timeout")        // want "this assertion compares two constants"
	assert.Exactlyf(t, 30*time.Second, DefaultTimeout, "timeout")            // want "this assertion compares two constants"
	assert.NotEqualf(t, 31*time.Second, DefaultTimeout, "timeout")           // want "this assertion compares two constants"
	assert.New(t).NotEqualValuesf(31*time.Second, DefaultTimeout, "timeout") // want "this assertion compares two constants"
	assert.Equalf(t, DefaultPort, Port(), "port of %s", "a")
}

var (
	made    any = server{}
	rows        = []int{1}
	byName      = map[string]int{"a": 1}
	started     = make(chan struct{}, 1)
)

// Each of these panics or waits when the code is wrong.
func TestAsserts(t *testing.T) { _ = made.(porter) }

func TestIndexes(t *testing.T) { _ = rows[0] }

func TestSlices(t *testing.T) { _ = rows[1:] }

func TestReceives(t *testing.T) { <-started }

func generic[T any](v T) T { return v }

// None of these can.
func TestAsks(t *testing.T) { // want "TestAsks runs no code"
	_, _ = made.(porter)
	_ = byName["a"]
	_ = generic[int]

	switch made.(type) {
	case porter:
	}
}
