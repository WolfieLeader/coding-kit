package main

import (
	"context"
	"os"
	"os/signal"
	"syscall"
)

func main() {
	ctx := context.Background()
	run(ctx)

	_ = func() {
		_ = context.Background() // want `only allowed in func main\(\); pass ctx in, and for shutdown work that must outlive it use context.WithTimeout\(context.WithoutCancel\(ctx\), d\)`
	}
}

func run(ctx context.Context) {
	_ = ctx
}

func helper() {
	_ = context.Background() // want `only allowed in func main\(\); pass ctx in, and for shutdown work that must outlive it use context.WithTimeout\(context.WithoutCancel\(ctx\), d\)`
	_ = context.TODO()       // want "only allowed in func main"
}

// The signal that stops the program ends this context, so it is the root.
func serveUntilStopped() int {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	run(ctx)

	return 0
}

// No signal is named, so each one ends it.
func anySignal() {
	ctx, stop := signal.NotifyContext(context.Background())
	defer stop()
	run(ctx)
}

// This one leaves the caller's context behind.
func badHasContext(ctx context.Context) {
	run(ctx)

	other, stop := signal.NotifyContext(context.Background(), os.Interrupt) // want "only allowed in func main"
	defer stop()
	run(other)

	func() {
		inner, stopInner := signal.NotifyContext(context.TODO(), os.Interrupt) // want "only allowed in func main"
		defer stopInner()
		run(inner)
	}()
}

// These signals don't stop a program.
func badSignal() {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGUSR1, syscall.SIGHUP) // want "only allowed in func main"
	defer stop()
	run(ctx)
}

// The signal ends the derived context, and not this one.
func badDerived() {
	ctx, cancel := context.WithCancel(context.Background()) // want "only allowed in func main"
	defer cancel()

	stopped, stop := signal.NotifyContext(ctx, os.Interrupt)
	defer stop()
	run(stopped)
}

var signals = []os.Signal{os.Interrupt, syscall.SIGTERM}

func untilListed() {
	ctx, stop := signal.NotifyContext(context.Background(), signals...)
	defer stop()
	run(ctx)
}

func badOneOfList() {
	ctx, stop := signal.NotifyContext(context.Background(), signals[0]) // want "only allowed in func main"
	defer stop()
	run(ctx)
}

func badPicked() {
	ctx, stop := signal.NotifyContext(context.Background(), pick()) // want "only allowed in func main"
	defer stop()
	run(ctx)
}

func pick() os.Signal { return os.Interrupt }

var kept = context.Background() // want "only allowed in func main"

var stopped, stopKept = signal.NotifyContext(context.Background(), os.Interrupt) // want "only allowed in func main"

func reloads() {
	ctx, stop := signal.NotifyContext(context.Background(), []os.Signal{syscall.SIGHUP}...) // want "only allowed in func main"
	defer stop()

	<-ctx.Done()
}
