# redirect-target

**Profiles:** `service`

Redirecting directly to a request parameter (or checking only `startsWith("/")`, which passes `//evil.example`, or only that and `//`, which passes `/\evil.example`, because browsers read a backslash as a slash) opens phishing redirects through your login domain. Use an allowlist or validate a single-slash relative path. A check counts only for the value it reads, and only where the redirect runs because the check passed. `require(next in ALLOWED || isAdmin())` proves nothing about `next`, and assigning `next` again undoes its check. `if (next != null) target = next` checks nothing, but `if (next !in ALLOWED) next = "/"` does. A fixed path in front, as in `"/login?next=$next"`, keeps the redirect on this site, and so does `"/app/$next"`. `next.replace('\\', '/')` before both checks is right too.

In Spring, `"redirect:$next"`, `RedirectView(next)` and `ResponseEntity…location(URI.create(next))` redirect too. A `@PathVariable id: Long` can't name a site. Nor can a value in the path of a configured address, as in `fromUriString(images.url).buildAndExpand(id)`, but one in its host can.

❌ Unvalidated query parameter passed to `respondRedirect`:

```kotlin
package demo
suspend fun login(call: Any) {
    val next = call.request.queryParameters["next"] ?: "/"
    call.respondRedirect(next)
}
```

✅ Allowlisted redirect target:

```kotlin
package demo
val ALLOWED_REDIRECTS = mapOf("home" to "/home", "settings" to "/settings")
suspend fun login(call: Any) {
    val key = call.request.queryParameters["next"] ?: "home"
    call.respondRedirect(ALLOWED_REDIRECTS[key] ?: "/home")
}
```
