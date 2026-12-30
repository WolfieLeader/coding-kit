package routes_test

import (
	"cmp"
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"
)

// hugeSize is more than any route should take. Only a handler with no limit
// reads it all.
const hugeSize = 64 << 20

const (
	formType      = "application/x-www-form-urlencoded"
	multipartType = "multipart/form-data; boundary=x"
	otherSite     = "https://attacker.example"
)

var (
	wildcard   = regexp.MustCompile(`\{[^}]*\}`)
	debugPath  = regexp.MustCompile(`(?i)/(debug|pprof)(/|$)`)
	shared     = regexp.MustCompile(`(?i)\bpublic\b|\bs-maxage=[1-9]`)
	frameRule  = regexp.MustCompile(`(?i)frame-ancestors +[^ *]`)
	frameValue = regexp.MustCompile(`(?i)^(deny|sameorigin)$`)
)

// walk sends every route the requests that an attacker would, and returns a
// line for each problem.
//
// It sees the patterns it is given. A handler that answers before the Mux, or
// a mux inside a route such as "/admin/", has routes that it can't list:
// register them through Mux. A public route still needs a body limit, and a
// page its headers.
func walk(t *testing.T, handler http.Handler, patterns []string, signIn func(*http.Request), public map[string]string) []string {
	t.Helper()

	w := &walker{t: t, handler: handler, signIn: signIn}
	if len(patterns) == 0 {
		w.report("the service", "lists no route: pass the patterns of the Mux that serves them")
	}

	hasDebug := false

	for _, pattern := range patterns {
		method, target := request(pattern)
		if debugPath.MatchString(target) {
			hasDebug = true

			w.report(pattern, "a debug page. Serve it on a port of its own")

			continue
		}

		_, isPublic := public[pattern]
		// A pattern with no method serves them all.
		if method == "" {
			w.checkGet(pattern, target, isPublic)
			for _, write := range []string{http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete} {
				w.checkWrite(pattern, write, target, isPublic)
			}

			continue
		}

		switch method {
		case http.MethodGet:
			w.checkGet(pattern, target, isPublic)
		case http.MethodHead, http.MethodOptions:
			w.checkSession(pattern, method, target, isPublic)
		default:
			w.checkWrite(pattern, method, target, isPublic)
		}
	}

	if !hasDebug {
		w.checkDebug()
	}

	for pattern, reason := range public {
		if !slices.Contains(patterns, pattern) {
			w.report(pattern, "on the public list, and not served")
		}

		if strings.TrimSpace(reason) == "" {
			w.report(pattern, "on the public list with no reason")
		}
	}

	return w.problems
}

type walker struct {
	t        *testing.T
	handler  http.Handler
	signIn   func(*http.Request)
	problems []string
}

type answer struct {
	status int
	header http.Header
	body   []byte
}

func (w *walker) report(pattern, format string, args ...any) {
	line := pattern + ": " + fmt.Sprintf(format, args...)
	if !slices.Contains(w.problems, line) {
		w.problems = append(w.problems, line)
	}
}

// request returns the method of a pattern and a URL that it matches.
func request(pattern string) (method, target string) {
	fields := strings.Fields(pattern)
	if len(fields) > 1 {
		method = fields[0]
	}

	host, path, _ := strings.Cut(fields[len(fields)-1], "/")
	path = wildcard.ReplaceAllStringFunc(path, func(name string) string {
		if name == "{$}" {
			return ""
		}

		return "1"
	})

	return method, "http://" + cmp.Or(host, "example.com") + "/" + path
}

func (w *walker) send(method, target string, body io.Reader, edit ...func(*http.Request)) answer {
	// Ends a handler that streams for as long as its caller listens.
	ctx, cancel := context.WithTimeout(w.t.Context(), 5*time.Second)
	defer cancel()

	r := httptest.NewRequestWithContext(ctx, method, target, body)
	r.Header.Set("Origin", "http://"+r.Host)
	r.Header.Set("Sec-Fetch-Site", "same-origin")

	for _, f := range edit {
		f(r)
	}

	rec := httptest.NewRecorder()
	w.handler.ServeHTTP(rec, r)

	res := rec.Result()
	defer res.Body.Close()

	return answer{status: res.StatusCode, header: res.Header, body: rec.Body.Bytes()}
}

func contentType(value string) func(*http.Request) {
	return func(r *http.Request) {
		if value != "" {
			r.Header.Set("Content-Type", value)
		}
	}
}

func fromOtherSite(r *http.Request) {
	r.Header.Set("Origin", otherSite)
	r.Header.Set("Sec-Fetch-Site", "cross-site")
}

// A method-less route may reject a method before checking the session or origin.
func refusedMethod(pattern string, status int) bool {
	return status == http.StatusMethodNotAllowed && len(strings.Fields(pattern)) == 1
}

func (w *walker) checkSession(pattern, method, target string, isPublic bool) {
	if isPublic {
		return
	}

	// A 404 for the example value is no refusal either.
	if got := w.send(method, target, http.NoBody).status; got != http.StatusUnauthorized && !refusedMethod(pattern, got) {
		w.report(pattern, "answers %d without a session, not 401. Refuse it, or list it as public with a reason", got)
	}
}

func (w *walker) checkGet(pattern, target string, isPublic bool) {
	w.checkSession(pattern, http.MethodGet, target, isPublic)

	got := w.send(http.MethodGet, target, http.NoBody, w.signIn)
	if !isPublic && got.status == http.StatusUnauthorized {
		w.report(pattern, "answers 401 to a signed-in caller too. Fix signIn, or list the route if it has its own check")
	}

	if cache := got.header.Get("Cache-Control"); !isPublic && shared.MatchString(cache) {
		w.report(pattern, "lets a shared cache keep a signed-in answer (%s)", cache)
	}

	// The server guesses a type that the handler leaves out.
	kind := cmp.Or(got.header.Get("Content-Type"), http.DetectContentType(got.body))
	if isRedirect := got.status >= 300 && got.status < 400; isRedirect || !strings.Contains(kind, "text/html") {
		return
	}

	policy := got.header.Get("Content-Security-Policy")
	if policy == "" {
		w.report(pattern, "a page with no Content-Security-Policy")
	}

	if !frameRule.MatchString(policy) && !frameValue.MatchString(got.header.Get("X-Frame-Options")) {
		w.report(pattern, "a page that any site can frame. Send frame-ancestors or X-Frame-Options")
	}

	if got.header.Get("X-Content-Type-Options") != "nosniff" {
		w.report(pattern, "a page with no X-Content-Type-Options: nosniff")
	}
}

func (w *walker) checkWrite(pattern, method, target string, isPublic bool) {
	w.checkSession(pattern, method, target, isPublic)

	if !isPublic {
		w.checkCrossSite(pattern, method, target)

		// A caller that is refused at the door says nothing of the limit behind it.
		if w.send(method, target, http.NoBody, w.signIn).status == http.StatusUnauthorized {
			w.report(pattern, "answers 401 to a signed-in caller too. Fix signIn, or list the route if it has its own check")

			return
		}
	}

	w.checkBodyLimit(pattern, method, target)
}

func (w *walker) checkCrossSite(pattern, method, target string) {
	probe := httptest.NewRequestWithContext(w.t.Context(), method, target, http.NoBody)
	w.signIn(probe)

	// The browser adds these two to another site's request. A bearer token it never does.
	if _, _, basic := probe.BasicAuth(); !basic && len(probe.Cookies()) == 0 {
		return
	}

	// What another site can send with no CORS preflight. The last one is a Blob, which sends no type.
	types := []string{formType, multipartType, "text/plain", ""}

	preflight := w.send(http.MethodOptions, target, http.NoBody, fromOtherSite, func(r *http.Request) {
		r.Header.Set("Access-Control-Request-Method", method)
		r.Header.Set("Access-Control-Request-Headers", "content-type")
	}).header
	if preflight.Get("Access-Control-Allow-Origin") == otherSite && preflight.Get("Access-Control-Allow-Credentials") == "true" {
		types = append(types, "application/json")
	}

	for _, kind := range types {
		got := w.send(method, target, http.NoBody, w.signIn, fromOtherSite, contentType(kind)).status
		// 415: a route that takes only JSON is out of a form's reach.
		if got != http.StatusForbidden && got != http.StatusUnsupportedMediaType && !refusedMethod(pattern, got) {
			w.report(pattern, "answers %d to another site (%s), not 403", got, cmp.Or(kind, "no content type"))
			return
		}
	}
}

func (w *walker) checkBodyLimit(pattern, method, target string) {
	for _, kind := range []string{"application/json", formType, multipartType, "text/plain"} {
		body := &hugeBody{}
		if kind == multipartType {
			body.start = "--x\r\nContent-Disposition: form-data; name=\"a\"; filename=\"a\"\r\n\r\n"
		}

		got := w.send(method, target, body, w.signIn, contentType(kind)).status

		// A handler that never reads the body needs no limit.
		if body.read == hugeSize {
			w.report(pattern, "reads all %d MiB of a body (%s). Give it a limit that answers 413", hugeSize>>20, kind)
			return
		}

		// A JSON route refuses the first bytes of a form, before any limit.
		if got == http.StatusBadRequest && body.read < 64<<10 {
			continue
		}

		if body.read > 0 && got != http.StatusRequestEntityTooLarge {
			w.report(pattern, "answers %d to a body over the limit (%s), not 413", got, kind)
			return
		}
	}
}

// checkDebug looks for a debug page inside a route, such as
// http.DefaultServeMux at "/": importing net/http/pprof puts one there. A
// catch-all page answers a made-up path the same way.
func (w *walker) checkDebug() {
	madeUp := strings.NewReplacer("debug", "gubed", "pprof", "forpp")

	for _, path := range []string{"/debug", "/debug/vars", "/debug/pprof/"} {
		page := w.send(http.MethodGet, path, http.NoBody, w.signIn)
		nothing := w.send(http.MethodGet, madeUp.Replace(path), http.NoBody, w.signIn)

		if page.status != nothing.status || len(page.body) != len(nothing.body) {
			w.report("GET "+path, "a debug page. Serve it on a port of its own")
		}
	}
}

// hugeBody is start and then spaces, which every parser reads on through. It
// has no Content-Length, so a limit that trusts that header doesn't stop it.
type hugeBody struct {
	start string
	read  int
}

func (b *hugeBody) Read(p []byte) (int, error) {
	n := min(len(p), hugeSize-b.read)
	if n == 0 && len(p) > 0 {
		return 0, io.EOF
	}

	for i := range p[:n] {
		p[i] = ' '
	}

	if b.read < len(b.start) {
		copy(p[:n], b.start[b.read:])
	}

	b.read += n

	return n, nil
}
