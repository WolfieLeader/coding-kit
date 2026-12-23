// Package cases holds forms that a first version of the rule missed, or reported though they are right.
package cases

import (
	"fmt"
	"html/template"
	"net/http"
	"net/url"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/gofiber/fiber/v2"
	"github.com/labstack/echo/v4"
)

func sendMail(to, body string) error { return nil }

func basic(r *http.Request, tok string) { sendMail("a", "https://"+r.Host+"/reset?token="+tok) } // want `whoever sends the request writes this header, `

func localhostScheme(r *http.Request, tok string) {
	scheme := "https"
	if strings.HasPrefix(r.Host, "localhost") {
		scheme = "http"
	}
	sendMail("a", scheme+"://"+r.Host+"/reset?token="+tok) // want `whoever sends the request writes this header, `
}

func localhostSchemeEq(r *http.Request, tok string) {
	scheme := "https"
	if r.Host == "localhost:8080" {
		scheme = "http"
	}
	sendMail("a", fmt.Sprintf("%s://%s/reset?token=%s", scheme, r.Host, tok)) // want `whoever sends the request writes this header, `
}

func baseVar(r *http.Request, tok string) {
	base := "https://" + r.Host // want `whoever sends the request writes this header, `
	link := base + "/reset/" + tok
	sendMail("a", "Click "+link)
}

func ginGetheader(c *gin.Context, tok string) {
	sendMail("a", "https://"+c.GetHeader("X-Forwarded-Host")+"/reset?token="+tok) // want `whoever sends the request writes this header, `
}

func ginRequestHost(c *gin.Context, tok string) {
	sendMail("a", "https://"+c.Request.Host+"/reset?token="+tok) // want `whoever sends the request writes this header, `
}

func echoForm(c echo.Context, tok string) error {
	return sendMail("a", c.Scheme()+"://"+c.Request().Host+"/reset?token="+tok) // want `whoever sends the request writes this header, `
}

func fiberHostname(c *fiber.Ctx, tok string) error {
	return sendMail("a", "https://"+c.Hostname()+"/reset?token="+tok) // want `whoever sends the request writes this header, `
}

func fiberBaseurl(c *fiber.Ctx, tok string) error {
	return sendMail("a", c.BaseURL()+"/reset?token="+tok) // want `whoever sends the request writes this header, `
}

func urlFieldAssign(r *http.Request, tok string) {
	u := *r.URL
	u.Host = r.Host // want `whoever sends the request writes this header, `
	u.Scheme = "https"
	sendMail("a", u.String())
}

func urlLiteral(r *http.Request, tok string) {
	u := url.URL{Scheme: "https", Host: r.Host, Path: "/reset", RawQuery: url.Values{"token": {tok}}.Encode()} // want `whoever sends the request writes this header, `
	sendMail("a", u.String())
}

type msg struct{ b string }

func (m *msg) SetBody(t, b string) { m.b = b }

type dialer struct{}

func (dialer) DialAndSend(m *msg) error { return nil }

func gomail(r *http.Request, id string) {
	m := &msg{}
	m.SetBody("text/plain", "Confirm: https://"+r.Host+"/confirm/"+id) // want `whoever sends the request writes this header, `
	dialer{}.DialAndSend(m)
}

func templateMap(w http.ResponseWriter, r *http.Request, t *template.Template, id string) {
	data := map[string]any{}
	data["Link"] = "https://" + r.Host + "/confirm/" + id // want `whoever sends the request writes this header, `
	t.Execute(w, data)
}

func printfStyle(r *http.Request, tok string) {
	var b strings.Builder
	fmt.Fprintf(&b, "Open https://%s/reset?token=%s", r.Host, tok) // want `whoever sends the request writes this header, `
	sendMail("a", b.String())
}

func redirectCode(w http.ResponseWriter, r *http.Request, code string) {
	http.Redirect(w, r, "https://"+r.Host+"/callback?code="+code, http.StatusFound)
}

func redirect(w http.ResponseWriter, r *http.Request) {
	http.Redirect(w, r, "https://"+r.Host+r.URL.Path, http.StatusMovedPermanently)
}

func toOwnHost(w http.ResponseWriter, r *http.Request) {
	sendRedirect(w, r, "https://"+r.Host+r.URL.Path)
}

func sendRedirect(w http.ResponseWriter, r *http.Request, to string) {}

func logContains(r *http.Request, tok string) {
	isLocal := strings.Contains(r.Host, "localhost")
	_ = isLocal
	sendMail("a", "https://"+r.Host+"/reset?token="+tok) // want `whoever sends the request writes this header, `
}

func sprintfConstfmtSecond(r *http.Request, tok string) {
	host := r.Header.Get("X-Forwarded-Host")
	if host == "" {
		host = r.Host
	}
	sendMail("a", fmt.Sprintf("<a href=\"https://%s/r/%s\">x</a>", host, tok)) // want `whoever sends the request writes this header, `
}
