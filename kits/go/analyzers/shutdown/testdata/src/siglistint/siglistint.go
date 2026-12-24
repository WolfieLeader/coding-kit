// Package siglistint keeps its signals in a list that lacks SIGTERM.
package siglistint

import (
	"os"
	"os/signal"
	"syscall"
)

var stop = []os.Signal{os.Interrupt, syscall.SIGHUP}

func list() {
	ch := make(chan os.Signal, 1)
	signal.Notify(ch, stop...) // want "no call in this package catches syscall.SIGTERM"
}
