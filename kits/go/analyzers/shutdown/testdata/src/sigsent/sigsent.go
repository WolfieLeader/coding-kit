// Package sigsent sends SIGTERM, and doesn't catch it.
package sigsent

import (
	"os"
	"os/exec"
	"os/signal"
	"syscall"
)

func wait(cmd *exec.Cmd) {
	ch := make(chan os.Signal, 1)
	signal.Notify(ch, os.Interrupt) // want "no call in this package catches syscall.SIGTERM"

	for _, sig := range []os.Signal{syscall.SIGTERM, syscall.SIGKILL} {
		_ = cmd.Process.Signal(sig)
	}
}
