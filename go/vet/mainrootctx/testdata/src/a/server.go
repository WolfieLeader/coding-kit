package main

import "context"

// forbidigo reports a root context in every file but main.go, so this one is
// left to it.
func serve() {
	_ = context.Background()
}
