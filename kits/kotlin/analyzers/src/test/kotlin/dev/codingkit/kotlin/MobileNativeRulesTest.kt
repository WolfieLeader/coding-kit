package dev.codingkit.kotlin

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class MobileNativeRulesTest {
    private fun runRule(ruleName: String, code: String): List<Finding> {
        val rule = RuleRegistry.byName.getValue(ruleName)
        val source = KotlinSource.parse("Bridge.kt", code)
        return Analyzer.analyze(source, listOf(rule))
    }

    // 31. mobile-insecure-storage
    @Test
    fun mobileInsecureStorageFlagsPlainPrefsAndDataStoreButAllowsTinkAndNonSecrets() {
        val bad = """
            package demo
            fun saveSession(prefs: Any, accessToken: String) {
                prefs.edit().putString("auth_token", accessToken).apply()
            }
            val REFRESH_TOKEN_KEY = stringPreferencesKey("refresh_token")
            suspend fun saveDataStore(dataStore: Any, apiKey: String) {
                dataStore.edit { prefs ->
                    prefs[REFRESH_TOKEN_KEY] = apiKey
                }
            }
        """.trimIndent()
        assertEquals(3, runRule("mobile-insecure-storage", bad).size)

        val good = """
            package demo
            val THEME_KEY = stringPreferencesKey("theme")
            fun saveTheme(prefs: Any, theme: String) {
                prefs.edit().putString("theme", theme).apply()
            }
            fun saveEncrypted(prefs: Any, aead: Any, accessToken: String) {
                val ciphertext = aead.encrypt(accessToken.toByteArray(), byteArrayOf())
                prefs.edit().putString("auth_token", ciphertext).apply()
            }
        """.trimIndent()
        assertTrue(runRule("mobile-insecure-storage", good).isEmpty())
    }

    // 32. android-runblocking-on-main
    @Test
    fun androidRunBlockingFlagsActivityViewModelComposableAndMainThread() {
        val bad = """
            package demo
            class MainActivity : AppCompatActivity() {
                fun load() {
                    runBlocking { fetchProfile() }
                }
            }
            class ProfileViewModel : ViewModel() {
                fun refresh() = runBlocking { fetchProfile() }
            }
            @Composable
            fun ProfileScreen() {
                val user = runBlocking { fetchProfile() }
            }
            fun uiCallback() {
                runOnUiThread {
                    runBlocking { fetchProfile() }
                }
            }
        """.trimIndent()
        assertEquals(4, runRule("android-runblocking-on-main", bad).size)

        val good = """
            package demo
            class ProfileViewModel : ViewModel() {
                fun refresh() {
                    viewModelScope.launch { fetchProfile() }
                }
            }
            fun cliMain() = runBlocking { runCli() }
        """.trimIndent()
        assertTrue(runRule("android-runblocking-on-main", good).isEmpty())
    }

    // 33. native-bridge-sync-blocking
    @Test
    fun nativeBridgeSyncBlockingFlagsSyncExpoNitroAndTurboModuleBlockingWork() {
        val bad = """
            package demo
            class MyExpoModule : Module() {
                override fun definition() = ModuleDefinition {
                    Function("readConfig") { path: String ->
                        File(path).readText()
                    }
                }
            }
            class MyNitroBridge : HybridStorageSpec() {
                override fun fetchSync(key: String): String {
                    return runBlocking { loadKey(key) }
                }
            }
            class MyTurboModule : ReactContextBaseJavaModule() {
                @ReactMethod(isBlockingSynchronousMethod = true)
                fun syncDownload(): String {
                    Thread.sleep(100)
                    return "done"
                }
            }
        """.trimIndent()
        assertEquals(3, runRule("native-bridge-sync-blocking", bad).size)

        val good = """
            package demo
            class MyExpoModule : Module() {
                override fun definition() = ModuleDefinition {
                    Function("add") { a: Int, b: Int -> a + b }
                    AsyncFunction("readConfig") { path: String ->
                        File(path).readText()
                    }
                }
            }
            class MyNitroBridge : HybridStorageSpec() {
                override fun fetchAsync(key: String): Promise<String> = Promise.async {
                    File(key).readText()
                }
            }
            class MyTurboModule : ReactContextBaseJavaModule() {
                @ReactMethod
                fun asyncDownload(promise: Any) {
                    File("/tmp/a").readText()
                }
            }
        """.trimIndent()
        assertTrue(runRule("native-bridge-sync-blocking", good).isEmpty())
    }

    // 34. native-bridge-activity-leak
    @Test
    fun nativeBridgeActivityLeakFlagsStaticActivityAndReactContextButAllowsWeakRef() {
        val bad = """
            package demo
            object BridgeHolder {
                var cachedActivity: Activity? = null
                var reactCtx: ReactApplicationContext? = null
            }
            class NativeCamera {
                companion object {
                    var lastActivity: ComponentActivity? = null
                }
                fun attach(appContext: Any) {
                    lastActivity = appContext.currentActivity
                }
            }
        """.trimIndent()
        assertEquals(4, runRule("native-bridge-activity-leak", bad).size)

        val good = """
            package demo
            import java.lang.ref.WeakReference
            object BridgeHolder {
                var activityRef: WeakReference<Activity>? = null
                var appContext: Any? = ctx.applicationContext
            }
            class NativeCamera(private val appContext: Any) {
                fun open() {
                    val activity = appContext.currentActivity ?: return
                }
            }
        """.trimIndent()
        assertTrue(runRule("native-bridge-activity-leak", good).isEmpty())
    }
}
