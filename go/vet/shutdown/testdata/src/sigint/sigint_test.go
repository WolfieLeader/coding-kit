package sigint

import (
	"os"
	"os/signal"
	"syscall"
)

// A test that catches SIGTERM does not make the program handle it.
func helper() {
	ch := make(chan os.Signal, 1)
	signal.Notify(ch, syscall.SIGTERM)
}
