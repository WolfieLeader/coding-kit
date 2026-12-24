package a

import (
	"net/http"
	"strings"
)

// The host only picks a text.

func provider(host string) string {
	name := "other"
	if strings.HasSuffix(host, "github.com") {
		name = "github"
	}

	return name
}

func provided(host string) bool {
	known := false
	if strings.HasSuffix(host, "github.com") { // want `accepts a site that someone else can register`
		known = true
	}

	return known
}

func anyOf(r *http.Request, hosts []func() string) bool {
	return strings.HasSuffix(hosts[0](), "github.com")
}

func pointed(origin *string) bool { return strings.HasSuffix(*origin, "github.com") }
