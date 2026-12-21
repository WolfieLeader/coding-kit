//go:build !integration

package a

import (
	"testing"
	"time"
)

// A file left out of integration runs holds unit tests.
func TestNotIntegration(t *testing.T) {
	<-time.After(time.Millisecond) // want "bare <-time.After is a wall-clock sleep"
}
