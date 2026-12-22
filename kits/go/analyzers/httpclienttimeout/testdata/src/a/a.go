package a

import (
	"context"
	"net/http"
	"time"
)

func bad() {
	_ = &http.Client{}   // want "http.Client literal has no Timeout"
	_ = http.Client{}    // want "http.Client literal has no Timeout"
	_ = new(http.Client) // want `new\(http\.Client\) has no Timeout`

	var c http.Client // want "zero-value http.Client c has no Timeout"
	_ = c
}

func good() {
	_ = &http.Client{Timeout: 10 * time.Second}
	_ = &http.Client{Timeout: 0} // a stream that must stay open, and says so
	_ = &http.Client{Transport: &http.Transport{ResponseHeaderTimeout: 5 * time.Second}}

	var c http.Client
	c.Timeout = 5 * time.Second
	_ = c

	c2 := new(http.Client)
	c2.Timeout = 3 * time.Second
	_ = c2

	c3 := &http.Client{}
	c3.Timeout = time.Second
	_ = c3
}

// The context ends the request.
func goodContext(ctx context.Context, req *http.Request) (*http.Response, error) {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	client := &http.Client{}

	return client.Do(req.WithContext(ctx))
}

// A context that can only be cancelled sets no limit.
func badCancel(ctx context.Context, req *http.Request) (*http.Response, error) {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()

	client := &http.Client{} // want "http.Client literal has no Timeout"

	return client.Do(req.WithContext(ctx))
}
