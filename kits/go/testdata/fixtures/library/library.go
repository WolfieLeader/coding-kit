// Package library holds code that only some profiles report. // want godoclint
package library

import (
	"fmt"
	"os"
	"time"
)

// Report prints, which a service and a library must not do.
func Report(name string) {
	fmt.Println(name) // want forbidigo
}

// Version returns the version.
func Version() string { return "1" }

// Zone returns the host's time zone, which a library must not depend on.
func Zone() *time.Location {
	return time.Local // want forbidigo
}

// Endpoint reads process env inside a library, which hides configuration.
func Endpoint() string {
	return os.Getenv("API_ENDPOINT") // want forbidigo
}
