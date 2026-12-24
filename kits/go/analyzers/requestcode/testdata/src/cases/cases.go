// Package cases holds forms that a first version of the rule missed, or reported though they are right.
package cases

import (
	"bytes"
	"compress/gzip"
	"encoding/base64"
	"encoding/gob"
	"encoding/json"
	"io"
	"net/http"
	"plugin"
	"strings"
	"text/template"

	"github.com/gin-gonic/gin"
	"github.com/gofiber/fiber/v2"
	"github.com/labstack/echo/v4"
)

type tplReq struct{ Template string }

func basic(r *http.Request) { template.New("x").Parse(r.FormValue("t")) } // want `whoever writes the template calls the methods `

func decodeAddr(r *http.Request) {
	var in tplReq
	json.NewDecoder(r.Body).Decode(&in)
	template.New("x").Parse(in.Template) // want `whoever writes the template calls the methods `
}

func decodePointer(r *http.Request) {
	in := &tplReq{}
	json.NewDecoder(r.Body).Decode(in)
	template.New("x").Parse(in.Template) // want `whoever writes the template calls the methods `
}

func decodeNew(r *http.Request) {
	in := new(tplReq)
	json.NewDecoder(r.Body).Decode(in)
	template.New("x").Parse(in.Template) // want `whoever writes the template calls the methods `
}

func gobCookie(r *http.Request, s any) {
	c, err := r.Cookie("session")
	if err != nil {
		return
	}
	b, _ := base64.URLEncoding.DecodeString(c.Value)
	gob.NewDecoder(bytes.NewReader(b)).Decode(s) // want `encoding/gob isn't made for bytes that a stran`
}

func gobB64Form(r *http.Request, s any) {
	b, _ := base64.URLEncoding.DecodeString(r.FormValue("s"))
	gob.NewDecoder(bytes.NewReader(b)).Decode(s) // want `encoding/gob isn't made for bytes that a stran`
}

func gobGzip(r *http.Request, s any) {
	z, _ := gzip.NewReader(r.Body)
	gob.NewDecoder(z).Decode(s) // want `encoding/gob isn't made for bytes that a stran`
}

func gobBody(r *http.Request, s any) { gob.NewDecoder(r.Body).Decode(s) } // want `encoding/gob isn't made for bytes that a stran`

func gobLimit(r *http.Request, s any) { gob.NewDecoder(io.LimitReader(r.Body, 10)).Decode(s) } // want `encoding/gob isn't made for bytes that a stran`

func pluginSuffixCheck(r *http.Request) {
	name := r.FormValue("name")
	if !strings.HasSuffix(name, ".so") {
		return
	}
	plugin.Open("/srv/plugins/" + name) // want `the request picks the code that is loaded: loo`
}

func templateContainsCheck(r *http.Request) {
	t := r.FormValue("t")
	if !strings.Contains(t, "{{") {
		return
	}
	template.New("x").Parse(t) // want `whoever writes the template calls the methods `
}

func ginQuery(c *gin.Context) { template.New("x").Parse(c.Query("t")) } // want `whoever writes the template calls the methods `

func ginBind(c *gin.Context) {
	var in tplReq
	c.ShouldBindJSON(&in)
	template.New("x").Parse(in.Template) // want `whoever writes the template calls the methods `
}

func echoBindNew(c echo.Context) { in := new(tplReq); c.Bind(in); template.New("x").Parse(in.Template) } // want `whoever writes the template calls the methods `

func fiberBodyparser(c *fiber.Ctx) {
	var in tplReq
	c.BodyParser(&in)
	template.New("x").Parse(in.Template) // want `whoever writes the template calls the methods `
}

func fiberQuery(c *fiber.Ctx) { template.New("x").Parse(c.Query("t")) } // want `whoever writes the template calls the methods `

func fiberBody(c *fiber.Ctx) { template.New("x").Parse(string(c.Body())) } // want `whoever writes the template calls the methods `

func must(r *http.Request) { template.Must(template.New("x").Parse(r.FormValue("t"))) } // want `whoever writes the template calls the methods `

func builder(r *http.Request) {
	var b strings.Builder
	b.WriteString("<p>")
	b.WriteString(r.FormValue("t"))
	template.New("x").Parse(b.String()) // want `whoever writes the template calls the methods `
}

func formfile(r *http.Request) {
	f, _, _ := r.FormFile("t")
	b, _ := io.ReadAll(f)
	template.New("x").Parse(string(b)) // want `whoever writes the template calls the methods `
}

func knownIgnored(r *http.Request, known map[string]bool, count map[string]int) {
	name := r.FormValue("name")
	count[name]++
	plugin.Open("/srv/plugins/" + name) // want `the request picks the code that is loaded: loo`
}

func readallStruct(r *http.Request) {
	b, _ := io.ReadAll(r.Body)
	var in tplReq
	json.Unmarshal(b, &in)
	template.New("x").Parse(in.Template) // want `whoever writes the template calls the methods `
}
