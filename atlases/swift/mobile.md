# Swift on iOS and macOS

Facts as of 2026-12-30, from Apple's documentation unless a row says "run". Snapshot basis and method: [README.md](README.md).

## Secrets on the device

| Store | What Apple says |
| --- | --- |
| [`UserDefaults`](https://developer.apple.com/documentation/foundation/userdefaults) | "Don't store personal or sensitive information as settings." It is stored on disk in an unencrypted format. |
| [Keychain](https://developer.apple.com/documentation/security/secitemadd%28_:_:%29) | `SecItemAdd` stores an item. `kSecAttrAccessible` says when it can be read. |

| `kSecAttrAccessible` value | Readable | Moves to a new device |
| --- | --- | --- |
| [`WhenUnlocked`](https://developer.apple.com/documentation/security/ksecattraccessiblewhenunlocked) (the default) | While the device is unlocked | Yes, in encrypted backups |
| [`AfterFirstUnlock`](https://developer.apple.com/documentation/security/ksecattraccessibleafterfirstunlock) | From the first unlock until the next restart | Yes, in encrypted backups |
| [`WhenUnlockedThisDeviceOnly`](https://developer.apple.com/documentation/security/ksecattraccessiblewhenunlockedthisdeviceonly) | While the device is unlocked | No |
| [`WhenPasscodeSetThisDeviceOnly`](https://developer.apple.com/documentation/security/restricting-keychain-item-accessibility) | While the device is unlocked. Without a passcode the item can't be stored, and it is deleted when the passcode is removed | No |
| [`Always`](https://developer.apple.com/documentation/security/ksecattraccessiblealways) | Always. Deprecated in iOS 12 and macOS 10.14 | Yes, in encrypted backups |

- An item with [`kSecAttrSynchronizable`](https://developer.apple.com/documentation/security/ksecattrsynchronizable) can't use a `ThisDeviceOnly` value.
- On macOS, `kSecAttrAccessible` applies to an item only with `kSecUseDataProtectionKeychain` or `kSecAttrSynchronizable` ([`kSecAttrAccessible`](https://developer.apple.com/documentation/security/ksecattraccessible)).
- Run: an Opengrep 2.2.0 rule with the pattern `UserDefaults.standard.set($X, forKey: "token")` reported that call.

## App Transport Security

- [`NSAllowsArbitraryLoads`](https://developer.apple.com/documentation/bundleresources/information-property-list/nsapptransportsecurity/nsallowsarbitraryloads) `= YES` turns ATS off for every domain that [`NSExceptionDomains`](https://developer.apple.com/documentation/bundleresources/information-property-list/nsapptransportsecurity/nsexceptiondomains) doesn't name. It needs a justification in App Store review.
- With ATS off, plain HTTP is allowed. HTTPS connections still get the default server trust evaluation (same page).
- ATS is on by default for apps linked against the iOS 9 or macOS 10.11 SDK and later ([NSAppTransportSecurity](https://developer.apple.com/documentation/bundleresources/information-property-list/nsapptransportsecurity)).

## `URLSession`

| Setting | Default |
| --- | --- |
| [`timeoutIntervalForRequest`](https://developer.apple.com/documentation/foundation/urlsessionconfiguration/timeoutintervalforrequest) | 60 s. The timer restarts whenever data arrives. |
| [`timeoutIntervalForResource`](https://developer.apple.com/documentation/foundation/urlsessionconfiguration/timeoutintervalforresource) | 7 days, for the whole transfer |
| [`URLRequest.timeoutInterval`](https://developer.apple.com/documentation/foundation/urlrequest/timeoutinterval) | 60 s |

- [`URLCredential(trust:)`](https://developer.apple.com/documentation/foundation/urlcredential/init%28trust:%29) checks nothing: "you are responsible for evaluating" the `SecTrust` first. A delegate that answers `.useCredential` with it, and with no evaluation, accepts any certificate.
- With ATS on for a domain, a delegate can tighten server trust and can't loosen it ([manual server trust](https://developer.apple.com/documentation/foundation/performing-manual-server-trust-authentication)).
- A session "keeps a strong reference to the delegate until your app exits or explicitly invalidates the session" ([`init(configuration:delegate:delegateQueue:)`](https://developer.apple.com/documentation/foundation/urlsession/init%28configuration:delegate:delegatequeue:%29)).
- [`URLSession.shared`](https://developer.apple.com/documentation/foundation/urlsession/shared) takes no delegate and no configuration.

## Web views and sign-in

- Page JavaScript calls a [`WKScriptMessageHandler`](https://developer.apple.com/documentation/webkit/wkscriptmessagehandler) through `window.webkit.messageHandlers.<name>.postMessage(<body>)`. The body arrives as `Any`, and [`WKScriptMessage.frameInfo`](https://developer.apple.com/documentation/webkit/wkscriptmessage/frameinfo) says which frame sent it.
- [`WKContentWorld`](https://developer.apple.com/documentation/webkit/wkcontentworld) (iOS 14) keeps an app's scripts and their variables apart from the page's.
- [`isInspectable`](https://developer.apple.com/documentation/webkit/wkwebview/isinspectable) (iOS 16.4) is `false` by default. `true` opens the content to Safari's Web Inspector.
- [`ASWebAuthenticationSession`](https://developer.apple.com/documentation/authenticationservices/aswebauthenticationsession) delivers the callback only to the session of the calling app, even when several apps register the same scheme.
- [`prefersEphemeralWebBrowserSession`](https://developer.apple.com/documentation/authenticationservices/aswebauthenticationsession/prefersephemeralwebbrowsersession) is `false` by default, so the session shares cookies with the browser.
- [`Callback.https(host:path:)`](https://developer.apple.com/documentation/authenticationservices/aswebauthenticationsession/callback/https%28host:path:%29) (iOS 17.4, macOS 14.4) takes an `https` URL in place of a custom scheme.

## Deep links

- [`onOpenURL`](https://developer.apple.com/documentation/swiftui/view/onopenurl%28perform:%29) (iOS 14) receives custom-scheme URLs and universal links alike.
- "URL schemes offer a potential attack vector into your app, so make sure to validate all URL parameters and discard any malformed URLs" ([custom URL schemes](https://developer.apple.com/documentation/xcode/defining-a-custom-url-scheme-for-your-app)).
- Universal links tie an `https` domain to an app through an association file on that domain ([universal links](https://developer.apple.com/documentation/xcode/supporting-universal-links-in-your-app)).

## Logs

- `Logger` shows integers, floating-point numbers and Booleans. It redacts dynamic strings and complex objects by default ([generating log messages](https://developer.apple.com/documentation/os/generating-log-messages-from-your-code)).
- [`OSLogPrivacy`](https://developer.apple.com/documentation/os/oslogprivacy) has `.auto`, `.public`, `.private` and `.sensitive`. `.public` shows the value. `mask: .hash` prints a hash in place of a redacted value.

## Privacy manifest

- `PrivacyInfo.xcprivacy` lists the data an app or SDK collects, and the "required reason" APIs it uses ([privacy manifest files](https://developer.apple.com/documentation/bundleresources/privacy-manifest-files)).
- Since 2024-05-01, App Store Connect doesn't accept an app that uses such an API and doesn't give the reason ([required reason API](https://developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api)).

## Isolation and memory

- [`@MainActor`](https://developer.apple.com/documentation/swift/mainactor) runs code on the main thread's executor. What the compiler reports in each language mode is in [toolchain.md](toolchain.md#language-modes-and-data-races).
- [`@unchecked Sendable`](https://developer.apple.com/documentation/swift/sendable) turns the compiler's check off for that type. Its author guarantees the safety.
- A closure stored in a property, which captures `self` strongly, makes a reference cycle ([The Swift Programming Language](https://docs.swift.org/swift-book/documentation/the-swift-programming-language/automaticreferencecounting/)).
- Run: `swiftc` 6.4.4 reports neither that cycle nor a strong `delegate` property, in Swift 5 mode or Swift 6 mode. SwiftLint has the opt-in rule `weak_delegate`.

## What Linux can check

Run: one `import` per file, in the `swift:6.4.4` Linux image.

| Module | On Linux |
| --- | --- |
| `Foundation`, `Observation` | compiles |
| `UIKit`, `SwiftUI`, `Security`, `WebKit`, `os`, `OSLog`, `AuthenticationServices`, `CryptoKit` | "no such module" |

| Check | Linux | macOS |
| --- | --- | --- |
| `swift format lint` | yes | yes |
| SwiftLint rules without SourceKit | yes | yes |
| A SwiftSyntax tool | yes | yes |
| Opengrep, OSV-Scanner | yes | yes |
| Type checking of code that imports the modules above | no | yes, with Xcode |
| `swiftlint analyze` on an iOS target | no, because it needs the log of a build | yes, with Xcode |
