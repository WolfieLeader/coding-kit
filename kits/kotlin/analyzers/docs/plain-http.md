# plain-http

**Profiles:** `service`, `mobile`, `native-module`, `library`, `cli`

Calling external hosts over `http://` or `ws://` exposes bearer tokens, cookies, and payloads to passive interception and tampering. Use `https://` or `wss://` for non-local peers. An address in a `@Preview` is never called.

❌ External API called over `http://`:

```kotlin
package demo
suspend fun charge(httpClient: Any) {
    httpClient.post("http://payments.example.com/v1/charge")
}
```

✅ External API called over `https://` (loopback `http://127.0.0.1` remains allowed):

```kotlin
package demo
suspend fun charge(httpClient: Any) {
    httpClient.post("https://payments.example.com/v1/charge")
    httpClient.get("http://127.0.0.1:8080/health")
}
```
