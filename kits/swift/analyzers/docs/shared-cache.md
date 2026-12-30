# shared-cache

**Severity:** 🟠 High  
**Profiles:** `service`  
**Runs:** Outside tests

Setting `Cache-Control: public` or `s-maxage` on a response built from `Authorization` or `Cookie` serves one user's data to another.

## Bad

```swift
func profile(request: Request) -> Response {
  let _ = request.headers[.authorization]
  return Response(headers: [.cacheControl: "public, max-age=60"])
}
```

## Good

```swift
func profile(request: Request) -> Response {
  let _ = request.headers[.authorization]
  return Response(headers: [.cacheControl: "private, no-store"])
}
```
