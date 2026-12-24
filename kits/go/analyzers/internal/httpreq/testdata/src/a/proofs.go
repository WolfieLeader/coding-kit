package a

import (
	"net/http"
	"slices"
	"strings"
)

var visits = map[string]int{}

func siteID(string) int { return 0 }

func indexOf(string) int { return -1 }

func pick() ([]string, func(string) bool) { return nil, nil }

type context struct{ Request *http.Request }

func (context) Pair() (string, string) { return "", "" }

// Variables that are made of each other, in a condition.
func madeOfEachOther(r *http.Request) {
	a, b := r.FormValue("a"), r.FormValue("b")
	a, b = b, a
	if a != "" {
		sink(a) // want `reads r\.FormValue`
	}

	i, j := slices.Index([]string{"x"}, b), 0
	i, j = j, i
	if j >= 0 {
		sink(b) // want `checked`
	}

	c := r.FormValue("c")
	var ok bool
	ok = slices.ContainsFunc([]string{"x"}, func(string) bool { return ok })
	ok = ok || r.Method == "GET"
	if ok {
		sink(c) // want `reads r\.FormValue`
	}
}

// One call fills every argument, so none of them says anything.
func filledByOne(c context) {
	a, _ := c.Pair()
	if slices.ContainsFunc(pick()) {
		sink(a) // want `reads c\.Pair\(\)`
	}

	if strings.HasSuffix(c.Pair()) || strings.HasPrefix(c.Pair()) || strings.EqualFold(c.Pair()) {
		sink(a) // want `reads c\.Pair\(\)`
	}
}

// Nobody here has checked what the caller says.
func fromCaller(r *http.Request, open bool, strict *bool) {
	a := r.FormValue("a")
	if open && len(a) > 2 {
		ok := false
		if open {
			if open && r.Method == "GET" {
				ok = true
			}
		}
		if ok {
			sink(a) // want `reads r\.FormValue`
		}
	}

	open = open && r.Method == "GET"
	if open {
		sink(a) // want `reads r\.FormValue`
	}

	func(known bool) {
		known = known || allowed[a]
		if known {
			sink(a) // want `reads r\.FormValue`
		}
	}(open)

	b := r.FormValue("b")
	ok := allowed[b]
	strict = &ok
	if ok {
		sink(b) // want `reads r\.FormValue`
	}
	_ = strict

	var set bool
	decide(&set)
	set = set || allowed[b]
	if set {
		sink(b) // want `reads r\.FormValue`
	}
}

func decide(*bool) {}

// The answer is turned around, or only asked for sometimes.
func turned(r *http.Request, strict bool) {
	a := r.FormValue("a")
	ok := allowed[a]
	ok = !ok
	if ok {
		sink(a) // want `reads r\.FormValue`
	}

	b := r.FormValue("b")
	var refused bool
	if strict {
		refused = !allowed[b]
	}
	if refused {
		return
	}
	sink(b) // want `reads r\.FormValue`
}

// Each of the two is only as sure as the other, and one of them comes from the caller.
func leaning(r *http.Request, open bool) {
	a := r.FormValue("a")
	first, second := false, false
	first = second
	first = open
	second = first
	if first && second {
		sink(a) // want `reads r\.FormValue`
	}
}

func isKnown(r *http.Request, names []string) (ok bool) {
	a := r.FormValue("a")
	var known, either bool
	for _, name := range names {
		if name == a {
			known, ok = true, true
		}
	}
	either = known || ok
	either = either || allowed[a]
	if known {
		sink(a) // want `checked`
	}
	if ok {
		sink(a) // want `checked`
	}
	if either {
		sink(a) // want `checked`
	}

	b := r.FormValue("b")
	inList := allowed[b]
	inList = inList && r.Method == "GET"
	if !inList {
		return false
	}
	sink(b) // want `checked`

	return ok
}

// A lookup of a value that isn't there gives -1 from slices.Index and 0 from a map.
func compared(r *http.Request, names []string, limit int) {
	a := r.FormValue("a")
	if slices.Index(names, a) == 0 {
		sink(a) // want `checked`
	}
	if slices.Index(names, a) != 0 {
		sink(a) // want `reads r\.FormValue`
	}
	if slices.Index(names, a) >= -1 {
		sink(a) // want `reads r\.FormValue`
	}
	if slices.Index(names, a) > -1 {
		sink(a) // want `checked`
	}
	if slices.Index(names, a) < 5 {
		sink(a) // want `reads r\.FormValue`
	}
	if at := slices.Index(names, a); !(at < 0) {
		sink(a) // want `checked`
	}

	if visits[a] >= 0 {
		sink(a) // want `reads r\.FormValue`
	}
	if visits[a] > 0 {
		sink(a) // want `checked`
	}
	if visits[a] != 0 {
		sink(a) // want `checked`
	}
	if visits[a] == 0 {
		sink(a) // want `reads r\.FormValue`
	}
	if visits[a] >= limit {
		sink(a) // want `reads r\.FormValue`
	}

	if siteID(a) != 0 {
		sink(a) // want `checked`
	}
	if siteID(a) == 0 {
		sink(a) // want `reads r\.FormValue`
	}
	if indexOf(a) != -1 {
		sink(a) // want `checked`
	}
	if indexOf(a) >= 0 {
		sink(a) // want `checked`
	}
	if indexOf(a) >= -1 {
		sink(a) // want `reads r\.FormValue`
	}
}

// What is added to a name leaves the name in it.
func addedTo(r *http.Request) {
	a := r.FormValue("a")
	if !allowed[a] {
		a += ".example.com"
	}
	sink(a) // want `reads r\.FormValue`
}
