package a

import "connectrpc.com/connect/v2"

// Test files are skipped.
func newTestServer() *connect.Server {
	return connect.NewServer()
}
