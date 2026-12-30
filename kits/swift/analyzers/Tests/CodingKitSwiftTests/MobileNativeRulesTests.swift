import CodingKitSwift
import Testing

private func check(_ rule: String, _ code: String, profile: Profile = .nativeModule) -> [Report] {
  let src = SourceFile.parse(path: "Bridge.swift", text: code)
  return CLI.analyze(source: src, profile: profile, onlyRules: [rule])
}

@Suite("Mobile and Native-Module 4 Rules + Profiles")
struct MobileNativeRulesTests {
  @Test func mobileInsecureStorage() {
    let bad = """
      struct SettingsView {
        @AppStorage("accessToken") var stored: String = ""
        func save(authToken: String) {
          UserDefaults.standard.set(authToken, forKey: "session")
          UserDefaults.standard.set("raw", forKey: "apiKey")
        }
      }
      """
    #expect(check("mobile-insecure-storage", bad, profile: .mobile).count == 3)

    let good = """
      struct SettingsView {
        @AppStorage("themeMode") var theme: String = "system"
        func save() {
          UserDefaults.standard.set(true, forKey: "onboardingCompleted")
        }
      }
      """
    #expect(check("mobile-insecure-storage", good, profile: .mobile).isEmpty)
  }

  @Test func mobileKeychainAccessibility() {
    let bad = """
      func store() {
        let a: [String: Any] = [kSecAttrAccessible as String: kSecAttrAccessibleAlways]
        let b: [String: Any] = [kSecAttrAccessible as String: kSecAttrAccessibleAlwaysThisDeviceOnly]
        keychain.set(accessible: .always)
        _ = (a, b)
      }
      """
    #expect(check("mobile-keychain-accessibility", bad, profile: .mobile).count == 3)

    let good = """
      func store() {
        let a: [String: Any] = [
          kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly,
          kSecUseDataProtectionKeychain as String: true,
        ]
        _ = a
      }
      """
    #expect(check("mobile-keychain-accessibility", good, profile: .mobile).isEmpty)
  }

  @Test func nativeBridgeSyncBlocking() {
    let bad = """
      final class MyExpoModule: Module {
        func definition() -> ModuleDefinition {
          Function("readSync") { (url: URL) in
            return try Data(contentsOf: url)
          }
          Function("deadlock") {
            DispatchQueue.main.sync { }
          }
        }
      }

      final class MyNitroBridge: HybridStorageSpec {
        func readBlob(url: URL) throws -> Data {
          return try Data(contentsOf: url)
        }
        func waitOnSem(_ sem: DispatchSemaphore) {
          sem.wait()
        }
      }

      final class MyTurboModule: NSObject, RCTBridgeModule {
        @objc func blockingSleep() {
          Thread.sleep(forTimeInterval: 0.2)
        }
      }
      """
    #expect(check("native-bridge-sync-blocking", bad).count == 5)

    let good = """
      final class GoodExpoModule: Module {
        func definition() -> ModuleDefinition {
          Function("add") { (a: Int, b: Int) in a + b }
          AsyncFunction("readAsync") { (url: URL) in
            return try Data(contentsOf: url)
          }
        }
      }

      final class GoodNitroBridge: HybridStorageSpec {
        func readBlob(url: URL) -> Promise<Data> {
          return Promise.async { try Data(contentsOf: url) }
        }
        @JS(.concurrent)
        func backgroundRead(url: URL) throws -> Data {
          return try Data(contentsOf: url)
        }
      }

      final class GoodTurboModule: NSObject, RCTBridgeModule {
        @objc func load(_ url: URL, resolve: RCTPromiseResolveBlock, reject: RCTPromiseRejectBlock) {
          let _ = try? Data(contentsOf: url)
          resolve(true)
        }
      }
      """
    #expect(check("native-bridge-sync-blocking", good).isEmpty)
  }

  @Test func nativeBridgeUIThread() {
    let bad = """
      final class BadExpoModule: Module {
        func definition() -> ModuleDefinition {
          AsyncFunction("showAlert") {
            _ = UIApplication.shared.keyWindow?.rootViewController
          }
        }
      }

      final class BadNitroBridge: HybridModalSpec {
        func openSheet() {
          let vc = UIViewController()
          present(vc, animated: true)
        }
      }
      """
    #expect(check("native-bridge-ui-thread", bad).count == 2)

    let good = """
      final class GoodExpoModule: Module {
        func definition() -> ModuleDefinition {
          AsyncFunction("showAlert") {
            _ = UIApplication.shared.keyWindow?.rootViewController
          }.runOnQueue(.main)
        }
      }

      final class GoodNitroBridge: HybridModalSpec {
        @MainActor
        func openSheet() {
          let vc = UIViewController()
          present(vc, animated: true)
        }
        func openSheetAsync() {
          DispatchQueue.main.async {
            let vc = UIViewController()
            present(vc, animated: true)
          }
        }
        func openWithMainActorRun() async {
          await MainActor.run {
            _ = UIApplication.shared.keyWindow
          }
        }
      }

      @MainActor
      final class MainActorModule: HybridModalSpec {
        func show() {
          _ = UIApplication.shared.keyWindow
        }
      }
      """
    #expect(check("native-bridge-ui-thread", good).isEmpty)
  }

  @Test func profileRuleCountsMatchKitMatrix() {
    let countFor: (Profile) -> Int = { p in
      RuleRegistry.all.filter { $0.applies(to: p) }.count
    }
    #expect(countFor(.service) == 31)
    #expect(countFor(.mobile) == 21)
    #expect(countFor(.nativeModule) == 19)
    #expect(countFor(.library) == 15)
    #expect(countFor(.cli) == 15)
    #expect(countFor(.all) == 35)
  }
}
