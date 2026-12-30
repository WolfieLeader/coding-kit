package routes_test

import (
	"encoding/json/jsontext"
	"encoding/json/v2"
	"errors"
	"io"
	"maps"
	"net/http"
	"net/http/httptest"
	_ "net/http/pprof" // Registers itself on http.DefaultServeMux, which one case serves.
	"reflect"
	"strconv"
	"strings"
	"testing"

	"github.com/WolfieLeader/coding-kit/kits/go/templates/routes"
)

// These tests prove the walk, and stay in the kit: a service doesn't copy them.

var (
	csrf    = http.NewCrossOriginProtection()
	healthz = map[string]string{"GET /healthz": "the load balancer has no session"}
)

func limited(next http.Handler) http.Handler { return http.MaxBytesHandler(next, 1<<20) }

func page(edit map[string]string) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'")
		w.Header().Set("X-Content-Type-Options", "nosniff")

		for name, value := range edit {
			w.Header().Set(name, value)
		}

		w.WriteHeader(http.StatusOK)
		_, _ = io.WriteString(w, "<!doctype html><p>Orders</p>")
	})
}

func answerWith(status int, name, value string) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set(name, value)
		w.WriteHeader(status)
	})
}

// allowSite answers the CORS preflight for one other site.
func allowSite(origin string) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", origin)
		w.Header().Set("Access-Control-Allow-Credentials", "true")
		w.WriteHeader(http.StatusNoContent)
	})
}

// onlyType refuses every content type but one.
func onlyType(kind string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Content-Type") != kind {
			w.WriteHeader(http.StatusUnsupportedMediaType)
			return
		}

		next.ServeHTTP(w, r)
	})
}

// onlyNumbers answers 404 to an id that isn't one, before it looks at the session.
func onlyNumbers(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if _, err := strconv.Atoi(r.PathValue("id")); err != nil {
			w.WriteHeader(http.StatusNotFound)
			return
		}

		next.ServeHTTP(w, r)
	})
}

// firstByte reads a little of the body and fails.
func firstByte(w http.ResponseWriter, r *http.Request) {
	_, _ = io.CopyN(io.Discard, r.Body, 1)

	w.WriteHeader(http.StatusInternalServerError)
}

// readJSON parses the body as JSON, whatever its type says.
func readJSON(w http.ResponseWriter, r *http.Request) {
	var value jsontext.Value

	err := json.UnmarshalRead(r.Body, &value)
	if _, ok := errors.AsType[*http.MaxBytesError](err); ok {
		w.WriteHeader(http.StatusRequestEntityTooLarge)
		return
	}

	w.WriteHeader(http.StatusBadRequest)
}

// badRequest reads the whole body, and answers 400 whatever goes wrong.
func badRequest(w http.ResponseWriter, r *http.Request) {
	_, _ = io.Copy(io.Discard, r.Body)

	w.WriteHeader(http.StatusBadRequest)
}

func TestWalk(t *testing.T) {
	t.Parallel()

	ok, read, missing := http.HandlerFunc(noContent), http.HandlerFunc(readBody), http.NotFoundHandler()

	// Each case adds its routes to a service that holds. An empty want is a service that still does.
	for _, tt := range []struct {
		name   string
		add    map[string]http.Handler
		public map[string]string
		want   string
	}{
		{name: "a service that holds"},
		{name: "a write that never reads its body", add: map[string]http.Handler{"POST /logout": csrf.Handler(signedIn(ok))}},
		{name: "a write that takes only JSON", add: map[string]http.Handler{"POST /json": signedIn(onlyType("application/json", limited(read)))}},
		{name: "a write that parses JSON whatever the type says", add: map[string]http.Handler{"POST /json": csrf.Handler(signedIn(limited(http.HandlerFunc(readJSON))))}},
		{name: "a private cache", add: map[string]http.Handler{"GET /me": signedIn(answerWith(http.StatusOK, "Cache-Control", "private, max-age=60"))}},
		{name: "X-Frame-Options in place of frame-ancestors", add: map[string]http.Handler{
			"GET /me": signedIn(page(map[string]string{"Content-Security-Policy": "default-src 'self'", "X-Frame-Options": "DENY"})),
		}},
		{name: "a redirect with a body", add: map[string]http.Handler{"GET /old": signedIn(http.RedirectHandler("/", http.StatusFound))}},
		{name: "a mux behind the session", add: map[string]http.Handler{"/legacy/": csrf.Handler(signedIn(http.NewServeMux()))}},
		{name: "a parameter that must be a number", add: map[string]http.Handler{"GET /bills/{id}": onlyNumbers(signedIn(ok))}},
		{name: "a host, a rest and an end", add: map[string]http.Handler{
			"GET api.example.com/files/{path...}": signedIn(missing), "GET /end/{$}": signedIn(ok),
		}},
		{
			name:   "a public page for every path, which answers /debug too",
			add:    map[string]http.Handler{"GET /": page(nil)},
			public: map[string]string{"GET /": "the app's shell"},
		},
		{
			name:   "CORS for one other site",
			add:    map[string]http.Handler{"OPTIONS /open": allowSite("https://app.example"), "POST /open": signedIn(onlyType("application/json", ok))},
			public: map[string]string{"OPTIONS /open": "a browser asks with no session"},
		},

		{
			name: "a write whose session is another one", add: map[string]http.Handler{"POST /admin": csrf.Handler(answerWith(http.StatusUnauthorized, "Www-Authenticate", "Basic"))},
			want: "POST /admin: answers 401 to a signed-in caller too",
		},
		{name: "no session check", add: map[string]http.Handler{"GET /orders": ok}, want: "GET /orders: answers 204 without a session"},
		{name: "a 404 for the example value", add: map[string]http.Handler{"GET /invoices/{id}": missing}, want: "GET /invoices/{id}: answers 404 without a session"},
		{name: "a route for every method", add: map[string]http.Handler{"/rpc": csrf.Handler(ok)}, want: "/rpc: answers 204 without a session"},
		{name: "a mux inside a route", add: map[string]http.Handler{"/admin/": csrf.Handler(http.NewServeMux())}, want: "/admin/: answers 404 without a session"},
		{name: "a write that takes another site's form", add: map[string]http.Handler{"POST /pay": signedIn(ok)}, want: "POST /pay: answers 204 to another site (application/x-www-form-urlencoded)"},
		{name: "a write that takes a request with no content type", add: map[string]http.Handler{"POST /pay": signedIn(onlyType("", ok))}, want: "POST /pay: answers 204 to another site (no content type)"},
		{
			name:   "CORS that lets every site send JSON",
			add:    map[string]http.Handler{"OPTIONS /open": allowSite("https://attacker.example"), "POST /open": signedIn(onlyType("application/json", ok))},
			public: map[string]string{"OPTIONS /open": "a browser asks with no session"},
			want:   "POST /open: answers 204 to another site (application/json)",
		},
		{name: "no body limit", add: map[string]http.Handler{"POST /import": csrf.Handler(signedIn(read))}, want: "POST /import: reads all 64 MiB of a body (application/json)"},
		{name: "a limit that answers something else", add: map[string]http.Handler{"POST /import": csrf.Handler(signedIn(http.HandlerFunc(firstByte)))}, want: "POST /import: answers 500 to a body over the limit (application/json)"},
		{name: "a limit on an upload that answers 400", add: map[string]http.Handler{"POST /upload": csrf.Handler(signedIn(onlyType(multipartType, limited(http.HandlerFunc(badRequest)))))}, want: "POST /upload: answers 400 to a body over the limit (multipart/form-data"},
		{
			name:   "a public write with no body limit",
			add:    map[string]http.Handler{"POST /webhook": read},
			public: map[string]string{"POST /webhook": "the provider signs it"},
			want:   "POST /webhook: reads all 64 MiB",
		},
		{name: "a signed-in answer for a shared cache", add: map[string]http.Handler{"GET /me": signedIn(answerWith(http.StatusOK, "Cache-Control", "public, max-age=60"))}, want: "GET /me: lets a shared cache keep"},
		{name: "a page that any site can frame", add: map[string]http.Handler{"GET /me": signedIn(page(map[string]string{"Content-Security-Policy": "default-src 'self'"}))}, want: "GET /me: a page that any site can frame"},
		{name: "a page with no nosniff", add: map[string]http.Handler{"GET /me": signedIn(page(map[string]string{"X-Content-Type-Options": ""}))}, want: "GET /me: a page with no X-Content-Type-Options"},
		{name: "a page with no policy", add: map[string]http.Handler{"GET /me": signedIn(page(map[string]string{"Content-Security-Policy": "", "X-Frame-Options": "DENY"}))}, want: "GET /me: a page with no Content-Security-Policy"},
		{name: "a signIn that this route refuses", add: map[string]http.Handler{"GET /me": answerWith(http.StatusUnauthorized, "WWW-Authenticate", "Bearer")}, want: "GET /me: answers 401 to a signed-in caller too"},
		{name: "a debug page", add: map[string]http.Handler{"GET /internal/pprof/": signedIn(ok)}, want: "GET /internal/pprof/: a debug page"},
		{name: "a debug page inside a route", add: map[string]http.Handler{"/": csrf.Handler(signedIn(http.DefaultServeMux))}, want: "GET /debug/pprof/: a debug page"},
		{name: "a public route that is gone", public: map[string]string{"GET /old": "it was public"}, want: "GET /old: on the public list, and not served"},
		{name: "a public route with no reason", public: map[string]string{"GET /healthz": " "}, want: "GET /healthz: on the public list with no reason"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			mux := routes.NewMux()
			mux.Handle("GET /healthz", ok)
			mux.Handle("POST /orders", csrf.Handler(signedIn(limited(read))))
			mux.Handle("GET /home", signedIn(page(nil)))

			for pattern, handler := range tt.add {
				mux.Handle(pattern, handler)
			}

			public := maps.Clone(healthz)
			maps.Copy(public, tt.public)

			got := walk(t, mux, mux.Patterns(), signIn, public)
			if tt.want == "" && len(got) > 0 || tt.want != "" && (len(got) != 1 || !strings.HasPrefix(got[0], tt.want)) {
				t.Errorf("walk reports %q, want %q", got, tt.want)
			}
		})
	}
}

// TestWalkNeedsRoutes proves that a walk over nothing doesn't pass.
func TestWalkNeedsRoutes(t *testing.T) {
	t.Parallel()

	if got := walk(t, http.NotFoundHandler(), nil, signIn, nil); len(got) != 1 || !strings.Contains(got[0], "lists no route") {
		t.Errorf("walk over no route reports %q", got)
	}
}

// TestWalkLeavesBearerWritesAlone holds the walk to what a browser does: it
// never adds a bearer token to another site's request.
func TestWalkLeavesBearerWritesAlone(t *testing.T) {
	t.Parallel()

	mux := routes.NewMux()
	mux.HandleFunc("POST /orders", func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer test" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}

		w.WriteHeader(http.StatusNoContent)
	})

	bearer := func(r *http.Request) { r.Header.Set("Authorization", "Bearer test") }
	if got := walk(t, mux, mux.Patterns(), bearer, nil); len(got) > 0 {
		t.Errorf("walk reports %q", got)
	}
}

// TestMuxServesOnlyWhatItLists proves that Mux serves its routes, and lends no
// *http.ServeMux that would take one without listing it.
func TestMuxServesOnlyWhatItLists(t *testing.T) {
	t.Parallel()

	mux := routes.NewMux()
	mux.HandleFunc("GET /health", noContent)

	res := httptest.NewRecorder()
	mux.ServeHTTP(res, httptest.NewRequestWithContext(t.Context(), http.MethodGet, "/health", http.NoBody))

	if res.Code != http.StatusNoContent {
		t.Errorf("GET /health answers %d", res.Code)
	}

	for _, f := range reflect.VisibleFields(reflect.TypeFor[routes.Mux]()) {
		if f.IsExported() {
			t.Errorf("Mux exports %s, which takes routes that Patterns doesn't list", f.Name)
		}
	}
}

func TestWalkAllMethods(t *testing.T) {
	t.Parallel()
	for _, open := range []string{"", "POST", "PUT", "PATCH", "DELETE"} {
		h := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Method == open {
				w.WriteHeader(http.StatusNoContent)
				return
			}
			w.WriteHeader(http.StatusMethodNotAllowed)
		})
		got := walk(t, h, []string{"/changes"}, signIn, nil)
		if open == "" && len(got) > 0 || open != "" && (len(got) != 2 || !strings.Contains(got[0], "204 without a session") || !strings.Contains(got[1], "204 to another site")) {
			t.Errorf("open method %q: %v", open, got)
		}
		if open == "" && len(walk(t, h, []string{"PUT /changes"}, signIn, nil)) == 0 {
			t.Error("405 on an explicitly registered PUT went unnoticed")
		}
	}
}
