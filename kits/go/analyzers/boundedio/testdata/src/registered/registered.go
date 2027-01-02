// Package registered puts a limit before a handler where it is registered, by hand or with a middleware of its own.
package registered

import (
	"io"
	"net/http"
)

func limit(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
		next.ServeHTTP(w, r.WithContext(r.Context()))
	})
}

func limitTo(n int64) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler { return http.MaxBytesHandler(next, n) }
}

func limitFunc(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
		next(w, r)
	}
}

func limitCopy(w http.ResponseWriter, r *http.Request, next func(http.ResponseWriter, *http.Request)) {
	in := r.Clone(r.Context())
	in.Body = http.MaxBytesReader(w, in.Body, 1<<20)
	next(w, in)
}

func logging(next http.Handler) http.Handler { return next }

func handler() http.Handler {
	mux := http.NewServeMux()
	mux.Handle("POST /small", http.MaxBytesHandler(http.HandlerFunc(small), 1024))
	mux.Handle("POST /upload", limit(logging(http.HandlerFunc(upload))))
	mux.Handle("POST /avatar", limitTo(1024)(http.HandlerFunc(avatar)))
	mux.HandleFunc("POST /video", limitFunc(video))
	mux.HandleFunc("POST /note", func(w http.ResponseWriter, r *http.Request) { limitCopy(w, r, note) })
	mux.Handle("POST /photo", http.MaxBytesHandler(&photo{}, 1024))
	mux.Handle("POST /inline", http.MaxBytesHandler(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		_, _ = io.ReadAll(r.Body)
		_, _, _ = r.FormFile("photo")
	}), 1024))

	mux.HandleFunc("POST /open", open)
	mux.Handle("POST /export", &export{})
	mux.HandleFunc("POST /inline-open", func(_ http.ResponseWriter, r *http.Request) {
		_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
	})
	mux.Handle("POST /twice", limit(http.HandlerFunc(twice)))
	mux.Handle("PUT /twice", logging(http.HandlerFunc(twice)))

	return mux
}

func small(_ http.ResponseWriter, r *http.Request) { _, _ = io.ReadAll(r.Body) }

func upload(_ http.ResponseWriter, r *http.Request) { _, _ = io.ReadAll(r.Body) }

func avatar(_ http.ResponseWriter, r *http.Request) { _, _ = io.ReadAll(r.Body) }

func video(_ http.ResponseWriter, r *http.Request) { _, _, _ = r.FormFile("video") }

func note(_ http.ResponseWriter, r *http.Request) { _, _ = io.ReadAll(r.Body) }

type photo struct{}

func (*photo) ServeHTTP(_ http.ResponseWriter, r *http.Request) { _, _ = io.ReadAll(r.Body) }

func open(_ http.ResponseWriter, r *http.Request) {
	_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
}

type export struct{}

func (*export) ServeHTTP(_ http.ResponseWriter, r *http.Request) {
	_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
}

// Registered once with a limit, and once without.
func twice(_ http.ResponseWriter, r *http.Request) {
	_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
}

// Every handler of the mux is behind the limit.
func whole() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /first", first)

	return limit(mux)
}

func first(_ http.ResponseWriter, r *http.Request) { _, _ = io.ReadAll(r.Body) }

type server struct{ mux *http.ServeMux }

func (s *server) handler() http.Handler {
	s.mux.HandleFunc("POST /second", s.second)

	return http.MaxBytesHandler(s.mux, 1<<20)
}

func (s *server) second(_ http.ResponseWriter, r *http.Request) { _, _ = io.ReadAll(r.Body) }

// The mux is also served without the limit.
func both() (limited, open http.Handler) {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /third", third)

	return limit(mux), mux
}

func third(_ http.ResponseWriter, r *http.Request) {
	_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
}
