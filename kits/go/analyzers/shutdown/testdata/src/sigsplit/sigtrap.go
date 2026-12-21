// Package sigsplit catches SIGINT in a cross-platform file and SIGTERM in a
// file built only where SIGTERM exists, as servers often do.
package sigsplit

import (
	"os"
	"os/signal"
)

func trapInterrupt() {
	ch := make(chan os.Signal, 1)
	signal.Notify(ch, os.Interrupt)
}
