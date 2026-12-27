package a

import (
	"context"
	"net/http"
	"time"
)

// None of these transports has a limit either.
func badTransports() {
	_ = &http.Client{Transport: nil}                   // want "http.Client literal has no Timeout"
	_ = &http.Client{Transport: http.DefaultTransport} // want "http.Client literal has no Timeout"
	_ = &http.Client{Transport: &http.Transport{}}     // want "http.Client literal has no Timeout"
	_ = &http.Client{Transport: http.DefaultTransport, Timeout: time.Second}

	var c http.Client // want "zero-value http.Client c has no Timeout"
	c.Transport = http.DefaultTransport

	client := &http.Client{} // want "http.Client literal has no Timeout"
	client.Transport = &http.Transport{}

	h := holder{client: &http.Client{}} // want "http.Client literal has no Timeout"
	h.client.Transport = nil
}

type withEnd struct{}

func (withEnd) RoundTrip(req *http.Request) (*http.Response, error) {
	ctx, cancel := context.WithTimeout(req.Context(), time.Second)
	defer cancel()

	return http.DefaultTransport.RoundTrip(req.WithContext(ctx))
}

// A transport of the program's own says for itself how long it waits.
func goodTransports() {
	_ = &http.Client{Transport: withEnd{}}
	_ = &http.Client{Transport: &withEnd{}}

	client := &http.Client{}
	client.Transport = withEnd{}
}

func goodWhole(limit time.Duration) (*http.Client, http.Client) {
	var c http.Client

	c = http.Client{Timeout: limit}

	client := &http.Client{}
	client = &http.Client{Timeout: limit}

	made := &http.Client{}
	made = shared()
	use(made)

	return client, c
}

func badWhole() *http.Client {
	client := &http.Client{} // want "http.Client literal has no Timeout"
	client = &http.Client{}  // want "http.Client literal has no Timeout"
	client = new(http.Client) // want `new\(http\.Client\) has no Timeout`

	return client
}

func goodInline(ctx context.Context, req *http.Request) (*http.Response, error) {
	ctx, cancel := context.WithTimeout(ctx, time.Second)
	defer cancel()

	return (&http.Client{}).Do(req.WithContext(ctx))
}

func goodInlineRequest(ctx context.Context) (*http.Response, error) {
	ctx, cancel := context.WithTimeout(ctx, time.Second)
	defer cancel()

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://example.com", nil)
	if err != nil {
		return nil, err
	}

	return new(http.Client).Do(req)
}

func goodInlineHelper(ctx context.Context) error {
	ctx, cancel := context.WithTimeout(ctx, time.Second)
	defer cancel()

	if err := call(ctx, new(http.Client)); err != nil {
		return err
	}

	return call(ctx, &http.Client{})
}

func badInline(req *http.Request) (*http.Response, error) {
	return (&http.Client{}).Do(req) // want "http.Client literal has no Timeout"
}
