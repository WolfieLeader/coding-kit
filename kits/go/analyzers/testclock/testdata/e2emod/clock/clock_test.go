// The module is named example.com/e2e, but this is a unit test: only folders
// below the module root mark integration and e2e tests.
package clock

import (
	"testing"
	"time"
)

func TestTick(t *testing.T) {
	_ = time.Tick(time.Second) // want "time.Tick uses wall-clock time"
}
