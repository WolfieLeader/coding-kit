package a

import (
	"context"
	"net/http"
	"time"
)

func bad() {
	_ = &http.Client{}     // want "http.Client literal has no Timeout"
	_ = http.Client{}      // want "http.Client literal has no Timeout"
	_ = new(http.Client)   // want `new\(http\.Client\) has no Timeout`
	_ = new(http.Client{}) // want "http.Client literal has no Timeout"

	var c http.Client // want "zero-value http.Client c has no Timeout"
	_ = c
}

func good() {
	_ = &http.Client{Timeout: 10 * time.Second}
	_ = new(http.Client{Timeout: 10 * time.Second})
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

func goodRequestWithContext(ctx context.Context) (*http.Response, error) {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	client := &http.Client{}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://example.com", nil)
	if err != nil {
		return nil, err
	}

	return client.Do(req)
}

// A context that can only be cancelled sets no limit.
func badCancel(ctx context.Context, req *http.Request) (*http.Response, error) {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()

	client := &http.Client{} // want "http.Client literal has no Timeout"

	return client.Do(req.WithContext(ctx))
}

func call(context.Context, *http.Client) error { return nil }

// The helper gets the client together with the deadline.
func goodHelper(ctx context.Context) error {
	ctx, cancel := context.WithDeadlineCause(ctx, time.Now().Add(time.Second), context.Canceled)
	defer cancel()

	client := &http.Client{}

	return call(ctx, client)
}

type options struct{ client *http.Client }

func dial(context.Context, *options) error { return nil }

func goodOptions(ctx context.Context) error {
	ctx, cancel := context.WithTimeout(ctx, time.Second)
	defer cancel()

	client := http.Client{}

	return dial(ctx, &options{client: &client})
}

// The deadline is on something else.
func badElsewhere(ctx context.Context, req *http.Request) (*http.Response, error) {
	short, cancel := context.WithTimeout(ctx, time.Second)
	defer cancel()
	<-short.Done()

	client := &http.Client{} // want "http.Client literal has no Timeout"

	return client.Do(req.WithContext(ctx))
}

// A client that outlives the function is used without this deadline.
type api struct{ client *http.Client }

func badField(ctx context.Context, req *http.Request) (*api, error) {
	ctx, cancel := context.WithTimeout(ctx, time.Second)
	defer cancel()

	a := &api{client: &http.Client{}} // want "http.Client literal has no Timeout"
	_, err := a.client.Do(req.WithContext(ctx))

	return a, err
}

func goodNewLiteralSetLater() *http.Client {
	c := new(http.Client{})
	c.Timeout = 10 * time.Second

	return c
}

func goodNewCopySetLater() *http.Client {
	c := new(*http.DefaultClient)
	c.Timeout = 10 * time.Second

	return c
}

var limited = http.Client{Timeout: 10 * time.Second}

func goodNewCopy() *http.Client { return new(limited) }

func badNewCopy() *http.Client {
	return new(*http.DefaultClient) // want `new\(\*http\.DefaultClient\) has no Timeout`
}
