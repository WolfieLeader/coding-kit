# sharedcache

Don't let a shared cache keep an answer that was made for one visitor.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Always

## Why

A cache in front of your server looks at the address alone. With `Cache-Control: public` on `/me`, the first visitor's page is kept, and the next one gets it: name, mail address and all.

## ❌ Bad

```go
import "net/http"

func me(w http.ResponseWriter, r *http.Request) {
	session, err := r.Cookie("session")
	if err != nil {
		http.Error(w, "sign in", http.StatusUnauthorized)
		return
	}

	w.Header().Set("Cache-Control", "public, max-age=300")
	w.Header().Set("X-User", session.Value)
}
```

## ✅ Good

```go
import "net/http"

func me(w http.ResponseWriter, r *http.Request) {
	session, err := r.Cookie("session")
	if err != nil {
		http.Error(w, "sign in", http.StatusUnauthorized)
		return
	}

	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("X-User", session.Value)
}
```

```go
import "net/http"

func logo(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	http.ServeFile(w, r, "logo.svg")
}
```

## Details

`Cache-Control` with `public` or `s-maxage`, or the header of one cache (`CDN-Cache-Control`, `Surrogate-Control`) with one of those or `max-age`, on a way through the function that also reads who the visitor is: a cookie, the `Authorization` header, `BasicAuth`, or the `X-Forwarded-Host` header. It knows them in `net/http`, Gin, Echo and Fiber.

It passes when `Vary` names what was read (`Cookie` for a cookie; `Accept-Encoding` doesn't tell visitors apart), when the header is set only for a visitor who isn't signed in, and when a later line makes the answer `private`. `max-age` without `public` isn't reported, although some caches keep such an answer.
