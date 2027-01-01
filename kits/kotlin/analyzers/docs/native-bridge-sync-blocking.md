# native-bridge-sync-blocking

**Profiles:** `native-module`

Synchronous native bridge entrypoints — Expo Modules `Function(...)`, Nitro Modules `Hybrid*Spec` overrides returning a non-`Promise` type, and React Native `@ReactMethod(isBlockingSynchronousMethod = true)` — execute directly on the JavaScript thread. Blocking I/O or `runBlocking` there freezes rendering and gestures across the entire app.

An Expo `Function("copySync")` passes beside an `AsyncFunction("copy")` of the same module: the caller has the choice.

❌ Blocking file read inside a synchronous Expo `Function`:

```kotlin
package demo
class ConfigModule : Module() {
    override fun definition() = ModuleDefinition {
        Function("readConfig") { path: String ->
            File(path).readText()
        }
    }
}
```

✅ Moving I/O off the JS thread with `AsyncFunction`:

```kotlin
package demo
class ConfigModule : Module() {
    override fun definition() = ModuleDefinition {
        AsyncFunction("readConfig") { path: String ->
            File(path).readText()
        }
    }
}
```
