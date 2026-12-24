package a

import (
	"net/http"
	"strings"
)

type corsOptions struct {
	AllowOriginFunc  func(r *http.Request, origin string) bool
	AllowCredentials bool
}

func moreParts(origin string) {
	_ = strings.Contains(origin, ".example.com")      // want `such as www\.example\.com\.evil\.example`
	_ = strings.HasPrefix(origin, "http://localhost") // want `such as http://localhost\.evil\.example`
	_ = strings.HasPrefix(origin, "https://10.0.0.1") // want `such as https://10\.0\.0\.1\.evil\.example`
	_ = strings.HasPrefix(origin, "chrome-extension://")
}

func everySite() []corsOptions {
	return []corsOptions{
		{
			AllowOriginFunc:  func(*http.Request, string) bool { return true }, // want `every site may read this answer with the visitor's cookie`
			AllowCredentials: true,
		},
		{AllowOriginFunc: func(*http.Request, string) bool { return true }},
		{
			AllowOriginFunc:  func(_ *http.Request, origin string) bool { return origin == "https://example.com" },
			AllowCredentials: true,
		},
	}
}

// The answer waits in a variable of its own.
func listedLater(w http.ResponseWriter, r *http.Request, sites []string) {
	origin, allowed := r.Header.Get("Origin"), ""
	for _, site := range sites {
		if site == origin {
			allowed = origin
		}
	}

	w.Header().Set("Access-Control-Allow-Origin", allowed)
	w.Header().Set("Access-Control-Allow-Credentials", "true")
}

func fromConfig(own corsOptions) []corsOptions {
	return []corsOptions{{AllowOriginFunc: own.AllowOriginFunc, AllowCredentials: true}}
}

// The fields can be set after the options are made.
func setLater(own func(*http.Request, string) bool) (*corsOptions, corsOptions) {
	open := &corsOptions{AllowCredentials: true}
	open.AllowOriginFunc = func(*http.Request, string) bool { return true } // want `every site may read this answer`

	other := corsOptions{AllowOriginFunc: own}
	other.AllowCredentials = true

	return open, other
}
