package a

import (
	"encoding/gob"
	"encoding/json"
	html "html/template"
	"io"
	"net/http"
	"os"
	"plugin"
	"text/template"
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
