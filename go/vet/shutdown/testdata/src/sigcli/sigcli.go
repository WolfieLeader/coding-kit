// Package sigcli restores the terminal when a person presses Ctrl-C at a
// prompt. In a project whose role is cli, that is no missing SIGTERM.
package sigcli

import (
	"os"
	"os/signal"
)

func restoreOnInterrupt(restore func()) {
	ch := make(chan os.Signal, 1)
	signal.Notify(ch, os.Interrupt)

	go func() {
		<-ch
		restore()
	}()
}
