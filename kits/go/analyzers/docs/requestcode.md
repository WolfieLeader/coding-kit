# requestcode

Don't run or load what a request sends.

**Severity:** 🔴 Critical · **Stack:** Security · **Runs:** Always

## Why

A template is a program. Whoever writes one calls the methods of the data that you hand to it, and in `html/template` writes the page's scripts. A plugin is a program too. And the documentation of `encoding/gob` says that it isn't made for bytes that a stranger wrote.

## ❌ Bad

```go
import (
	"html/template"
	"net/http"
)

func preview(w http.ResponseWriter, r *http.Request) error {
	page, err := template.New("mail").Parse(r.FormValue("template"))
	if err != nil {
		return err
	}

	return page.Execute(w, nil)
}
```

```go
import (
	"net/http"
	"plugin"
)

func load(r *http.Request) (*plugin.Plugin, error) {
	return plugin.Open("/srv/plugins/" + r.FormValue("name"))
}
```

```go
import (
	"encoding/gob"
	"net/http"
)

func restore(w http.ResponseWriter, r *http.Request, into any) error {
	return gob.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(into)
}
```

## ✅ Good

```go
import (
	"html/template"
	"net/http"
)

var mail = template.Must(template.New("mail").Parse("Hi {{.Name}}"))

func preview(w http.ResponseWriter, r *http.Request) error {
	return mail.Execute(w, map[string]string{"Name": r.FormValue("name")})
}
```

```go
import (
	"net/http"
	"os"
	"plugin"
)

var known = map[string]bool{"billing": true, "search": true}

func load(r *http.Request) (*plugin.Plugin, error) {
	name := r.FormValue("name")
	if !known[name] {
		return nil, os.ErrNotExist
	}

	return plugin.Open("/srv/plugins/" + name)
}
```

## Details

A part of a request that becomes the text of a `text/template` or `html/template`, names the file of `plugin.Open`, or is read with `encoding/gob`. It follows a value through the variables of one function, a decoded body, and what base64 or gzip unpacks. `gosec` reports some of the same (G708, G709), and misses `html/template` and a body behind a limit.

A name passes on the lines that run only after the function held it against something of its own: a map, a list, a fixed value, or a function such as `isKnown(name)`. A question whose answer changes nothing doesn't count, and neither does one about how the name is written (`strings.HasPrefix(name, "a")`, `validateNameFormat(name)`).
