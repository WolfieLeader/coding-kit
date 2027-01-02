package registered

import (
	"io"
	"net/http"
)

// limitLarge only limits some requests.
func limitLarge(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.ContentLength > 1<<20 {
			r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
		}

		next.ServeHTTP(w, r)
	})
}

// limitOther limits a copy, and hands on the request itself.
func limitOther(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		in := r.Clone(r.Context())
		in.Body = http.MaxBytesReader(w, in.Body, 1<<20)
		next.ServeHTTP(w, r)
	})
}

// limitLate lets some requests by before the limit.
func limitLate(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPut {
			next.ServeHTTP(w, r)

			return
		}

		r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
		next.ServeHTTP(w, r)
	})
}

// limitUnless can be turned off.
func limitUnless(isOff bool) func(http.Handler) http.Handler {
	if isOff {
		return func(next http.Handler) http.Handler { return next }
	}

	return func(next http.Handler) http.Handler { return http.MaxBytesHandler(next, 1<<20) }
}

func broken(mux *http.ServeMux) {
	mux.Handle("POST /large", limitLarge(http.HandlerFunc(large)))
	mux.Handle("POST /other", limitOther(http.HandlerFunc(other)))
	mux.Handle("POST /late", limitLate(http.HandlerFunc(late)))
	mux.Handle("POST /unless", limitUnless(true)(http.HandlerFunc(unless)))
}

func large(_ http.ResponseWriter, r *http.Request) {
	_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
}

func other(_ http.ResponseWriter, r *http.Request) {
	_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
}

func late(_ http.ResponseWriter, r *http.Request) {
	_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
}

func unless(_ http.ResponseWriter, r *http.Request) {
	_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
}
