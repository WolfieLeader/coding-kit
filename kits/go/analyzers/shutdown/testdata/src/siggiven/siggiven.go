// Package siggiven gets its signals from elsewhere, so SIGTERM can be one of them.
package siggiven

import (
	"os"
	"os/signal"
)

func given(signals ...os.Signal) {
	ch := make(chan os.Signal, 1)
	signal.Notify(ch, signals...)

	interrupt := make(chan os.Signal, 1)
	signal.Notify(interrupt, os.Interrupt)
}
