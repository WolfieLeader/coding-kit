// swift-tools-version: 6.4
import PackageDescription

let sharedSettings: [SwiftSetting] = [
  .swiftLanguageMode(.v6),
  .enableUpcomingFeature("ExistentialAny"),
]

let package = Package(
  name: "coding-kit-swift",
  platforms: [.macOS(.v14)],
  products: [
    .executable(name: "coding-kit-swift", targets: ["CodingKitSwiftCLI"]),
    .library(name: "CodingKitSwift", targets: ["CodingKitSwift"]),
  ],
  dependencies: [
    .package(url: "https://github.com/swiftlang/swift-syntax.git", exact: "604.0.0")
  ],
  targets: [
    .target(
      name: "CodingKitSwift",
      dependencies: [
        .product(name: "SwiftSyntax", package: "swift-syntax"),
        .product(name: "SwiftParser", package: "swift-syntax"),
      ],
      swiftSettings: sharedSettings
    ),
    .executableTarget(
      name: "CodingKitSwiftCLI",
      dependencies: ["CodingKitSwift"],
      swiftSettings: sharedSettings
    ),
    .testTarget(
      name: "CodingKitSwiftTests",
      dependencies: ["CodingKitSwift"],
      swiftSettings: sharedSettings
    ),
  ]
)
