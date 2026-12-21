// Written by `go run ./cmd/render` from picks.yaml: one import for every path the redis choice bans or keeps.

package redis

import (
	_ "github.com/go-redis/redis"  // want depguard
	_ "github.com/gomodule/redigo" // want depguard
	_ "github.com/redis/go-redis/v9"
	_ "github.com/redis/rueidis"          // want depguard
	_ "github.com/valkey-io/valkey-glide" // want depguard
	_ "github.com/valkey-io/valkey-go"    // want depguard
)
