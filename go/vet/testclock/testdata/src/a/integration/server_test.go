// Package integration_test drives a real server over the network with no build
// tag, so its waits are real time.
package integration_test

import (
	"testing"
	"time"
)

func TestServer(t *testing.T) {
	<-time.After(10 * time.Millisecond)

	tk := time.NewTicker(10 * time.Millisecond)
	tk.Stop()
}
