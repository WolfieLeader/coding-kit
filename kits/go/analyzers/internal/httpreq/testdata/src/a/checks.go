package a

import (
	"net/http"
	"regexp"
	"slices"
	"strings"
)

type tenant struct{ Host string }

var (
	tenants  = map[string]*tenant{}
	siteName = regexp.MustCompile(`^[a-z]+\.example\.com$`)
	domain   = "example.com"
)

func tenantByHost(string) (*tenant, error) { return nil, nil }

func isExternal(string) bool { return false }

func validateHostFormat(string) error { return nil }

func save(string) error { return nil }

func warn() {}

// The question is asked, and the answer changes nothing.
func asked(r *http.Request) {
	a := r.FormValue("a")
	if !allowed[a] {
		warn()
	}
	sink(a) // want `reads r\.FormValue`

	b := r.FormValue("b")
	_ = isAllowed(b)
	sink(b) // want `reads r\.FormValue`

	c := r.FormValue("c")
	if c == "admin" {
		return
	}
	sink(c) // want `reads r\.FormValue`

	d := r.FormValue("d")
	if d == "x" || len(d) < 9 {
		sink(d) // want `reads r\.FormValue`
	}

	e := r.FormValue("e")
	if isExternal(e) {
		sink(e) // want `reads r\.FormValue`
		return
	}
	sink(e) // want `checked`

	f := r.FormValue("f")
	sink(f) // want `reads r\.FormValue`
	if !allowed[f] {
		return
	}
	sink(f) // want `checked`

	g := r.FormValue("g")
	if !allowed[r.FormValue("other")] {
		return
	}
	sink(g) // want `reads r\.FormValue`

	h := r.FormValue("h")
	if h == r.FormValue("again") {
		sink(h) // want `reads r\.FormValue`
	}
}

// What is asked says how the text is written, not whose it is.
func shaped(r *http.Request) {
	a := r.FormValue("a")
	if err := validateHostFormat(a); err != nil {
		return
	}
	sink(a) // want `reads r\.FormValue`

	b := r.FormValue("b")
	if !strings.HasPrefix(b, "https://") {
		return
	}
	sink(b) // want `reads r\.FormValue`

	c := r.FormValue("c")
	if !strings.HasSuffix(c, "example.com") {
		return
	}
	sink(c) // want `reads r\.FormValue`

	d := r.FormValue("d")
	if err := save(d); err != nil {
		return
	}
	sink(d) // want `reads r\.FormValue`

	e := r.FormValue("e")
	if !strings.Contains(e, "example.com") {
		return
	}
	sink(e) // want `reads r\.FormValue`
}

func held(r *http.Request) {
	a := r.FormValue("a")
	if !strings.HasSuffix(a, ".example.com") {
		return
	}
	sink(a) // want `checked`

	b := r.FormValue("b")
	if !strings.HasSuffix(b, "."+domain) {
		return
	}
	sink(b) // want `checked`

	c := r.FormValue("c")
	if !siteName.MatchString(c) {
		return
	}
	sink(c) // want `checked`

	d := r.FormValue("d")
	if _, err := tenantByHost(d); err != nil {
		return
	}
	sink(d) // want `checked`

	e := r.FormValue("e")
	if tenants[e] == nil {
		return
	}
	sink(e) // want `checked`

	f := r.FormValue("f")
	if slices.Index([]string{"x"}, f) == -1 {
		return
	}
	sink(f) // want `checked`

	g := r.FormValue("g")
	if !allowed[g] {
		g = "example.com"
	}
	sink(g) // want `checked`

	h := r.FormValue("h")
	ok := false
	for _, own := range []string{"x"} {
		if own == h {
			ok = true
		}
	}
	if !ok {
		return
	}
	sink(h) // want `checked`

	i := r.FormValue("i")
	switch {
	case i == "x":
	case allowed[i]:
	default:
		return
	}
	sink(i) // want `checked`

	if j := r.FormValue("j"); allowed[j] && len(j) > 2 {
		sink(j) // want `checked`
	}
}

// A check of the old value says nothing about the new one.
func changed(r *http.Request) {
	a := r.FormValue("a")
	if !allowed[a] {
		return
	}
	a = r.FormValue("b")
	sink(a) // want `reads r\.FormValue`

	c := r.FormValue("c")
	if !allowed[c] {
		return
	}
	c += r.FormValue("d")
	sink(c) // want `reads r\.FormValue`
}
