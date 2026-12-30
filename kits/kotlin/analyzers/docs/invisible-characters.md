# invisible-characters

**Profiles:** `service`, `mobile`, `native-module`, `library`, `cli`

Zero-width spaces, BiDi overrides, tag code points, and stacked variation selectors hide logic or data from human reviewers while altering program behavior. Write needed code points as `\uXXXX` escapes.

❌ Zero-width space embedded in a string literal:

```kotlin
package demo
val role = "adm<U+200B>in"
```

✅ Explicit Unicode escape instead of raw invisible code point:

```kotlin
package demo
val role = "adm\u200Bin"
```
