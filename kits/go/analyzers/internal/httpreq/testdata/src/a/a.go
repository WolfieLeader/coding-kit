package a

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
)

type input struct {
	Name string `json:"name"`
	Age  int    `json:"age"`
}

var allowed = map[string]bool{}

func sink(any) {}

func isAllowed(string) bool { return false }

func validate(string) error { return errors.New("no") }

func direct(r *http.Request) {
	sink(r.Host)                        // want `reads r\.Host`
	sink(r.FormValue("name"))           // want `reads r\.FormValue\("name"\)`
	sink(r.URL.Query().Get("name"))     // want `reads r\.URL\.Query\(\)\.Get\("name"\)`
	sink(r.URL.Path)                    // want `reads r\.URL\.Path`
	sink(r.PathValue("id"))             // want `reads r\.PathValue\("id"\)`
	sink(r.Header["X-Name"][0])         // want `reads r\.Header`
	sink("a" + strings.ToLower(r.Host)) // want `reads r\.Host`
	sink([]byte(r.UserAgent()))         // want `reads r\.UserAgent\(\)`
	sink(io.LimitReader(r.Body, 10))    // want `reads r\.Body`
	sink(r.Context())
	sink(r.ContentLength)
	sink(strconv.Quote(r.Host))
	sink(len(r.Host))
	sink("fixed")
}

func throughVariables(w http.ResponseWriter, r *http.Request) {
	name := r.FormValue("name")
	link := "https://" + name
	sink(link) // want `reads r\.FormValue`

	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 10))
	sink(body) // want `reads r\.Body`
	sink(err)

	var in input
	if err := json.Unmarshal(body, &in); err != nil {
		return
	}
	sink(in.Name) // want `reads in\.Name`
	sink(in.Age)

	var other input
	if err := json.NewDecoder(r.Body).Decode(&other); err != nil {
		return
	}
	sink(other.Name) // want `reads other\.Name`

	if name == "" || len(name) > 10 {
		return
	}
	sink(name) // want `reads r\.FormValue`

	a, b := "", ""
	a, b = b, a
	sink(a)
}

func inClosure(r *http.Request) func() {
	name := r.FormValue("name")

	return func() { sink(name) } // want `reads r\.FormValue`
}

func checked(r *http.Request, u *url.URL, names []string) {
	host := r.Host
	if !allowed[host] {
		return
	}
	sink(host) // want `checked`

	if r.FormValue("a") != "b" {
		return
	}
	sink(r.FormValue("a")) // want `checked`

	c := r.FormValue("c")
	if !slices.Contains(names, c) {
		return
	}
	sink(c) // want `checked`

	d := r.FormValue("d")
	if !isAllowed(d) {
		return
	}
	sink(d) // want `checked`

	e := r.FormValue("e")
	if err := validate(e); err != nil {
		return
	}
	sink(e) // want `checked`

	f := r.FormValue("f")
	switch f {
	case "x", "y":
		sink(f) // want `checked`
	}

	g, _, _ := strings.Cut(r.FormValue("g"), "/")
	sink(g) // want `reads r\.FormValue`
}

type sites struct{ byHost map[string]string }

func fieldOfOurs(r *http.Request, s sites) {
	if s.byHost != nil {
		sink(r.Host) // want `reads r\.Host`
	}
}

func URLParam(r *http.Request, name string) string { return "" }

func router(r *http.Request) {
	sink(URLParam(r, "id")) // want `reads URLParam\(r, "id"\)`
}
