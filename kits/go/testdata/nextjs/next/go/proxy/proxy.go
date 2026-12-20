// Package proxy stands in for nextjs.org/go/proxy from next@16.5.3.
package proxy

import "net/http"

// Config configures which requests proxy.go runs on.
type Config struct {
	Matcher []Matcher
}

// Matcher selects proxy requests using the Next.js matcher syntax.
type Matcher struct {
	Source  string
	Has     []Condition
	Missing []Condition
	Locale  bool
}

// Condition tests a header, cookie, query parameter, or host.
type Condition struct {
	Type  string
	Key   string
	Value string
}

// Option changes how the request continues.
type Option func(*options)

type options struct {
	headers http.Header
}

// WithRequestHeaders replaces the downstream request headers.
func WithRequestHeaders(headers http.Header) Option {
	return func(o *options) { o.headers = headers }
}

// Next continues routing the request.
func Next(_ http.ResponseWriter, _ ...Option) {}

// Rewrite routes the request to another URL.
func Rewrite(_ http.ResponseWriter, _ string, _ ...Option) {}
