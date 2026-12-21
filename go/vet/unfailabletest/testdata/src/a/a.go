package a

import "time"

const DefaultPort = 8080

const DefaultTimeout = 30 * time.Second

func Port() int { return DefaultPort }
