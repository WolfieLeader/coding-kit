package a

import (
	"net/http"
	"slices"
	"strings"
)

// Each way through a function that a check can hold on, and the way beside it that nothing checked.

func inElse(w http.ResponseWriter, r *http.Request, known map[string]bool) {
	origin := r.Header.Get("Origin")
	if !known[origin] {
		w.WriteHeader(http.StatusForbidden)
	} else {
		w.Header().Set("Access-Control-Allow-Origin", origin)
		w.Header().Set("Access-Control-Allow-Credentials", "true")
	}
}

func inThen(w http.ResponseWriter, r *http.Request, known map[string]bool) {
	origin := r.Header.Get("Origin")
	if !known[origin] {
		w.Header().Set("Access-Control-Allow-Origin", origin) // want `every site may read this answer`
		w.Header().Set("Access-Control-Allow-Credentials", "true")
	}
}

func afterElse(w http.ResponseWriter, r *http.Request, known map[string]bool) {
	origin := r.Header.Get("Origin")
	if known[origin] {
		w.Header().Add("Vary", "Origin")
	} else {
		return
	}

	w.Header().Set("Access-Control-Allow-Origin", origin)
	w.Header().Set("Access-Control-Allow-Credentials", "true")
}

func afterElseIf(w http.ResponseWriter, r *http.Request, known map[string]bool) {
	origin := r.Header.Get("Origin")
	if origin == "" {
		return
	} else if !known[origin] {
		return
	}

	w.Header().Set("Access-Control-Allow-Origin", origin)
	w.Header().Set("Access-Control-Allow-Credentials", "true")
}

func afterBothLeave(w http.ResponseWriter, r *http.Request, known map[string]bool, quiet bool) {
	origin := r.Header.Get("Origin")
	if !known[origin] {
		if quiet {
			return
		} else {
			panic("unknown site")
		}
	}

	w.Header().Set("Access-Control-Allow-Origin", origin)
	w.Header().Set("Access-Control-Allow-Credentials", "true")
}

func afterOneLeaves(w http.ResponseWriter, r *http.Request, known map[string]bool, quiet bool) {
	origin := r.Header.Get("Origin")
	if !known[origin] {
		if quiet {
			return
		}
	}

	w.Header().Set("Access-Control-Allow-Origin", origin) // want `every site may read this answer`
	w.Header().Set("Access-Control-Allow-Credentials", "true")
}

func inLoop(w http.ResponseWriter, r *http.Request, known map[string]bool) {
	origin := r.Header.Get("Origin")
	for known[origin] {
		w.Header().Set("Access-Control-Allow-Origin", origin)
		w.Header().Set("Access-Control-Allow-Credentials", "true")

		return
	}
}

func inSelect(w http.ResponseWriter, r *http.Request, known map[string]bool, ready <-chan struct{}) {
	origin := r.Header.Get("Origin")
	select {
	case <-ready:
		if !known[origin] {
			return
		}

		w.Header().Set("Access-Control-Allow-Origin", origin)
		w.Header().Set("Access-Control-Allow-Credentials", "true")
	}
}

func inDefault(w http.ResponseWriter, r *http.Request, known map[string]bool) {
	origin := r.Header.Get("Origin")
	switch {
	case !known[origin]:
		w.WriteHeader(http.StatusForbidden)
	default:
		w.Header().Set("Access-Control-Allow-Origin", origin)
		w.Header().Set("Access-Control-Allow-Credentials", "true")
	}
}

func afterSwitch(w http.ResponseWriter, r *http.Request, known map[string]bool) {
	origin := r.Header.Get("Origin")
	switch {
	case !known[origin]:
		return
	}

	w.Header().Set("Access-Control-Allow-Origin", origin)
	w.Header().Set("Access-Control-Allow-Credentials", "true")
}

// `break` leaves the switch, and what follows it still runs.
func afterBreak(w http.ResponseWriter, r *http.Request, known map[string]bool) {
	origin := r.Header.Get("Origin")
	switch {
	case known[origin]:
	default:
		break
	}

	w.Header().Set("Access-Control-Allow-Origin", origin) // want `every site may read this answer`
	w.Header().Set("Access-Control-Allow-Credentials", "true")
}

func afterBreakInside(w http.ResponseWriter, r *http.Request, known map[string]bool, open bool) {
	origin := r.Header.Get("Origin")
	switch {
	case !known[origin]:
		if open {
			break
		}

		return
	}

	w.Header().Set("Access-Control-Allow-Origin", origin) // want `every site may read this answer`
	w.Header().Set("Access-Control-Allow-Credentials", "true")
}

// The `break` belongs to the loop inside the case.
func afterInnerBreak(w http.ResponseWriter, r *http.Request, known map[string]bool, logs []string) {
	origin := r.Header.Get("Origin")
	switch {
	case !known[origin]:
		for range logs {
			break
		}

		return
	}

	w.Header().Set("Access-Control-Allow-Origin", origin)
	w.Header().Set("Access-Control-Allow-Credentials", "true")
}

func eachSite(w http.ResponseWriter, r *http.Request, sites []string) {
	origin := r.Header.Get("Origin")
	if slices.ContainsFunc(sites, func(site string) bool { return site == origin }) {
		w.Header().Set("Access-Control-Allow-Origin", origin)
		w.Header().Set("Access-Control-Allow-Credentials", "true")
	}
}

func eachSiteOfAny(w http.ResponseWriter, r *http.Request, sites []string) {
	origin := r.Header.Get("Origin")
	if slices.ContainsFunc(sites, func(site string) bool { return site != "" }) {
		w.Header().Set("Access-Control-Allow-Origin", origin) // want `every site may read this answer`
		w.Header().Set("Access-Control-Allow-Credentials", "true")
	}
}

func foundLater(w http.ResponseWriter, r *http.Request, sites []string) {
	origin := r.Header.Get("Origin")

	at := slices.Index(sites, origin)
	if at >= 0 {
		w.Header().Set("Access-Control-Allow-Origin", origin)
		w.Header().Set("Access-Control-Allow-Credentials", "true")
	}
}

func askedInVariable(w http.ResponseWriter, r *http.Request, allows func(string) bool) {
	origin := r.Header.Get("Origin")
	if allows(origin) {
		w.Header().Set("Access-Control-Allow-Origin", origin)
		w.Header().Set("Access-Control-Allow-Credentials", "true")
	}
}

func eitherSite(w http.ResponseWriter, r *http.Request, known map[string]bool, site string) {
	origin := r.Header.Get("Origin")

	ok := origin == site
	ok = ok || known[origin]

	if ok {
		w.Header().Set("Access-Control-Allow-Origin", origin)
		w.Header().Set("Access-Control-Allow-Credentials", "true")
	}
}

// A break leaves the switch, and continue goes on with the loop: the code after them still runs.

func setInCase(w http.ResponseWriter, r *http.Request, kind string) {
	switch kind {
	case "page":
		w.Header().Set("Access-Control-Allow-Origin", r.Header.Get("Origin")) // want `every site may read this answer`
		break
	}

	w.Header().Set("Access-Control-Allow-Credentials", "true")
}

func setInLoop(w http.ResponseWriter, r *http.Request, names []string) {
	for _, name := range names {
		if name == "Origin" {
			w.Header().Set("Access-Control-Allow-Origin", r.Header.Get("Origin")) // want `every site may read this answer`

			continue
		}

		w.Header().Add("Vary", name)
	}

	w.Header().Set("Access-Control-Allow-Credentials", "true")
}

func setInSelect(w http.ResponseWriter, r *http.Request, done chan bool) {
	select {
	case <-done:
		w.Header().Set("Access-Control-Allow-Origin", r.Header.Get("Origin"))
		return
	default:
	}

	w.Header().Set("Access-Control-Allow-Credentials", "true")
}

func setInOtherCases(w http.ResponseWriter, r *http.Request, kind string) {
	switch kind {
	case "page":
		w.Header().Set("Access-Control-Allow-Origin", r.Header.Get("Origin"))
	case "own":
		w.Header().Set("Access-Control-Allow-Credentials", "true")
	}
}

func setInOtherSelects(w http.ResponseWriter, r *http.Request, first, second chan bool) {
	select {
	case <-first:
		w.Header().Set("Access-Control-Allow-Origin", r.Header.Get("Origin"))
	case <-second:
		w.Header().Set("Access-Control-Allow-Credentials", "true")
	}
}

func setAndLeftOuter(w http.ResponseWriter, r *http.Request, names []string) {
outer:
	for range 2 {
		for _, name := range names {
			if name == "Origin" {
				w.Header().Set("Access-Control-Allow-Origin", r.Header.Get("Origin")) // want `every site may read this answer`

				break outer
			}
		}
	}

	w.Header().Set("Access-Control-Allow-Credentials", "true")
}

func setAndSkipped(r *http.Request, answers []http.ResponseWriter, names []string) {
outer:
	for _, w := range answers {
		for _, name := range names {
			if name == "Origin" {
				w.Header().Set("Access-Control-Allow-Origin", r.Header.Get("Origin"))

				continue outer
			}
		}

		w.Header().Set("Access-Control-Allow-Credentials", "true")
	}
}

// Each answer here gets one of the two headers.
func setAndLeft(r *http.Request, answers map[string]http.ResponseWriter) {
	for name, w := range answers {
		switch name {
		case "Origin":
			w.Header().Set("Access-Control-Allow-Origin", r.Header.Get("Origin"))
			return
		case "Host":
			w.Header().Set("Access-Control-Allow-Origin", r.Header.Get("Origin"))

			continue
		}

		if name == "Referer" {
			w.Header().Set("Access-Control-Allow-Origin", r.Header.Get("Origin"))

			continue
		}

		w.Header().Set("Access-Control-Allow-Credentials", "true")
	}
}

func afterBlock(w http.ResponseWriter, r *http.Request, known map[string]bool, first, second bool) {
	origin := r.Header.Get("Origin")
	if !known[origin] {
		if first {
			return
		} else if second {
			return
		} else {
			{
				return
			}
		}
	}

	w.Header().Set("Access-Control-Allow-Origin", origin)
	w.Header().Set("Access-Control-Allow-Credentials", "true")
}

func afterWait(w http.ResponseWriter, r *http.Request, known map[string]bool, done chan bool) {
	origin := r.Header.Get("Origin")
	if !known[origin] {
		<-done
	}

	w.Header().Set("Access-Control-Allow-Origin", origin) // want `every site may read this answer`
	w.Header().Set("Access-Control-Allow-Credentials", "true")
}

// Not every yes is an answer about this origin.

type flags struct{ on bool }

func onAnotherYes(w http.ResponseWriter, r *http.Request, f flags, sites []string) {
	origin := r.Header.Get("Origin")
	if f.on {
		w.Header().Set("Access-Control-Allow-Origin", origin) // want `every site may read this answer`
		w.Header().Set("Access-Control-Allow-Credentials", "true")
	}
}

func isKnown(site string) bool { return site == "https://example.com" }

func onAnotherQuestion(w http.ResponseWriter, r *http.Request, sites []string) {
	origin := r.Header.Get("Origin")
	if slices.ContainsFunc(sites, isKnown) {
		w.Header().Set("Access-Control-Allow-Origin", origin) // want `every site may read this answer`
		w.Header().Set("Access-Control-Allow-Credentials", "true")
	}
}

func onNoPrefix(w http.ResponseWriter, r *http.Request) {
	origin := r.Header.Get("Origin")
	if !strings.HasSuffix(origin, ".example.com") {
		w.Header().Set("Access-Control-Allow-Origin", origin) // want `every site may read this answer`
		w.Header().Set("Access-Control-Allow-Credentials", "true")
	}
}

func onLongName(w http.ResponseWriter, r *http.Request, sites [4]string, at int) {
	origin := r.Header.Get("Origin")
	if len(origin) > 8 || sites[at] != "" {
		w.Header().Set("Access-Control-Allow-Origin", origin) // want `every site may read this answer`
		w.Header().Set("Access-Control-Allow-Credentials", "true")
	}
}

// `break outer` passes the inner label by.
func setAndLeftBoth(r *http.Request, answers []http.ResponseWriter, names []string) {
outer:
	for _, w := range answers {
	inner:
		for _, name := range names {
			switch name {
			case "":
				continue inner
			case "Origin":
				w.Header().Set("Access-Control-Allow-Origin", r.Header.Get("Origin"))

				break outer
			}
		}

		w.Header().Set("Access-Control-Allow-Credentials", "true")
	}
}

type route struct {
	prefix string
	isOff  bool
}

// What stands before the header can leave the loop: the header still ends in return.
func setForRoute(w http.ResponseWriter, r *http.Request, routes []route, kind string) {
	for _, rt := range routes {
		if !strings.HasPrefix(r.URL.Path, rt.prefix) {
			continue
		}

		if rt.isOff {
			break
		}

		w.Header().Set("Access-Control-Allow-Origin", r.Header.Get("Origin"))

		return
	}

	switch kind {
	case "public":
		if len(routes) == 0 {
			break
		}

		w.Header().Set("Access-Control-Allow-Origin", r.Header.Get("Origin"))

		return
	}

	w.Header().Set("Access-Control-Allow-Origin", "https://app.example.com")
	w.Header().Set("Access-Control-Allow-Credentials", "true")
}

// The caller says whether every site is let in, and nothing holds that against a list.
func whenOpen(w http.ResponseWriter, r *http.Request, allowAll bool) {
	allowAll = allowAll && r.Method == http.MethodGet
	if allowAll {
		w.Header().Set("Access-Control-Allow-Origin", r.Header.Get("Origin")) // want `every site may read this answer`
		w.Header().Set("Access-Control-Allow-Credentials", "true")
	}
}

// slices.Index gives -1 for a site that isn't there, and a map gives 0.
func foundAnywhere(w http.ResponseWriter, r *http.Request, sites []string, counts map[string]int) {
	origin := r.Header.Get("Origin")
	if slices.Index(sites, origin) >= -1 || counts[origin] >= 0 {
		w.Header().Set("Access-Control-Allow-Origin", origin) // want `every site may read this answer`
		w.Header().Set("Access-Control-Allow-Credentials", "true")
	}
}

func foundFirst(w http.ResponseWriter, r *http.Request, sites []string) {
	origin := r.Header.Get("Origin")
	if slices.Index(sites, origin) == 0 {
		w.Header().Set("Access-Control-Allow-Origin", origin)
		w.Header().Set("Access-Control-Allow-Credentials", "true")
	}
}

func notFirst(w http.ResponseWriter, r *http.Request, sites []string) {
	origin := r.Header.Get("Origin")
	if slices.Index(sites, origin) != 0 {
		w.Header().Set("Access-Control-Allow-Origin", origin) // want `every site may read this answer`
		w.Header().Set("Access-Control-Allow-Credentials", "true")
	}
}
