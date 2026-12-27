package a

import (
	"flag"
	"net/http"
	"os"

	"github.com/coder/websocket"
)

const skip = true

func handlers(w http.ResponseWriter, r *http.Request, read bool) {
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{InsecureSkipVerify: true}) // want `InsecureSkipVerify turns off`
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{InsecureSkipVerify: skip}) // want `InsecureSkipVerify turns off`

	var opts websocket.AcceptOptions
	opts.InsecureSkipVerify = true // want `InsecureSkipVerify turns off`
	_, _ = websocket.Accept(w, r, &opts)

	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: []string{"app.example.com", "*"}}) // want `OriginPatterns "\*" accepts a site that anyone can register`

	// The same-origin default, an allowlist, an explicit false and a value
	// read at run time pass.
	_, _ = websocket.Accept(w, r, nil)
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: []string{"app.example.com", "*.example.com"}})
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{InsecureSkipVerify: false})
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{InsecureSkipVerify: read})
}

// A field of the same name on another type passes.
type local struct{ InsecureSkipVerify bool }

var _ = local{InsecureSkipVerify: true}

var everyone = []string{"*"}

func kept(w http.ResponseWriter, r *http.Request, given []string) {
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: everyone}) // want `OriginPatterns "\*" accepts a site that anyone can register`

	patterns, skipCheck := []string{"*"}, true
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: patterns, InsecureSkipVerify: skipCheck}) // want `OriginPatterns "\*" accepts a site that anyone can register` `InsecureSkipVerify turns off`

	// What the program picks at run time passes.
	origins, isLocal := []string{"app.example.com"}, false
	if len(given) == 0 {
		origins, isLocal = []string{"*"}, true
	}
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: origins, InsecureSkipVerify: isLocal})

	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: given})
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: append(given, "app.example.com")})
}

const InsecureSkipVerify = "insecure"

var _ = map[string]bool{InsecureSkipVerify: true}

var sites = []string{"app.example.com"}

// A value that only one way through the code gives is picked at run time too.
func picked(w http.ResponseWriter, r *http.Request, given []string) {
	isLocal := os.Getenv("ENV") == "dev"

	var (
		skip     bool
		patterns []string
	)

	fromFlag := true
	flag.BoolVar(&fromFlag, "skip-origin", false, "for local work")

	if isLocal {
		skip, patterns, given, sites = true, []string{"*"}, []string{"*"}, []string{"*"}
	}

	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: patterns, InsecureSkipVerify: skip})
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: given, InsecureSkipVerify: fromFlag})
	_, _ = websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: sites})
}
