# token-check

**Profiles:** `service`, `mobile`, `native-module`, `library`, `cli`

Reading JWT claims without verifying the signature trusts attacker-forged payloads, and signing a JWT without an `exp` claim creates a credential that works forever if leaked.

A signature check of the token or of the decoded value makes the decode safe, as in `verifier.verify(token)` or `verifyJwtToken(token, jwt)`, when:

- **It surely runs.** One inside `if (strict)`, a stored lambda, or a `try` whose `catch` goes on doesn't count, and neither does one for the `catch` or `finally` of its own `try`.
- **It runs before any claim is used.** Reading the issuer or `keyId` to find the key is fine, and so is an `if` that only turns the token down: `if (jwt.issuer != ISSUER) return null`. `if (jwt.isAdmin) return adminPage()` lets a forged claim in.
- **Somebody hears a yes or no.** `jwt.verify(key)` must reach `check`, `require`, a `return`, or an `if` that leaves. `call.respond(401)` alone doesn't leave, and `assert` throws only with `-ea`. A helper in the same file counts as throwing when it declares `Unit` or another type that isn't nullable, `Boolean` or `Result`.
- **Its name is about the signature.** `verifyToken` and `verifySignature` count; `verifyAudience` and `verifyTokenExpiry` read what anyone can write, and so does `claimsVerifier.verify(jwt)`.

**Known limit:** a value computed before the check, as in `val x = grant(jwt.subject)`, passes as a lookup, because it looks the same as `val verifier = verifierFor(jwt.issuer)`. Do nothing with side effects between the decode and the check.

❌ Decoding JWT claims without signature verification:

```kotlin
package demo
fun userOf(token: String): String = JWT.decode(token).subject
```

✅ Verifying signature and setting expiration when signing:

```kotlin
package demo
import java.time.Instant
fun userOf(token: String, verifier: Any): String = verifier.verify(token).subject
fun issue(userId: String, alg: Any, exp: Instant): String =
    JWT.create().withSubject(userId).withExpiresAt(exp).sign(alg)
```
