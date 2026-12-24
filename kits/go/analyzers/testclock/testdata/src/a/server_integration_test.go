package a

import (
	"testing"
	"time"
)

// An integration test waits for a real server.
func TestServer(t *testing.T) {
	<-time.After(time.Millisecond)
}
