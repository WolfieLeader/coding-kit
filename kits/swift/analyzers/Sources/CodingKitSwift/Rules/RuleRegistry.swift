/// Registry of all 35 rules shipped by `coding-kit-swift`.
public enum RuleRegistry {
  public static let allProfiles: Set<Profile> = [.service, .mobile, .nativeModule, .library, .cli]
  public static let serverOnly: Set<Profile> = [.service]
  public static let sqlProfiles: Set<Profile> = [.service, .mobile]
  public static let appleMobileProfiles: Set<Profile> = [.mobile, .nativeModule]
  public static let nativeBridgeOnly: Set<Profile> = [.nativeModule]

  public static let all: [Rule] = (CoreRules.all + ServerRules.all + MobileNativeRules.all).sorted {
    $0.name < $1.name
  }

  public static let names: Set<String> = Set(all.map(\.name))
}
