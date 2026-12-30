# server-html

**Profiles:** `service`

Interpolating raw strings into HTML responses or `kotlinx.html` `unsafe { ... }` blocks lets user-supplied `<script>` markup execute in visitors' browsers (XSS). Escape values or use typed `kotlinx.html` text nodes.

❌ Unescaped variable interpolated into an HTML response:

```kotlin
package demo
suspend fun greet(call: Any, name: String) {
    call.respondText("<p>Hello $name</p>", ContentType.Text.Html)
}
```

✅ Escaping the value before writing HTML:

```kotlin
package demo
suspend fun greet(call: Any, name: String) {
    call.respondText("<p>Hello ${escapeHTML(name)}</p>", ContentType.Text.Html)
}
```
