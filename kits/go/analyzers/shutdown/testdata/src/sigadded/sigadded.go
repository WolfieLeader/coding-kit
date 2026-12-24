// Package sigadded adds to its list of signals.
package sigadded

import (
	"os"
	"os/signal"
	"syscall"
)

func added() {
	stop := []os.Signal{os.Interrupt}
	stop = append(stop, syscall.SIGTERM)

	ch := make(chan os.Signal, 1)
	signal.Notify(ch, stop...)
}
