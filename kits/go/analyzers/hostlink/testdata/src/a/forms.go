package a

import (
	"net/http"
	"net/url"
	"strings"
)

func checkedInPlace(r *http.Request, hosts map[string]bool, token string) bool {
	return hosts[r.Host] && mail("https://"+r.Host+"/reset?token="+token) == nil
}

func refusedInPlace(r *http.Request, hosts map[string]bool, token string) bool {
	return !hosts[r.Host] || mail("https://"+r.Host+"/reset?token="+token) == nil
}

func uncheckedInPlace(r *http.Request, hosts map[string]bool, token string) bool {
	return hosts[r.Host] || mail("https://"+r.Host+"/reset?token="+token) == nil // want `whoever sends the request`
}

func partOfHost(r *http.Request, token string) {
	host := &r.Host
	_ = mail("https://" + r.Host[:strings.Index(r.Host, ":")] + "/reset?token=" + token) // want `whoever sends the request`
	_ = mail("https://" + *host + "/reset?token=" + token)                               // want `whoever sends the request`
}

func inList(r *http.Request, token string) {
	links := []*url.URL{{Scheme: "https", Host: r.Host, Path: "/reset", RawQuery: token}} // want `whoever sends the request`

	_ = mail(links[0].String())
}

func fromReferer(r *http.Request, token string) error {
	from, err := url.Parse(r.Header.Get("X-Forwarded-Host"))
	if err != nil {
		return err
	}

	return mail("https://" + from.Host + "/reset?token=" + token) // want `whoever sends the request`
}

func ownURL(string) (*url.URL, error) { return nil, nil }

func fromConfig(r *http.Request, token string) error {
	from, err := ownURL(r.Header.Get("X-Forwarded-Host"))
	if err != nil {
		return err
	}

	return mail("https://" + from.Host + "/reset?token=" + token)
}

type mailData struct{ Name, Link string }

func intoField(r *http.Request, token string) error {
	link := "https://" + r.Host + "/reset?token=" + token // want `whoever sends the request`

	var data mailData
	data.Name, data.Link = "you", link
	data.Link = link

	return mailWith(data)
}

func mailWith(any) error { return nil }
