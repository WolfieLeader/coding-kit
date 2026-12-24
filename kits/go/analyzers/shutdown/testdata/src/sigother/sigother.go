// Package sigother lists SIGINT for another use than catching it.
package sigother

import (
	"os"
	"os/exec"
	"os/signal"
	"syscall"
)

var (
	names            = []syscall.Signal{syscall.SIGINT, syscall.SIGQUIT}
	reload os.Signal = syscall.SIGHUP
	quiet            = []os.Signal{syscall.SIGINT, syscall.SIGHUP}
)

func wait(cmd *exec.Cmd) {
	signal.Ignore(quiet...)

	ch := make(chan os.Signal, 1)
	signal.Notify(ch, reload)

	for _, sig := range []os.Signal{os.Interrupt, os.Kill} {
		_ = cmd.Process.Signal(sig)
	}
}
