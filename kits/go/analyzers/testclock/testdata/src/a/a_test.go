package a

import (
	"os"
	"testing"
	"testing/synctest"
	"time"
)

func TestBad(t *testing.T) {
	<-time.After(10 * time.Millisecond) // want "bare <-time.After is a wall-clock sleep"

	_ = time.Tick(10 * time.Millisecond) // want "^time.Tick uses wall-clock time"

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

// The clock and the loop's own count move without the thing under test.
func TestFixedWaits(t *testing.T) {
	<-time.NewTimer(10 * time.Millisecond).C  // want "bare <-time.NewTimer\\(...\\).C is a wall-clock sleep"
	<-time.NewTicker(10 * time.Millisecond).C // want "bare <-time.NewTicker\\(...\\).C is a wall-clock sleep"

	end := time.Now().Add(time.Second)
	for time.Now().Before(end) {
		<-time.After(10 * time.Millisecond) // want "bare <-time.After is a wall-clock sleep"
	}

	left := 5
	for left > 0 {
		left--
		<-time.After(10 * time.Millisecond) // want "bare <-time.After is a wall-clock sleep"
	}

	for _, row := range []struct{ last bool }{{false}, {true}} {
		if row.last {
			break
		}

		<-time.After(10 * time.Millisecond) // want "bare <-time.After is a wall-clock sleep"
	}
}

func work() error { return nil }

func TestStopsOnFailure(t *testing.T) {
	for range 3 {
		if err := work(); err != nil {
			return
		}

		<-time.After(10 * time.Millisecond) // want "bare <-time.After is a wall-clock sleep"
	}
}

func TestPollsAnotherGoroutine(t *testing.T) {
	var state struct{ ready bool }

	count := 0
	done := make(chan struct{})

	go func() { count++ }()

	for count < 3 {
		<-time.After(10 * time.Millisecond)
	}

	for !state.ready {
		<-time.After(10 * time.Millisecond)
	}

outer:
	for {
		select {
		case <-done:
			break outer
		default:
		}

		<-time.After(10 * time.Millisecond)
	}

	for {
		if err := work(); err == nil {
			break
		}

		<-time.After(10 * time.Millisecond)
	}
}

const never = 24 * time.Hour

// go test kills a test after 10 minutes, so nothing here waits for the time to pass.
func TestChildThatHangs(t *testing.T) {
	if os.Getenv("CHILD") == "" {
		return
	}

	<-time.After(time.Hour)
	<-time.After(never)
	<-time.NewTimer(10 * time.Minute).C
}

func TestLongWaits(t *testing.T) {
	wait := time.Hour

	<-time.After(10*time.Minute - 1) // want "bare <-time.After is a wall-clock sleep"
	<-time.After(wait)               // want "bare <-time.After is a wall-clock sleep"
	<-time.NewTimer(time.Minute).C   // want "bare <-time.NewTimer\\(...\\).C is a wall-clock sleep"
}
