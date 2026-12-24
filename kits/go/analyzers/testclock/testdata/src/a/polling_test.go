package a

import (
	"strings"
	"testing"
	"time"
)

var hits int

type page struct {
	items []string
	open  bool
}

func load() (page, error) { return page{}, nil }

func state() string { return "" }

// Each loop ends when what it looks at has changed.
func TestPollsInOtherForms(t *testing.T) {
	for hits < 3 {
		<-time.After(time.Millisecond)
	}

	for {
		switch state() {
		case "ready":
			return
		}

		<-time.After(time.Millisecond)
	}
}

func TestPollsByCase(t *testing.T) {
wait:
	for {
		switch {
		case state() == "ready":
			break wait
		}

		<-time.After(time.Millisecond)
	}

	seen := make(chan string, 1)

	for {
		select {
		case <-seen:
			return
		default:
		}

		<-time.After(time.Millisecond)
	}
}

func TestPollsWhatItLoads(t *testing.T) {
	var got []byte

	for string(got) != "ready" {
		got = append(got, state()...)

		<-time.After(time.Millisecond)
	}

	current, err := load()
	for len(current.items) == 0 {
		<-time.After(time.Millisecond)

		current, err = load()
	}

	for current.items[0] != "ready" {
		<-time.After(time.Millisecond)

		current, err = load()
	}

	_ = err
}

func TestPollsWhatAnotherFills(t *testing.T) {
	first, second := 0, false

	fill := func(to *int) { *to = 1 }
	fill(&first)

	go func() { first, second = 1, true }()

	for first == 0 || !second {
		<-time.After(time.Millisecond)
	}

	seen := make(chan bool, 1)
	for !<-seen {
		<-time.After(time.Millisecond)
	}
}

// Nothing that these loops look at changes with the code under test.
func TestCountsInOtherForms(t *testing.T) {
	steps := []int{1, 2, 3}

	for i, step := range steps {
		if i == 2 || step > 2 {
			break
		}

		<-time.After(time.Millisecond) // want "bare <-time.After is a wall-clock sleep"
	}

	for i, last := 0, 3; i < last; i, last = i+1, last-1 {
		<-time.After(time.Millisecond) // want "bare <-time.After is a wall-clock sleep"
	}

	for i := 0; i*2 < 10; i++ {
		switch i {
		case 4:
			return
		}

		<-time.After(time.Millisecond) // want "bare <-time.After is a wall-clock sleep"
	}

	wanted, tries := "ready", 0
	for strings.Repeat("x", 3) != wanted && tries < 3 {
		tries++

		<-time.After(time.Millisecond)
	}

	start := time.Now()
	for time.Since(start) < time.Second {
		<-time.After(time.Millisecond) // want "bare <-time.After is a wall-clock sleep"
	}

	for {
		if time.Since(start) > time.Second {
			return
		}

		<-time.After(time.Millisecond) // want "bare <-time.After is a wall-clock sleep"
	}
}

func TestStopsForNoReason(t *testing.T) {
	for range 3 {
		func() {
			if state() == "ready" {
				return
			}
		}()

		for state() == "" {
			break
		}

		<-time.After(time.Millisecond) // want "bare <-time.After is a wall-clock sleep"
	}

	count := 0
	for count < 3 {
		<-time.After(time.Millisecond) // want "bare <-time.After is a wall-clock sleep"

		count, _ = count+1, state()
	}
}

func TestWaitsInOtherForms(t *testing.T) {
	at := (<-time.After(time.Millisecond))         // want "bare <-time.After is a wall-clock sleep"
	if at.Before(<-time.After(time.Millisecond)) { // want "bare <-time.After is a wall-clock sleep"
		return
	}

	select {
	case (<-time.After(time.Millisecond)):
		<-time.After(time.Millisecond) // want "bare <-time.After is a wall-clock sleep"
	}

	select {
	case make(chan time.Time) <- <-time.After(time.Millisecond): // want "bare <-time.After is a wall-clock sleep"
	default:
	}
}

var started = <-time.After(time.Second) // want "bare <-time.After is a wall-clock sleep"

func TestAsksInPlace(t *testing.T) {
	isUp := make(chan bool, 1)
	for !func() bool { return len(isUp) > 0 }() {
		<-time.After(time.Millisecond)
	}
}
