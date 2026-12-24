package a

import (
	"net/http"
	"os"
	"strings"
)

func goodWordOfHeader(r *http.Request, want string) bool {
	for _, token := range strings.Split(r.Header.Get("Connection"), ",") {
		name := strings.TrimSpace(token)
		if name == want || strings.ToLower(token) == want {
			return true
		}
	}

	return false
}

func goodSecretFile(r *http.Request) bool { return r.URL.Path == os.Getenv("TOKEN_FILE") }

func badHeader(r *http.Request, token string) bool {
	return r.Header.Get("X-Token") == token // want "compare secrets in constant time"
}
