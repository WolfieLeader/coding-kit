// Package siglist keeps its signals in a list.
package siglist

import (
	"os"
	"os/signal"
	"syscall"
)

const term = syscall.SIGTERM

func list() {
	stop := []os.Signal{syscall.SIGINT, term}

	ch := make(chan os.Signal, 1)
	signal.Notify(ch, stop...)

	interrupt := make(chan os.Signal, 1)
	signal.Notify(interrupt, os.Interrupt)
}
