package a

import (
	"testing"
	"time"
)

func watch(timer *time.Timer) <-chan bool { return make(chan bool) }

func sample() int { return 0 }

func TestHeldWaits(t *testing.T) {
	<-(time.After(10 * time.Millisecond))         // want "bare <-time.After is a wall-clock sleep"
	<-(time.NewTimer(10 * time.Millisecond)).C    // want "bare <-time.NewTimer\\(...\\).C is a wall-clock sleep"
	<-((time.NewTicker(10 * time.Millisecond).C)) // want "bare <-time.NewTicker\\(...\\).C is a wall-clock sleep"

	timer := time.NewTimer(10 * time.Millisecond)
	defer timer.Stop()

	<-timer.C // want "bare <-time.NewTimer\\(...\\).C is a wall-clock sleep"

	var passed <-chan time.Time = time.After(10 * time.Millisecond)

	<-passed // want "bare <-time.After is a wall-clock sleep"

	turns := 0
	for range time.NewTicker(10 * time.Millisecond).C { // want "range over time.NewTicker\\(...\\).C is a wall-clock sleep"
		turns++
		if turns == 3 {
			break
		}
	}
}

// What another function makes of a timer can be anything.
func TestWatches(t *testing.T) {
	if !<-watch(time.NewTimer(10 * time.Millisecond)) {
		t.Fatal("not watched")
	}
}

func TestHeldGuards(t *testing.T) {
	done := make(chan struct{})

	timer := time.NewTimer(time.Second)
	late := time.After(time.Second)

	select {
	case <-done:
	case <-timer.C:
	case <-late:
	}

	// The channel of a timer that ran out is emptied before its next use.
	if !timer.Stop() {
		<-timer.C
	}

	// Another function set this one.
	given := make(<-chan time.Time)
	if sample() > 0 {
		given = time.After(time.Second)
	}

	<-given

	for range time.NewTicker(10 * time.Millisecond).C {
		if sample() > 0 {
			break
		}
	}

	pause := time.After(time.Minute)
	for sample() == 0 {
		<-pause
	}

	go func() {
		for range time.NewTicker(10 * time.Millisecond).C {
			sample()
		}
	}()
}
