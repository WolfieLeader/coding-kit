import CodingKitSwift
import Testing

@Test func registryHasAll35Rules() {
  #expect(RuleRegistry.all.count == 35)
}
