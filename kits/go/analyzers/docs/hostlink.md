# hostlink

Take the address of your site from the config, not from the request.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Always

## Why

Whoever sends a request also writes its `Host` header. A stranger asks for a new password for someone else and sends `Host: evil.example`. The mail then links to `https://evil.example/reset?token=…`, and one click hands over the account.

## ❌ Bad

```go
import "net/http"

func forgot(r *http.Request, token string, mail func(string) error) error {
	return mail("https://" + r.Host + "/reset?token=" + token)
}
```

## ✅ Good

```go
import "net/http"

func forgot(_ *http.Request, site, token string, mail func(string) error) error {
	return mail(site + "/reset?token=" + token)
}
```

```go
import "net/http"

var hosts = map[string]bool{"example.com": true, "example.org": true}

func forgot(r *http.Request, token string, mail func(string) error) error {
	if !hosts[r.Host] {
		return nil
	}

	return mail("https://" + r.Host + "/reset?token=" + token)
}
```

## Details

A link that is built from `r.Host` or the `X-Forwarded-Host` header, when someone else than the sender gets it: it has a token in it, or it goes into a mail, a message or a template. It knows the host in `net/http`, Gin, Echo and Fiber, and follows it through variables, `fmt.Sprintf`, `fmt.Fprintf`, `url.URL{Host: r.Host}`, `u.Host = r.Host` and the data of a template.

A redirect back to the sender passes (`http.Redirect(w, r, "https://"+r.Host+r.URL.Path, …)`), and so does a host on the lines that run only after the function held it against a list, a fixed value, or the end of your own domain (`.example.com`). `if r.Host == "localhost:8080" { scheme = "http" }` changes only the scheme, so it doesn't count.
