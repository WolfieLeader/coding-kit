//go:build !windows && !plan9

package sigsplit

import (
	"os"
	"os/signal"
	"syscall"
)

func trapPosix() {
	ch := make(chan os.Signal, 1)
	signal.Notify(ch, syscall.SIGTERM, syscall.SIGHUP)
}
