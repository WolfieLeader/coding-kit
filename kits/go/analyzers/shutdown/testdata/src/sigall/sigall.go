// Package sigall catches every signal: Notify with no list does that.
package sigall

import (
	"os"
	"os/signal"
)

func all() {
	every := make(chan os.Signal, 1)
	signal.Notify(every)

	interrupt := make(chan os.Signal, 1)
	signal.Notify(interrupt, os.Interrupt)
}
