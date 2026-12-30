# code-from-input

**Severity:** 🔴 Critical  
**Profiles:** `service`  
**Runs:** Outside tests

Passing request-controlled names to `dlopen`, `Bundle(path:)`, `NSClassFromString`, or `evaluateScript` executes arbitrary code.

## Bad

```swift
func load(name: String) { _ = dlopen("/srv/plugins/\(name).so", RTLD_NOW) }
```

## Good

```swift
func load(name: String) {
  guard allowedPlugins.contains(name) else { return }
  _ = dlopen("/srv/plugins/\(name).so", RTLD_NOW)
}
```

## Details

These pass: a name that an allowlist checked, a loop over a list of your own, and a resource of a bundle. A new value needs a new check, as in [`redirect-target`](redirect-target.md).
