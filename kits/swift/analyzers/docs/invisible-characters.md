# invisible-characters

**Severity:** 🟠 High  
**Profiles:** `all`  
**Runs:** Always

Zero-width spaces, BiDi overrides (Trojan Source), and Unicode tag characters hide code or strings from human reviewers while altering program behavior. Write needed characters as `\u{...}` escapes. Below, `<U+200B>` stands for the hidden character.

## Bad

```swift
let role = "admin<U+200B>"
```

## Good

```swift
let role = "admin\u{200B}"
```
