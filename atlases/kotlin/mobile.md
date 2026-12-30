# Kotlin on Android

Facts as of 2026-12-30, from Google's documentation unless a row says otherwise. "Lint" names the issue of Android Lint 9.5.3, with its default severity. Snapshot basis and method: [README.md](README.md).

## Libraries

| Library | Version |
| --- | --- |
| `androidx.security:security-crypto` | 1.1.0, deprecated |
| `androidx.datastore` | 1.3.0 |
| `com.google.crypto.tink:tink-android` | 1.24.0 |
| `androidx.room` (Room 2) | 2.8.5 |
| `androidx.room3` (Room 3) | 3.0.3 |
| `androidx.compose:compose-bom` | 2026.12.00 |
| `androidx.lifecycle:lifecycle-viewmodel` | 2.11.1 |
| `androidx.webkit` | 1.18.0 |
| `androidx.credentials` | 1.6.0 |

## Secrets on the device

- Every API of `security-crypto` is deprecated since 1.1.0 (2025-07-30), `EncryptedSharedPreferences` included, "in favour of existing platform APIs and direct use of Android Keystore". No later version is planned ([release notes](https://developer.android.com/jetpack/androidx/releases/security)).
- Keys in the [Android Keystore](https://developer.android.com/privacy-and-security/keystore) never enter the app's process. They can be bound to the secure hardware of the device.
- [DataStore](https://developer.android.com/topic/libraries/architecture/datastore) and `SharedPreferences` store plain files in the app's private folder. DataStore's files are part of backups by default. A process holds one DataStore instance per file.
- [Tink](https://github.com/tink-crypto/tink-java) is Google's encryption library.

## Backup

- [`android:allowBackup`](https://developer.android.com/identity/data/autobackup) is `true` by default.
- For apps that target Android 12 or later, `false` turns off cloud backup. On devices of some manufacturers it doesn't turn off the transfer from device to device (same page).
- `android:dataExtractionRules` sets separate rules for both. Lint: `DataExtractionRules`, Warning.

## Network

| Default | Applies to |
| --- | --- |
| No plain HTTP | Apps that target API 28 or later |
| Certificates that the user installs aren't trusted | Apps that target API 24 or later |
| Certificate transparency is checked | Android 17 (API 37). On Android 16, an app opts in |

- All three come from the [network security configuration](https://developer.android.com/privacy-and-security/security-config), which `network_security_config.xml` changes.
- A custom [`X509TrustManager`](https://developer.android.com/privacy-and-security/risks/unsafe-trustmanager) that does nothing in `checkServerTrusted` accepts any certificate. A [`HostnameVerifier`](https://developer.android.com/privacy-and-security/risks/unsafe-hostname) that returns `true` accepts a valid certificate of any host.

| Lint | Severity |
| --- | --- |
| `TrustAllX509TrustManager`, `CustomX509TrustManager` | Warning |
| `BadHostnameVerifier`, `AllowAllHostnameVerifier` | Warning |
| `InsecureBaseConfiguration`, `AcceptsUserCertificates` | Warning |

## Components and intents

| Topic | Fact | Lint |
| --- | --- | --- |
| [`android:exported`](https://developer.android.com/privacy-and-security/risks/android-exported) | An app that targets API 31 or later doesn't install when a component with an intent filter leaves it out ([Android 12](https://developer.android.com/about/versions/12/behavior-changes-12)) | `IntentFilterExportedReceiver`, `ExportedReceiver`, `ExportedService`, `ExportedContentProvider`: Warning |
| [`PendingIntent`](https://developer.android.com/privacy-and-security/risks/pending-intent) | Apps that target API 31 or later must say `FLAG_IMMUTABLE` or `FLAG_MUTABLE`. Another app can fill the empty fields of a mutable one | `UnspecifiedImmutableFlag`: Fatal. `MutableImplicitPendingIntent`: Error |
| [Intent redirection](https://developer.android.com/privacy-and-security/risks/intent-redirection) | An app that starts an `Intent` from its own extras lets the sender reach components that aren't exported. `IntentSanitizer` in AndroidX filters one | `UnsafeIntentLaunch`: Warning |
| [Implicit intent](https://developer.android.com/about/versions/14/behavior-changes-14) to the app's own component | It doesn't reach a component that isn't exported, for apps that target API 34 or later | `UnsafeImplicitIntentLaunch`: Error |
| `android:debuggable` in the manifest | A value there overrides the one that the build tools set for each build type (lint's description) | `HardcodedDebugMode`: Fatal |

## `WebView`

| Setting ([reference](https://developer.android.com/reference/android/webkit/WebSettings)) | Default |
| --- | --- |
| `setJavaScriptEnabled` | `false`. Lint: `SetJavaScriptEnabled`, Warning |
| `setAllowFileAccess` | `false` for apps that target API 30 or later, `true` below |
| `setAllowFileAccessFromFileURLs`, `setAllowUniversalAccessFromFileURLs` | `false` for apps that target API 16 or later. Deprecated in API 30 |
| `setAllowContentAccess` | `true` for apps that target up to Android 17, `false` above |

- [`addJavascriptInterface`](https://developer.android.com/privacy-and-security/risks/insecure-webview-native-bridges) puts the object into every frame of the page, and the app can't check which origin calls it.
- A `WebViewClient` that calls `proceed()` in `onReceivedSslError` accepts the bad certificate. Lint: `WebViewClientOnReceivedSslError`, Warning.

## Room and SQLite

- Room checks an `@Query` at compile time, and binds its parameters.
- [`@RawQuery`](https://developer.android.com/reference/androidx/room/RawQuery) runs a query built at run time, with no compile-time check. `RoomRawQuery` takes the SQL and a function that binds the values.
- `rawQuery` and `execSQL` with a concatenated string are open to [SQL injection](https://developer.android.com/privacy-and-security/risks/sql-injection).

## Compose and coroutine scopes

From [side effects](https://developer.android.com/develop/ui/compose/side-effects) and [coroutines](https://developer.android.com/topic/libraries/architecture/coroutines):

- `LaunchedEffect` restarts when one of its keys changes, and is cancelled when it leaves the composition. The page calls `LaunchedEffect(true)` "as suspicious as a `while(true)`".
- `rememberUpdatedState` gives a running effect the newest value of a parameter without a restart.
- `DisposableEffect` ends with an `onDispose` block.
- `viewModelScope` is cancelled when its `ViewModel` is cleared.
- Lint: `StaticFieldLeak`, Warning, reports a `Context` kept in a static field.

## Logs

- `Log.*` writes to `logcat`. Since API 16, only privileged system apps get `READ_LOGS`, and some apps that manufacturers install have it ([log disclosure](https://developer.android.com/privacy-and-security/risks/log-info-disclosure)).
- The R8 rule `-assumenosideeffects class android.util.Log { … }` removes the listed calls from a release build (same page).
- Lint: `LogConditional` reports a log call with no check for a debug build around it. It is off by default.
