package a

import "net/http"

// One round sets the origin and another the credentials, and both go into the same answer.

func inElseOfLoop(w http.ResponseWriter, r *http.Request, names []string) {
	for _, name := range names {
		if name == "Origin" {
			w.Header().Set("Access-Control-Allow-Origin", r.Header.Get("Origin")) // want `every site may read this answer`
		} else {
			w.Header().Set("Access-Control-Allow-Credentials", "true")
		}
	}
}

func inCasesOfLoop(w http.ResponseWriter, r *http.Request, names []string) {
	h := w.Header()

	for i := range names {
		switch names[i] {
		case "credentials":
			h.Set("Access-Control-Allow-Credentials", "true")
		case "origin":
			h.Set("Access-Control-Allow-Origin", r.Header.Get("Origin")) // want `every site may read this answer`
		}
	}
}

func inBareCasesOfLoop(w http.ResponseWriter, r *http.Request, names []string) {
	for _, name := range names {
		h := w.Header()

		switch {
		case name == "credentials":
			h.Set("Access-Control-Allow-Credentials", "true")
		case name == "origin":
			h.Set("Access-Control-Allow-Origin", r.Header.Get("Origin")) // want `every site may read this answer`
		}
	}
}

func afterContinue(w http.ResponseWriter, r *http.Request, names []string) {
	for _, name := range names {
		if name == "Origin" {
			w.Header().Set("Access-Control-Allow-Origin", r.Header.Get("Origin")) // want `every site may read this answer`

			continue
		}

		w.Header().Set("Access-Control-Allow-Credentials", "true")
	}
}

func onCount(w http.ResponseWriter, r *http.Request) {
	isDone := false
	for !isDone {
		if isDone {
			w.Header().Set("Access-Control-Allow-Origin", r.Header.Get("Origin")) // want `every site may read this answer`
		} else {
			w.Header().Set("Access-Control-Allow-Credentials", "true")
		}

		isDone = true
	}
}

func inSelectOfLoop(w http.ResponseWriter, r *http.Request, first, second chan bool) {
	for range 2 {
		select {
		case <-first:
			w.Header().Set("Access-Control-Allow-Origin", r.Header.Get("Origin")) // want `every site may read this answer`
		case <-second:
			w.Header().Set("Access-Control-Allow-Credentials", "true")
		}
	}
}

func afterContinueInCase(w http.ResponseWriter, r *http.Request, names []string, kind string) {
rounds:
	for i, name := range names {
		switch kind {
		case "all":
			switch name {
			case "Origin":
				w.Header().Set("Access-Control-Allow-Origin", r.Header.Get("Origin")) // want `every site may read this answer`

				continue rounds
			}

			if i > 0 {
				w.Header().Set("Access-Control-Allow-Credentials", "true")

				break
			}
		}
	}
}

func onType(w http.ResponseWriter, r *http.Request, values []any) {
	for _, value := range values {
		switch value.(type) {
		case string:
			w.Header().Set("Access-Control-Allow-Origin", r.Header.Get("Origin")) // want `every site may read this answer`
		case int:
			w.Header().Set("Access-Control-Allow-Credentials", "true")
		}
	}
}

func lastRoundReturns(w http.ResponseWriter, r *http.Request, names []string) {
	for _, name := range names {
		if name == "Origin" {
			w.Header().Set("Access-Control-Allow-Origin", r.Header.Get("Origin")) // want `every site may read this answer`

			return
		}

		w.Header().Set("Access-Control-Allow-Credentials", "true")
	}
}

// Each of these answers gets one of the two.

func sameEachRound(w http.ResponseWriter, r *http.Request, names []string, isOpen bool) {
	for _, name := range names {
		if isOpen {
			w.Header().Set("Access-Control-Allow-Origin", r.Header.Get("Origin"))
		} else if name != "" {
			w.Header().Set("Access-Control-Allow-Credentials", "true")
		}
	}
}

func bareSwitchSameFirst(w http.ResponseWriter, r *http.Request, names []string, isOpen bool) {
	for _, name := range names {
		switch {
		case isOpen:
			w.Header().Set("Access-Control-Allow-Origin", r.Header.Get("Origin"))
		case name == "credentials":
			w.Header().Set("Access-Control-Allow-Credentials", "true")
		}
	}
}

func eachItsOwn(r *http.Request, answers []http.ResponseWriter) {
	for i, w := range answers {
		if i == 0 {
			w.Header().Set("Access-Control-Allow-Origin", r.Header.Get("Origin"))
		} else {
			w.Header().Set("Access-Control-Allow-Credentials", "true")
		}
	}
}

func twoAnswers(w, other http.ResponseWriter, r *http.Request, names []string) {
	for _, name := range names {
		if name == "Origin" {
			w.Header().Set("Access-Control-Allow-Origin", r.Header.Get("Origin"))
		} else {
			other.Header().Set("Access-Control-Allow-Credentials", "true")
		}
	}
}

func bothReturn(w http.ResponseWriter, r *http.Request, names []string) {
	for _, name := range names {
		switch name {
		case "origin":
			w.Header().Set("Access-Control-Allow-Origin", r.Header.Get("Origin"))
			return
		case "credentials":
			w.Header().Set("Access-Control-Allow-Credentials", "true")
			return
		}
	}
}

func oneRound(w http.ResponseWriter, r *http.Request, names []string) {
	for _, name := range names {
		if name == "Origin" {
			w.Header().Set("Access-Control-Allow-Origin", r.Header.Get("Origin"))
		} else {
			w.Header().Set("Access-Control-Allow-Credentials", "true")
		}

		break
	}
}

func listedInLoop(w http.ResponseWriter, r *http.Request, names []string, known map[string]bool) {
	origin := r.Header.Get("Origin")
	if !known[origin] {
		return
	}

	for _, name := range names {
		if name == "Origin" {
			w.Header().Set("Access-Control-Allow-Origin", origin)
		} else {
			w.Header().Set("Access-Control-Allow-Credentials", "true")
		}
	}
}

func inClosureOfLoop(w http.ResponseWriter, r *http.Request, names []string) []func(string) {
	var sets []func(string)
	for range names {
		sets = append(sets, func(name string) {
			if name == "Origin" {
				w.Header().Set("Access-Control-Allow-Origin", r.Header.Get("Origin"))
			} else {
				w.Header().Set("Access-Control-Allow-Credentials", "true")
			}
		})
	}

	return sets
}

func answerFor(name string) http.ResponseWriter { return nil }

func answerOfName(r *http.Request, names []string) {
	for _, name := range names {
		if name == "Origin" {
			answerFor(name).Header().Set("Access-Control-Allow-Origin", r.Header.Get("Origin"))
		} else {
			answerFor(name).Header().Set("Access-Control-Allow-Credentials", "true")
		}
	}
}
