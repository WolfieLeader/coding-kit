# stop-signal

**Profiles:** `service`

Kubernetes, Docker, and systemd stop services with `SIGTERM`. Registering only `Signal("INT")` leaves graceful shutdown uncalled in production; handle `Signal("TERM")` or use `Runtime.getRuntime().addShutdownHook`.

❌ Handling `SIGINT` without `SIGTERM`:

```kotlin
package demo
import sun.misc.Signal
fun install() {
    Signal.handle(Signal("INT")) { shutdown() }
}
```

✅ Handling both `SIGINT` and `SIGTERM`:

```kotlin
package demo
import sun.misc.Signal
fun install() {
    Signal.handle(Signal("INT")) { shutdown() }
    Signal.handle(Signal("TERM")) { shutdown() }
}
```
