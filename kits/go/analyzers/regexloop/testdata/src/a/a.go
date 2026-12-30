// Package a compiles patterns in loops: the same one each round, and another one each round.
package a

import (
	"fmt"
	"regexp"
	"strings"
)

var digits = regexp.MustCompile(`\d+`)

type rules struct{ prefix string }

func sameEachRound(lines []string, prefix string, r rules) (n int) {
	const word = `\w+`
	for _, line := range lines {
		if regexp.MustCompile(`^\d+$`).MatchString(line) { // want `this pattern is the same on each round, and is compiled again on each: compile it once before the loop, or in a var of the package`
			n++
		}
		re, err := regexp.Compile(word) // want `this pattern is the same`
		if err != nil {
			return
		}
		n += len(re.FindString(line))
		n += len(regexp.MustCompile("^" + prefix + r.prefix).FindString(line))                    // want `this pattern is the same`
		n += len(regexp.MustCompilePOSIX(fmt.Sprintf("^%s$", regexp.QuoteMeta(prefix))).String()) // want `this pattern is the same`
	}

	return n
}

func eachKindOfLoop(next func() bool, text string) {
	for next() {
		if text != "" {
			_ = regexp.MustCompile("a") // want `this pattern is the same`
		}
	}
	for i := 0; regexp.MustCompile("b").MatchString(text); i++ { // want `this pattern is the same`
	}
	for {
		for range 2 {
			_ = regexp.MustCompile("c") // want `this pattern is the same`
		}
	}
}

// Before the loop, and once.
func beforeLoop(text string) (n int) {
	re := regexp.MustCompile(`\s+`)
	for range re.FindAllString(text, -1) {
		n++
	}
	for range regexp.MustCompile(`\S+`).FindAllString(text, -1) {
		n++
	}
	for re := regexp.MustCompile("a"); re.MatchString(text); {
		n++
	}

	return n + len(digits.FindString(text))
}

// Each round has a pattern of its own.
func compileAll(patterns []string, names map[string]string) ([]*regexp.Regexp, error) {
	var all []*regexp.Regexp
	for _, p := range patterns {
		re, err := regexp.Compile(p)
		if err != nil {
			return nil, err
		}
		all = append(all, re, regexp.MustCompile("^"+strings.TrimSpace(p)))
	}
	for i := range patterns {
		all = append(all, regexp.MustCompile(patterns[i]))
	}

	grown := "a"
	for range 3 {
		grown += "a"
		all = append(all, regexp.MustCompile(grown))
	}

	var r rules
	for _, name := range names {
		r.prefix = name
		all = append(all, regexp.MustCompile(r.prefix))
	}
	for p := patterns[0]; p != ""; p = p[1:] {
		all = append(all, regexp.MustCompile(p))
	}

	return all, nil
}

func read() string { return "" }

// What the call gives can be another text on each round.
func asked(rows interface{ Next() bool }, change func(*string)) {
	pattern := "a"
	for rows.Next() {
		_ = regexp.MustCompile(read())
		change(&pattern)
		_ = regexp.MustCompile(pattern)
	}
}

// Compiled on the first round that needs it.
func whenNeeded(lines []string) {
	var re *regexp.Regexp
	for _, line := range lines {
		if re == nil {
			re = regexp.MustCompile("a")
		}
		_ = re.MatchString(line)
	}
}

// The loop only makes the function.
func makes(names []string) (all []func() *regexp.Regexp) {
	for range names {
		all = append(all, func() *regexp.Regexp { return regexp.MustCompile("a") })
	}

	return all
}

// The round that compiles it is the last one.
func onLastRound(lines []string, kind string) string {
	for _, line := range lines {
		if line == "" {
			continue
		}
		if strings.HasPrefix(line, kind) {
			return regexp.MustCompile("a").FindString(line)
		}
		switch line {
		case "b":
			_ = regexp.MustCompile("b")

			return line
		case "c":
			_ = regexp.MustCompile("c") // want `this pattern is the same`

			continue
		}
	}

	return ""
}

func onNilError(lines []string, check func(string) error) {
	for _, line := range lines {
		if err := check(line); err == nil {
			_ = regexp.MustCompile(`^\d+$`) // want `this pattern is the same`
		}
	}
}

type holder struct{ re *regexp.Regexp }

func lazyHolder(lines []string) {
	var h *holder
	var unused *holder
	var re *regexp.Regexp
	for _, line := range lines {
		if h == nil {
			h = &holder{re: regexp.MustCompile("a")}
		}
		if nil == re {
			re = regexp.MustCompile("b")
		}
		if unused == nil {
			_ = regexp.MustCompile("c") // want `this pattern is the same`
		}
		_ = h.re.MatchString(line)
		_ = re.MatchString(line)
	}
}

type rule struct{ re *regexp.Regexp }

// Each of them compiles it once.
func lazyEach(ids []string, rules []rule, next func() *rule) {
	cache := map[string]*regexp.Regexp{}
	for i, id := range ids {
		if cache[id] == nil {
			cache[id] = regexp.MustCompile("^foo$") // want `this pattern is the same`
		}
		if rules[i].re == nil {
			rules[i].re = regexp.MustCompile("^foo$") // want `this pattern is the same`
		}
	}
	for _, r := range rules {
		if r.re == nil {
			r.re = regexp.MustCompile("^foo$") // want `this pattern is the same`
		}
	}
	var at *rule
	for range ids {
		at = next()
		if at.re == nil {
			at.re = regexp.MustCompile("^foo$") // want `this pattern is the same`
		}
	}
	var one rule
	for range ids {
		func() {
			if one.re == nil {
				one.re = regexp.MustCompile("^foo$")
			}
		}()
	}
}

func predeclaredRange(patterns []string) {
	var p string
	for _, p = range patterns {
		_ = regexp.MustCompile(p)
	}
}

func switchBreak(lines []string, ch <-chan string) {
	for _, line := range lines {
		if line == "stop" {
			_ = regexp.MustCompile("stop")
			break
		}
		switch line {
		case "a":
			_ = regexp.MustCompile("a") // want `this pattern is the same`
			break
		}
	}
outer:
	for _, line := range lines {
		switch line {
		case "x":
			_ = regexp.MustCompile("x")
			break outer
		}
	}
	for range 2 {
		select {
		case <-ch:
			_ = regexp.MustCompile("b") // want `this pattern is the same`
			break
		}
	}
	for range 2 {
		select {
		case <-ch:
			_ = regexp.MustCompile("done")
			return
		}
	}
}

// It runs where it stands, on each round, and its return doesn't end the loop.
func calledHere(lines []string) (n int) {
	for _, line := range lines {
		n += func() int {
			return len(regexp.MustCompile(`\d`).FindString(line)) // want `this pattern is the same`
		}()
		func() {
			defer func() { _ = regexp.MustCompile("a") }()
			go func() { _ = regexp.MustCompile("a") }()
		}()
	}

	return n
}
