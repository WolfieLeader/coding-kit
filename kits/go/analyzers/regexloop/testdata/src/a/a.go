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
