// Package cases holds forms that a first version of the rule missed, or reported though they are right.
package cases

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/labstack/echo/v4"
)

const pub = "public, max-age=300"

func basic(w http.ResponseWriter, r *http.Request) {
	c, _ := r.Cookie("s")
	w.Header().Set("Cache-Control", pub) // want `this answer is made from what one visitor sent`
	w.Write([]byte(c.Value))
}

func methodSwitch(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		c, _ := r.Cookie("s")
		w.Header().Set("Cache-Control", pub) // want `this answer is made from what one visitor sent`
		w.Write([]byte(c.Value))
	}
}

func ifGet(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet {
		c, _ := r.Cookie("s")
		w.Header().Set("Cache-Control", pub) // want `this answer is made from what one visitor sent`
		w.Write([]byte(c.Value))
	}
}

func ifCookieOk(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie("s"); err == nil {
		w.Header().Set("Cache-Control", pub) // want `this answer is made from what one visitor sent`
		w.Write([]byte(c.Value))
	}
}

func ginHeader(c *gin.Context) {
	v, _ := c.Cookie("s")
	c.Header("Cache-Control", pub) // want `this answer is made from what one visitor sent`
	c.String(200, v)
}

func echoForm(c echo.Context) error {
	v, _ := c.Cookie("s")
	c.Response().Header().Set("Cache-Control", pub) // want `this answer is made from what one visitor sent`
	return c.String(200, v.Value)
}

func cdnHeader(w http.ResponseWriter, r *http.Request) {
	c, _ := r.Cookie("s")
	w.Header().Set("CDN-Cache-Control", pub) // want `this answer is made from what one visitor sent`
	w.Write([]byte(c.Value))
}

func protoRedirect(w http.ResponseWriter, r *http.Request) {
	if r.Header.Get("X-Forwarded-Proto") == "http" {
		http.Redirect(w, r, "https://example.com"+r.URL.Path, 301)
		return
	}
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	http.ServeFile(w, r, "logo.svg")
}

func overridePrivate(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", pub)
	if c, err := r.Cookie("s"); err == nil {
		w.Header().Set("Cache-Control", "private, no-store")
		w.Write([]byte(c.Value))
	}
}

func returnBefore(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie("s"); err == nil {
		w.Header().Set("Cache-Control", "private, no-store")
		w.Write([]byte(c.Value))
		return
	}
	w.Header().Set("Cache-Control", pub)
	w.Write([]byte("hello"))
}

func varValue(w http.ResponseWriter, r *http.Request) {
	c, _ := r.Cookie("s")
	cc := "public, max-age=300"
	w.Header().Set("Cache-Control", cc) // want `this answer is made from what one visitor sent`
	w.Write([]byte(c.Value))
}
