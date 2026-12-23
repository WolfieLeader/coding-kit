package a

import "time"

const DefaultPort = 8080

const DefaultTimeout = 30 * time.Second

func Port() int { return DefaultPort }

// Status is stored and sent by number, so its values are a wire contract.
type Status int

const (
	StatusNew Status = iota
	StatusPaid
)

// CacheKey is read by older releases.
const CacheKey = "template:info"

const (
	connectBound = 10 * time.Second
	writeBound   = 5 * time.Second
	totalBound   = connectBound + writeBound
)
