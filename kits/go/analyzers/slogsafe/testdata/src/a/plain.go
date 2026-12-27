package a

import (
	"log/slog"
	"time"
)

type window struct{ From, To time.Time }

type tallies struct {
	counts
	window

	Took    *time.Duration
	Buckets [4]int
	Pages   []counts
	Next    *tallies
}

type keyed struct {
	Window window
	Key    [32]byte
}

type charged struct {
	At   time.Time
	Card card
}

type labeled struct {
	window

	Labels map[string]int
}

// Numbers and times hold no text, at any depth.
func goodPlain(w window, t tallies, all []window) {
	slog.Info("done", "window", w, "tallies", &t, "all", all)
}

func badPlain(k keyed, c charged, l labeled) {
	slog.Info("done", "keyed", k)   // want "logging struct a.keyed directly"
	slog.Info("done", "charged", c) // want "logging struct a.charged directly"
	slog.Info("done", "labeled", l) // want "logging struct a.labeled directly"
}
