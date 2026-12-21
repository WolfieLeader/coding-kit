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
