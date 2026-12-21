// Package http is a package of the project that has the name of one in the standard library.
package http

// Client sends requests with a timeout.
type Client struct{}

// DefaultClient is this package's own client, not net/http's.
var DefaultClient = &Client{}
