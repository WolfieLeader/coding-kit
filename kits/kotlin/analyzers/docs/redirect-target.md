# redirect-target

**Profiles:** `service`

A redirect to a request parameter lets a phishing link start at your login domain. Take the target from an allowlist, or keep a fixed path in front of it: `"/app/$next"` and `"/login?next=$next"` stay on this site.

**A path that the caller chooses needs all three checks:**

1. It starts with one slash: `startsWith("/")`, and not `startsWith("//")`, because `//evil.example` is another site.
2. It has no backslash, because browsers read `/\evil.example` as `//evil.example`.
3. It has no control character, because browsers drop a tab and a line break, so `/\t/evil.example` is `//evil.example` too.

**What counts as a check:** it reads the value itself, and the redirect runs only because it passed. `require(next in ALLOWED || isAdmin())` proves nothing about `next`, and assigning `next` again undoes its check. `if (next != null) target = next` checks nothing, but `if (next !in ALLOWED) next = "/"` does. `next.replace('\\', '/')` before the checks is right too. The rule reads the body of a helper in the same file, whatever its name is. A helper `isSafeRedirect` or `safeRedirect` of another file passes for its name.

**What can't name a site:** a number, a `UUID`, and an enum that the same file declares. Another type passes only with a check.

**Addresses:** a builder passes when the code shows the scheme and the host, as in `fromUriString("https://cdn.example.com/{id}").buildAndExpand(id)`. With `fromUriString(images.url)` nobody can tell from the file, so give it a literal or an exception with a reason.

In Spring, `"redirect:$next"`, `"redirect:/$next"` (where `next` is `/evil.example`), `"redirect:https://$host/x"`, `RedirectView(next)`, `ResponseEntity…location(URI.create(next))` and `headers.location = URI.create(next)` redirect too.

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

✅ A path that the caller chooses, with all three checks:

```kotlin
package demo
fun staysHere(path: String): Boolean =
    path.startsWith("/") && !path.startsWith("//") && '\\' !in path && path.none { it.isISOControl() }

suspend fun login(call: Any) {
    val next = call.request.queryParameters["next"] ?: "/"
    call.respondRedirect(if (staysHere(next)) next else "/")
}
```
