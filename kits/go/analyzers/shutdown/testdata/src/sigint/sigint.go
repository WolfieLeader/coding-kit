// Package sigint catches SIGINT and never SIGTERM.
package sigint

import (
	"context"
	"os"
	"os/signal"
	"syscall"
)

func badSignals(ctx context.Context) {
	ch := make(chan os.Signal, 1)
	signal.Notify(ch, os.Interrupt) // want "no call in this package catches syscall.SIGTERM"

	_, stop := signal.NotifyContext(ctx, syscall.SIGINT) // want "no call in this package catches syscall.SIGTERM"
	stop()
}
