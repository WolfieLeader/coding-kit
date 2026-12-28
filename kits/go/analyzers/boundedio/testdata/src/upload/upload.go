// Package upload reads the files of a form.
package upload

import (
	"net/http"

	"github.com/gin-gonic/gin"
)

func open(w http.ResponseWriter, r *http.Request) {
	_, _, _ = r.FormFile("photo") // want `FormFile reads the whole body, and writes to the disk what it doesn't keep in memory: set r.Body = http.MaxBytesReader\(w, r.Body, n\) before it`
	_, _, _ = r.FormFile("cover") // the first call has read all of it
}

func limited(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	_, _, _ = r.FormFile("photo")
}

func parsed(w http.ResponseWriter, r *http.Request) {
	if err := r.ParseMultipartForm(1 << 20); err != nil { // want `ParseMultipartForm reads the whole body, and writes to the disk what it doesn't keep in memory: set r.Body = http.MaxBytesReader\(w, r.Body, n\) before it`
		return
	}

	_, _, _ = r.FormFile("photo")
}

func parsedLimited(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	if err := r.ParseMultipartForm(1 << 20); err != nil {
		return
	}

	_, _, _ = r.FormFile("photo")
}

func parsedLater(w http.ResponseWriter, r *http.Request) {
	_, _, _ = r.FormFile("photo") // want `FormFile reads the whole body`
	_ = r.ParseMultipartForm(1 << 20)
}

func parsedAnother(r, other *http.Request) {
	_ = other.ParseMultipartForm(1 << 20) // want `ParseMultipartForm reads the whole body`
	_, _, _ = r.FormFile("photo")         // want `FormFile reads the whole body`
}

func openGin(c *gin.Context) {
	_, _ = c.FormFile("photo") // want `FormFile reads the whole body`
}

func openGinRequest(c *gin.Context) {
	_, _, _ = c.Request.FormFile("photo") // want `FormFile reads the whole body`
}

func limitedGin(c *gin.Context) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 1<<20)
	_, _ = c.FormFile("photo")
	_, _, _ = c.Request.FormFile("photo")
}

func parsedGin(c *gin.Context) {
	_ = c.Request.ParseMultipartForm(1 << 20) // want `ParseMultipartForm reads the whole body`
	_, _ = c.FormFile("photo")
}

func inClosure() http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		_, _, _ = r.FormFile("photo") // want `FormFile reads the whole body`
	}
}

type form struct{}

func (form) FormFile(string) {}

func another(f form) { f.FormFile("photo") }
