# android-runblocking-on-main

**Profiles:** `mobile`, `native-module`

Calling `runBlocking` inside an `Activity`, `Fragment`, `ViewModel`, `@Composable`, or main-thread callback (`setOnClickListener { }`, `view.post { }`, `runOnUiThread { }`) blocks the Android UI thread, drops frames, causes ANRs, and risks deadlocks with `Dispatchers.Main`. Launch work on `viewModelScope`, `lifecycleScope`, or `LaunchedEffect`.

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
