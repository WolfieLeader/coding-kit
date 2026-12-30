package a

import (
	"context"
	"crypto/tls"
	"net"
	"net/http"
	"time"
)

// A transport with settings and no limit waits as long as an empty one, and lost the dial limit of the default one.
func badSettings(cfg *tls.Config) {
	_ = &http.Client{Transport: &http.Transport{TLSClientConfig: cfg}} // want "http.Client literal has no Timeout"
	_ = &http.Client{Transport: &http.Transport{MaxIdleConns: 10}}     // want "http.Client literal has no Timeout"

	open := &http.Transport{TLSClientConfig: cfg}
	open.MaxIdleConns = 10
	_ = &http.Client{Transport: open} // want "http.Client literal has no Timeout"
}

func goodSettings(cfg *tls.Config, configure func(*http.Transport)) {
	_ = &http.Client{Transport: &http.Transport{TLSClientConfig: cfg, DialContext: (&net.Dialer{Timeout: time.Second}).DialContext}}

	later := &http.Transport{TLSClientConfig: cfg}
	later.TLSHandshakeTimeout = time.Second
	_ = &http.Client{Transport: later}

	handed := &http.Transport{TLSClientConfig: cfg}
	configure(handed)
	_ = &http.Client{Transport: handed}

	cloned := http.DefaultTransport.(*http.Transport).Clone()
	_ = &http.Client{Transport: cloned}
}

// The deadline is on the request of the other client.
func badOther(ctx context.Context, first, second *http.Request) {
	short, cancel := context.WithTimeout(ctx, time.Second)
	defer cancel()

	bounded := &http.Client{}
	_, _ = bounded.Do(first.WithContext(short))

	open := &http.Client{} // want "http.Client literal has no Timeout"
	_, _ = open.Do(second)

	get := &http.Client{} // want "http.Client literal has no Timeout"
	_, _ = get.Get("https://example.com")

	both := &http.Client{} // want "http.Client literal has no Timeout"
	_, _ = both.Do(first.WithContext(short))
	_, _ = both.Do(second)

	_, _ = (&http.Client{}).Do(second) // want "http.Client literal has no Timeout"
}

func makeRequest(ctx context.Context) (*http.Request, error) { return nil, nil }

type traceKey struct{}

// The deadline goes through other contexts, and through the program's own functions.
func goodChain(ctx context.Context) error {
	ctx, cancel := context.WithTimeout(ctx, time.Second)
	defer cancel()

	traced := context.WithValue(ctx, traceKey{}, 1)

	req, err := makeRequest(traced)
	if err != nil {
		return err
	}

	client := &http.Client{}
	_, err = client.Do(req)

	return err
}

// Whoever uses the prototype copies it, and gives the copy a limit.
var prototype = http.Client{CheckRedirect: nil}

func goodCopy() *http.Client {
	c := prototype
	c.Timeout = time.Second

	return &c
}

var reused = http.Client{CheckRedirect: nil} // want "http.Client literal has no Timeout"

func badCopy(req *http.Request) *http.Client {
	c := reused
	c.Timeout = time.Second
	_, _ = reused.Do(req)

	return &c
}

type caller struct{ client *http.Client }

// The caller picks the client, and its context is on each request.
func (c *caller) goodFallback(ctx context.Context) error {
	client := c.client
	if client == nil {
		client = &http.Client{}
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://example.com", nil)
	if err != nil {
		return err
	}

	_, err = client.Do(req)

	return err
}

func (c *caller) badFallback() error {
	client := c.client
	if client == nil {
		client = &http.Client{} // want "http.Client literal has no Timeout"
	}

	req, err := http.NewRequest(http.MethodGet, "https://example.com", nil)
	if err != nil {
		return err
	}

	_, err = client.Do(req)

	return err
}

func (c *caller) badRoot() error {
	client := c.client
	if client == nil {
		client = &http.Client{} // want "http.Client literal has no Timeout"
	}

	ctx := context.Background()
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, "https://example.com", nil)
	_, err := client.Do(req)

	return err
}
