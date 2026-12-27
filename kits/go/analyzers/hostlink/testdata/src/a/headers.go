package a

import (
	"cmp"
	"net/http"
)

func headers(r *http.Request) {
	_ = mail("https://" + cmp.Or(r.Host, "example.com"))   // want "whoever sends"
	_ = mail("https://" + r.Header["X-Forwarded-Host"][0]) // want "whoever sends"
	_ = mail("https://" + r.Header["X-Other"][0])
	_ = mail("https://" + http.Header{"X-Forwarded-Host": {"example.com"}}["X-Forwarded-Host"][0])

	data := map[string]string{}
	data["link"], data["title"] = "https://"+r.Host, "home" // want "whoever sends"
	sendData(data)
}

func sendData(map[string]string) {}
