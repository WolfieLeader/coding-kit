package registered

import (
	"io"
	"net/http"
)

// Another package can register each of these with no limit: mux.HandleFunc("/", registered.Upload).
func exported(mux *http.ServeMux, a *API, h *hidden) {
	mux.Handle("POST /upload", limit(http.HandlerFunc(Upload)))
	mux.Handle("POST /photo", limit(&Photo{}))
	mux.Handle("POST /api", limit(http.HandlerFunc(a.Upload)))
	mux.Handle("POST /own", limit(http.HandlerFunc(a.own)))
	mux.Handle("POST /hidden", limit(http.HandlerFunc(h.Upload)))
}

func Upload(_ http.ResponseWriter, r *http.Request) {
	_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
}

type Photo struct{}

func (*Photo) ServeHTTP(_ http.ResponseWriter, r *http.Request) {
	_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
}

type API struct{ Mux *http.ServeMux }

func (*API) Upload(_ http.ResponseWriter, r *http.Request) {
	_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
}

func (*API) own(_ http.ResponseWriter, r *http.Request) { _, _ = io.ReadAll(r.Body) }

func (a *API) handler() http.Handler {
	a.Mux.HandleFunc("POST /shared", a.shared)

	return limit(a.Mux)
}

// Another package can serve api.Mux.
func (*API) shared(_ http.ResponseWriter, r *http.Request) {
	_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
}

// No other package can name the type.
type hidden struct{}

func (*hidden) Upload(_ http.ResponseWriter, r *http.Request) { _, _ = io.ReadAll(r.Body) }
