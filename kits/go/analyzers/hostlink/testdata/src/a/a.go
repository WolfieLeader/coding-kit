package a

import (
	"fmt"
	"html/template"
	"net/http"
	"net/url"
)

func mail(string) error { return nil }

type message struct{ Link string }

func sendInvite(message) {}

func sent(r *http.Request, w http.ResponseWriter, page *template.Template, token string) {
	_ = mail("https://" + r.Host + "/reset?token=" + token)                                    // want `whoever sends the request writes this header`
	_ = mail(fmt.Sprintf("https://%s/reset/%s", r.Host, token))                                // want `whoever sends the request`
	_ = page.Execute(w, "https://"+r.Header.Get("X-Forwarded-Host")+"/app.js")                 // want `whoever sends the request`
	_ = page.Execute(w, map[string]any{"home": "https://" + r.Header.Get("x-forwarded-host")}) // want `whoever sends the request`

	reset := url.URL{Scheme: "https", Host: r.Host, Path: "/reset"} // want `whoever sends the request`
	_ = mail(reset.String())

	host := r.Host
	link := "https://" + host + "/join" // want `whoever sends the request`
	body := "Join us: " + link
	sendInvite(message{Link: body})
}

func secretInIt(r *http.Request, token string) string {
	return "https://" + r.Host + "/reset?token=" + token // want `whoever sends the request`
}

func right(r *http.Request, w http.ResponseWriter, base, token string, hosts map[string]bool) {
	http.Redirect(w, r, "https://"+r.Host+r.URL.Path, http.StatusMovedPermanently)
	_ = mail(base + "/reset?token=" + token)
	_ = mail("Your IP is " + r.RemoteAddr)
	_ = "https://" + r.Host + "/callback"
	_ = mail("Page: " + r.URL.Path)

	if hosts[r.Host] {
		_ = mail("https://" + r.Host + "/reset?token=" + token)
	}
}
