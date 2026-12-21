// Package websocket is a stub of github.com/coder/websocket v1.8.17 (accept.go:22-56).
package websocket

import "net/http"

type AcceptOptions struct {
	Subprotocols       []string
	InsecureSkipVerify bool
	OriginPatterns     []string
}

type Conn struct{}

func Accept(w http.ResponseWriter, r *http.Request, opts *AcceptOptions) (*Conn, error) {
	return &Conn{}, nil
}
