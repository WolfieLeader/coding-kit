package a

import (
	"testing"
	"testing/synctest"
	"time"
)

func TestBad(t *testing.T) {
	<-time.After(10 * time.Millisecond) // want "bare <-time.After is a wall-clock sleep"

	_ = time.Tick(10 * time.Millisecond) // want "time.Tick leaks"

	for range 3 {
		<-time.After(10 * time.Millisecond) // want "bare <-time.After is a wall-clock sleep"
	}

	// The break ends the select, and not the loop.
	for range 3 {
		select {
		default:
			break
		}

		<-time.After(10 * time.Millisecond) // want "bare <-time.After is a wall-clock sleep"
	}

	for i := 0; i < 3; i++ {
		<-time.After(10 * time.Millisecond) // want "bare <-time.After is a wall-clock sleep"
	}
}

// The wait is for the thing, and the pause only sets how often it looks.
func TestPolls(t *testing.T) {
	ready := func() bool { return true }

	for !ready() {
		<-time.After(10 * time.Millisecond)
	}

	for range 50 {
		if ready() {
			break
		}

		<-time.After(10 * time.Millisecond)
	}

	tk := time.NewTicker(10 * time.Millisecond)
	defer tk.Stop()
}

func TestGood(t *testing.T) {
	done := make(chan struct{})
	close(done)

	// Select safety timeouts are allowed (both bare and assigned).
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("timeout")
	}

	select {
	case <-done:
	case ts := <-time.After(time.Second):
		t.Fatalf("timeout at %v", ts)
	}

	// Inside testing/synctest bubbles, virtual time is deterministic.
	synctest.Test(t, func(t *testing.T) {
		<-time.After(time.Hour)

		tk := time.NewTicker(time.Minute)
		defer tk.Stop()
	})
}
