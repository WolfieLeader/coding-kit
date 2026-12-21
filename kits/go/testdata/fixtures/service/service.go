// Package service holds code that only some profiles report.
package service

import (
	"fmt"
	"os"
	"time"
)

// Report prints, which a service and a library must not do.
func Report(name string) {
	fmt.Println(name) // want forbidigo
}

// Zone reads the host's time zone, which a service must not depend on.
func Zone() *time.Location {
	return time.Local // want forbidigo
}

// Shown converts to the host's time zone, which differs from machine to machine.
func Shown(t time.Time) time.Time {
	return t.Local() // want forbidigo
}

// Port reads process env outside main/config, which a service must not do.
func Port() string {
	return os.Getenv("APP_PORT") // want forbidigo
}
