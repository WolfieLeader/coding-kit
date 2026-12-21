// Package cli holds code that the cli profile accepts and other profiles
// report: a command may print, and may show times in the user's zone.
package cli

import (
	"fmt"
	"time"
)

// Report prints a name.
func Report(name string) {
	fmt.Println(name)
}

// Zone returns the user's time zone.
func Zone() *time.Location {
	return time.Local
}
