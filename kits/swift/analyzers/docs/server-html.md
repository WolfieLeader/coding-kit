# server-html

**Severity:** 🟠 High  
**Profiles:** `service`  
**Runs:** Outside tests

Interpolating untrusted input directly into `text/html` responses opens reflected and stored cross-site scripting (XSS).

## Bad

```swift
return HTMLResponse("<p>\(name)</p>")
```

## Good

```swift
return HTMLResponse("<p>\(escapeHTML(name))</p>")
```

## Details

Follows a local that holds the page, also when `+=` builds it: `body += name` is reported. `body += row(item)` passes, because the function may escape its input.
