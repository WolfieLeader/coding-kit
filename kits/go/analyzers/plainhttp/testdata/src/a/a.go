package a

import (
	"context"
	"fmt"
	"net/http"
	"net/url"

	"github.com/coder/websocket"
)

const payments = "http://payments.example.com"

func plain(ctx context.Context, client *http.Client, id string) {
	_, _ = http.NewRequestWithContext(ctx, http.MethodPost, "http://payments.example.com/charge", nil) // want `everyone between here and payments\.example\.com can read and change this.*use https://`
	_, _ = http.NewRequest(http.MethodPost, payments+"/charge/"+id, nil)                               // want `payments\.example\.com`
	_, _ = client.Get(fmt.Sprintf("http://api.example.com:8080/users/%s", id))                         // want `api\.example\.com`
	_, _ = http.Post("HTTP://user@api.example.com", "text/plain", nil)                                 // want `api\.example\.com`
	_, _, _ = websocket.Dial(ctx, "ws://live.example.com/feed", nil)                                   // want `live\.example\.com.*use wss://`
	_, _ = http.Get("http://8.8.8.8/")                                                                 // want `8\.8\.8\.8`

	address := "http://api.example.com/" + id
	_, _ = http.Get(address) // want `api\.example\.com`

	_, _ = http.Get(fmt.Sprintf("http://%s.example.com/", id)) // want `\*\.example\.com`
}

func right(ctx context.Context, client *http.Client, host, address string) {
	_, _ = http.Get("https://api.example.com")
	_, _ = http.Get("http://localhost:8080/health")
	_, _ = http.Get("http://127.0.0.1:8080/health")
	_, _ = http.Get("http://[::1]:8080/health")
	_, _ = http.Get("http://169.254.169.254/latest/meta-data/")
	_, _ = http.Get("http://metadata.google.internal/")
	_, _ = http.Get("http://billing:8080/")
	_, _ = http.Get("http://" + host + "/health")
	_, _ = http.Get("http://eu" + host)
	_, _ = client.Get(address)
	_, _ = url.Parse("http://www.w3.org/2000/svg")

	next := "http://api.example.com"
	if host != "" {
		next = "https://" + host
	}
	_, _ = http.Get(next)
}
