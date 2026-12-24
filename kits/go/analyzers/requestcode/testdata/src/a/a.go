package a

import (
	"encoding/gob"
	"encoding/json"
	html "html/template"
	"io"
	"net/http"
	"os"
	"plugin"
	"slices"
	"strings"
	"text/template"

	"github.com/gin-gonic/gin"
	"github.com/gofiber/fiber/v2"
)

type draft struct{ Subject, Body string }

func templates(r *http.Request, saved string) {
	_, _ = html.New("mail").Parse(r.FormValue("template"))      // want `whoever writes the template calls the methods of your data and writes the page's scripts`
	_, _ = template.New("mail").Parse("Hi " + r.PathValue("t")) // want `whoever writes the template calls the methods of your data and can make it run without end`

	var in draft
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&in); err != nil {
		return
	}
	_, _ = html.New("mail").Parse(in.Body) // want `whoever writes the template`

	_, _ = html.New("mail").Parse("Hi {{.Name}}")
	_, _ = html.New("mail").Parse(saved)
}

func load(r *http.Request) error {
	_, err := plugin.Open("/srv/plugins/" + r.FormValue("name")) // want `the request picks the code that is loaded`
	return err
}

func loadKnown(r *http.Request, known map[string]bool) error {
	name := r.FormValue("name")
	if !known[name] {
		return os.ErrNotExist
	}

	_, err := plugin.Open("/srv/plugins/" + name)
	return err
}

func state(r *http.Request, into any) error {
	return gob.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(into) // want `encoding/gob isn't made for bytes that a stranger wrote`
}

func ownFile(f *os.File, into any) error { return gob.NewDecoder(f).Decode(into) }

func fiberHeader(c *fiber.Ctx) error {
	if _, err := plugin.Open(c.Locals("plugin").(string)); err != nil {
		return err
	}

	_, err := plugin.Open(c.Get("X-Plugin")) // want `the request picks the code that is loaded`
	return err
}

type handler struct{ c *fiber.Ctx }

func (h handler) header() error {
	_, err := plugin.Open(h.c.Get("X-Plugin")) // want `the request picks the code that is loaded`
	return err
}

// A middleware put the name there.
func ginStored(c *gin.Context) error {
	_, err := plugin.Open(c.GetString("plugin"))
	return err
}

type route struct{ Request *http.Request }

func (route) Pair() (string, string) { return "", "" }

func known() ([]string, func(string) bool) { return nil, nil }

// One call fills both arguments, so the question says nothing about the name.
func filledByOne(c route) {
	name, _ := c.Pair()
	if slices.ContainsFunc(known()) {
		_, _ = plugin.Open(name) // want `the request picks the code that is loaded`
	}

	if strings.HasSuffix(c.Pair()) {
		_, _ = plugin.Open(name) // want `the request picks the code that is loaded`
	}
}
