# native-bridge-activity-leak

**Profiles:** `native-module`

React Native / Expo / Nitro modules outlive individual Android `Activity` instances across configuration changes and restarts. Caching an `Activity` or `ReactApplicationContext` in a `companion object`, singleton `object`, or top-level field leaks the entire `Activity` hierarchy. Read `appContext.currentActivity` / `reactApplicationContext.currentActivity` on demand or wrap in `WeakReference`.

An `applicationContext` lives as long as the process. A private field passes when its first value and each assignment in the file show one.

❌ Holding `Activity` in a `companion object`:

```kotlin
package demo
class NativeCamera {
    companion object {
        var cachedActivity: Activity? = null
    }
}
```

✅ Wrapping in `WeakReference` or reading `currentActivity` on demand:

```kotlin
package demo
import java.lang.ref.WeakReference
class NativeCamera {
    companion object {
        var cachedActivity: WeakReference<Activity>? = null
    }
}
```
