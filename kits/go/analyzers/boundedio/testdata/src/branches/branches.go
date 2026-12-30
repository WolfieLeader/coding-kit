// Package branches sets the limit on some ways to the read.
package branches

import (
	"io"
	"net/http"
)

func limited(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
}

func sometimes(w http.ResponseWriter, r *http.Request, limit bool) {
	if limit {
		r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
		_, _ = io.ReadAll(r.Body)
	}
	_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
}

func inOneCase(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodPost:
		r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	case http.MethodPut:
		_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
	}
	_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
}

func inLoop(w http.ResponseWriter, r *http.Request, limits []int64) {
	for _, limit := range limits {
		r.Body = http.MaxBytesReader(w, r.Body, limit)
	}
	_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
}

func inClosure(w http.ResponseWriter, r *http.Request) func() {
	later := func() { r.Body = http.MaxBytesReader(w, r.Body, 1<<20) }
	_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`

	return later
}

func oneReader(w http.ResponseWriter, r *http.Request, limit bool) {
	body := r.Body
	if limit {
		body = http.MaxBytesReader(w, r.Body, 1<<20)
	}
	_, _ = io.ReadAll(body) // want `unbounded read of http.Request.Body`
}

func always(w http.ResponseWriter, r *http.Request, isLarge bool) {
	if isLarge {
		r.Body = http.MaxBytesReader(w, r.Body, 1<<30)
	} else {
		r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	}
	_, _ = io.ReadAll(r.Body)
}

func orLeaves(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodPost:
		r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	case http.MethodPut:
		r.Body = http.MaxBytesReader(w, r.Body, 1<<30)
	default:
		return
	}
	_, _ = io.ReadAll(r.Body)
}

// Without a body there is nothing to read.
func hasBody(w http.ResponseWriter, r *http.Request) {
	if r.Body != nil {
		r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	}
	_, _ = io.ReadAll(r.Body)
}

func atOnce(w http.ResponseWriter, r *http.Request) {
	func() { r.Body = http.MaxBytesReader(w, r.Body, 1<<20) }()
	_, _ = io.ReadAll(r.Body)
}

func before(w http.ResponseWriter, r *http.Request, tries int) {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	for range tries {
		if tries > 2 {
			_, _ = io.ReadAll(r.Body)
		}
	}
	select {
	case <-r.Context().Done():
	default:
		_, _ = io.ReadAll(r.Body)
	}
	_, _ = io.ReadAll(r.Body)
}
