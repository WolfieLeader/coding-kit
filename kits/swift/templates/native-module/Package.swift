// swift-tools-version: 6.4
import PackageDescription

let swiftSettings: [SwiftSetting] = [
  .swiftLanguageMode(.v6),
  .enableUpcomingFeature("ExistentialAny"),
  .enableUpcomingFeature("MemberImportVisibility"),
  .enableUpcomingFeature("InternalImportsByDefault"),
  .enableUpcomingFeature("NonisolatedNonsendingByDefault"),
  .treatAllWarnings(as: .error),
]

let package = Package(
  name: "StarterNativeModule",
  platforms: [.iOS(.v17), .macOS(.v15)],
  products: [
    .library(name: "StarterNativeModule", targets: ["StarterNativeModule"]),
  ],
  targets: [
    .target(
      name: "StarterNativeModule",
      swiftSettings: swiftSettings
    ),
    .testTarget(
      name: "StarterNativeModuleTests",
      dependencies: ["StarterNativeModule"],
      swiftSettings: swiftSettings
    ),
  ]
)
