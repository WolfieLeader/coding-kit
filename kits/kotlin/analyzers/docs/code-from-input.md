# code-from-input

**Profiles:** `service`

Passing request input into `Class.forName`, `ScriptEngine.eval`, SpEL expression parsers, or dynamic template compilers lets callers execute arbitrary server-side code. Map input through an explicit allowlist.

❌ Request parameter passed to `Class.forName`:

```kotlin
package demo
suspend fun loadPlugin(call: Any) {
    val name = call.parameters["plugin"] ?: return
    Class.forName(name)
}
```

✅ Request key mapped through a fixed allowlist:

```kotlin
package demo
val ALLOWED_PLUGINS = mapOf("csv" to "demo.CsvPlugin")
suspend fun loadPlugin(call: Any) {
    val key = call.parameters["plugin"] ?: return
    val cls = ALLOWED_PLUGINS[key] ?: return
    Class.forName(cls)
}
```
