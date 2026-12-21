// Package c validates in its handlers with protovalidate.
package c

import (
	"buf.build/go/protovalidate"
	"connectrpc.com/connect/v2"
)

func server() *connect.Server {
	return connect.NewServer()
}

func handle(msg any) error {
	return protovalidate.Validate(msg)
}
