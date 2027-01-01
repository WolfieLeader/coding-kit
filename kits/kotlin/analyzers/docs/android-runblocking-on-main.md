# android-runblocking-on-main

**Profiles:** `mobile`, `native-module`

Calling `runBlocking` inside an `Activity`, `Fragment`, `ViewModel`, `@Composable`, or main-thread callback (`setOnClickListener { }`, `view.post { }`, `runOnUiThread { }`) blocks the Android UI thread, drops frames, causes ANRs, and risks deadlocks with `Dispatchers.Main`. Launch work on `viewModelScope`, `lifecycleScope`, or `LaunchedEffect`.

`runBlocking` may wait in a callback that Android calls on another thread: `onMessageReceived` and `onNewToken` of a `FirebaseMessagingService`, the callbacks of a `WearableListenerService`, and `onHandleIntent`. Their `onCreate` and a helper that they call are reported. A `@Preview` runs on no device.

❌ `runBlocking` inside an `AppCompatActivity`:

```kotlin
package demo
class MainActivity : AppCompatActivity() {
    fun load() {
        runBlocking { fetchProfile() }
    }
}
```

✅ Launching asynchronously on `viewModelScope`:

```kotlin
package demo
class ProfileViewModel : ViewModel() {
    fun load() {
        viewModelScope.launch { fetchProfile() }
    }
}
```
