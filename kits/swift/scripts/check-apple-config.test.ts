import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { checkInfoPlist, checkPrivacyManifest, parsePlistXml, scanAppleConfig } from "./check-apple-config.ts";

const VALID_INFO_PLIST = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleIdentifier</key>
  <string>com.example.app</string>
  <key>NSAppTransportSecurity</key>
  <dict>
    <key>NSAllowsArbitraryLoads</key>
    <false/>
    <key>NSExceptionDomains</key>
    <dict>
      <key>localhost</key>
      <dict>
        <key>NSExceptionAllowsInsecureHTTPLoads</key>
        <true/>
      </dict>
    </dict>
  </dict>
</dict>
</plist>
`;

const VALID_PRIVACY_MANIFEST = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>NSPrivacyTracking</key>
  <false/>
  <key>NSPrivacyTrackingDomains</key>
  <array/>
  <key>NSPrivacyCollectedDataTypes</key>
  <array/>
  <key>NSPrivacyAccessedAPITypes</key>
  <array>
    <dict>
      <key>NSPrivacyAccessedAPIType</key>
      <string>NSPrivacyAccessedAPICategoryUserDefaults</string>
      <key>NSPrivacyAccessedAPITypeReasons</key>
      <array>
        <string>CA92.1</string>
      </array>
    </dict>
  </array>
</dict>
</plist>
`;

describe("parsePlistXml", () => {
  it("parses nested dicts, arrays, booleans, numbers, and entities", () => {
    const parsed = parsePlistXml(`<?xml version="1.0" encoding="UTF-8"?>
      <!-- sample comment -->
      <plist version="1.0">
      <dict>
        <key>title</key><string>A &amp; B</string>
        <key>count</key><integer>42</integer>
        <key>ratio</key><real>0.5</real>
        <key>flag</key><true/>
        <key>empty</key><dict/>
        <key>items</key><array><string>one</string></array>
      </dict>
      </plist>`);
    expect(parsed).toStrictEqual({
      title: "A & B",
      count: 42,
      ratio: 0.5,
      flag: true,
      empty: {},
      items: ["one"],
    });
  });

  it("decodes CDATA sections and numeric/hex XML entities like plutil", () => {
    const parsed = parsePlistXml(`<?xml version="1.0" encoding="UTF-8"?>
      <plist version="1.0">
      <dict>
        <key>NSAllowsArbitrary&#76;oads</key><true/>
        <key><![CDATA[NSAllowsArbitraryLoadsInWebContent]]></key><true/>
        <key>hex</key><string>&#x4c;&#x6f;ad &amp; <![CDATA[<raw>&amp;]]></string>
      </dict>
      </plist>`);
    expect(parsed).toStrictEqual({
      NSAllowsArbitraryLoads: true,
      NSAllowsArbitraryLoadsInWebContent: true,
      hex: "Load & <raw>&amp;",
    });
  });

  it("rejects malformed or unbalanced plists", () => {
    expect(() => parsePlistXml("<notaplist/>")).toThrow(/unsupported plist tag/);
    expect(() => parsePlistXml("<plist><dict><key>orphan</key></dict></plist>")).toThrow(/dangling/);
    expect(() => parsePlistXml("<plist><dict><key>a</key><true/></dict>")).toThrow(/unclosed <plist>/);
    expect(() => parsePlistXml("<plist><dict><key>a</key></true></dict></plist>")).toThrow(/unexpected closing/);
  });

  // `plutil -lint` and `plutil -extract` give the same answer for each of these.
  it("reads the lenient forms that Apple reads", () => {
    const wrap = (body: string): string => `<plist version="1.0"><dict>${body}</dict></plist>`;
    const key = "<key>NSAllowsArbitraryLoads</key>";
    expect(parsePlistXml(wrap(`${key}<true></true>`))).toStrictEqual({ NSAllowsArbitraryLoads: true });
    expect(parsePlistXml(wrap(`<!-- <? -->${key}<true/><!-- ?> -->`))).toStrictEqual({ NSAllowsArbitraryLoads: true });
    expect(parsePlistXml(wrap(`<!-- <!DOCTYPE -->${key}<true/>`))).toStrictEqual({ NSAllowsArbitraryLoads: true });
    expect(parsePlistXml(wrap("<key> NSAllowsArbitraryLoads </key><true/>"))).toStrictEqual({
      " NSAllowsArbitraryLoads ": true,
    });
  });

  it("refuses what Apple refuses", () => {
    const wrap = (body: string): string => `<plist version="1.0"><dict>${body}</dict></plist>`;
    expect(() => parsePlistXml(wrap("junk<key>a</key><true/>"))).toThrow(/unexpected text/);
    expect(() => parsePlistXml(wrap("<key>a</key><key>b</key><true/>"))).toThrow(/without value/);
    expect(() => parsePlistXml(wrap("<key>a<!-- x -->b</key><true/>"))).toThrow(/unexpected markup/);
    expect(() => parsePlistXml(wrap("<key>a</key><true>x</true>"))).toThrow(/must be empty/);
  });
});

describe("checkInfoPlist", () => {
  it("accepts secure ATS configuration and localhost exception", () => {
    expect(checkInfoPlist("Info.plist", parsePlistXml(VALID_INFO_PLIST))).toStrictEqual([]);
  });

  it("flags NSAllowsArbitraryLoads, CDATA/entity-obfuscated keys, and NSThirdPartyException* keys", () => {
    const bad = parsePlistXml(`<?xml version="1.0" encoding="UTF-8"?>
      <plist version="1.0">
      <dict>
        <key>NSAppTransportSecurity</key>
        <dict>
          <key>NSAllowsArbitrary&#76;oads</key><true/>
          <key><![CDATA[NSAllowsArbitraryLoadsInWebContent]]></key><true/>
          <key>NSAllowsArbitraryLoadsForMedia</key><true/>
          <key>NSExceptionDomains</key>
          <dict>
            <key>api.example.com</key>
            <dict>
              <key>NSExceptionAllowsInsecureHTTPLoads</key><true/>
              <key>NSExceptionMinimumTLSVersion</key><string>TLSv1.0</string>
              <key>NSExceptionRequiresForwardSecrecy</key><false/>
            </dict>
            <key>cdn.example.com</key>
            <dict>
              <key>NSThirdPartyExceptionAllowsInsecureHTTPLoads</key><true/>
              <key>NSThirdPartyExceptionMinimumTLSVersion</key><string>TLSv1.1</string>
              <key>NSThirdPartyExceptionRequiresForwardSecrecy</key><false/>
            </dict>
          </dict>
        </dict>
      </dict>
      </plist>`);
    const rules = checkInfoPlist("Info.plist", bad).map((f) => f.rule);
    expect(rules).toStrictEqual([
      "ats-arbitrary-loads",
      "ats-arbitrary-loads-web-content",
      "ats-arbitrary-loads-media",
      "ats-insecure-exception-domain",
      "ats-weak-tls-version",
      "ats-no-forward-secrecy",
      "ats-insecure-exception-domain",
      "ats-weak-tls-version",
      "ats-no-forward-secrecy",
    ]);
  });
});

describe("checkInfoPlist with several TLS keys", () => {
  it("finds a weak version beside a strong one", () => {
    const findings = checkInfoPlist("Info.plist", {
      NSAppTransportSecurity: {
        NSExceptionDomains: {
          "api.example.com": {
            NSExceptionMinimumTLSVersion: "TLSv1.2",
            NSThirdPartyExceptionMinimumTLSVersion: "TLSv1.0",
          },
        },
      },
    });
    expect(findings.map((f) => f.rule)).toStrictEqual(["ats-weak-tls-version"]);
  });
});

describe("checkPrivacyManifest", () => {
  it("accepts complete PrivacyInfo.xcprivacy", () => {
    expect(checkPrivacyManifest("PrivacyInfo.xcprivacy", parsePlistXml(VALID_PRIVACY_MANIFEST))).toStrictEqual([]);
  });

  it("flags unknown API categories, bogus reason codes, and invalid entries", () => {
    const bad = parsePlistXml(`<?xml version="1.0" encoding="UTF-8"?>
      <plist version="1.0">
      <dict>
        <key>NSPrivacyTracking</key><true/>
        <key>NSPrivacyTrackingDomains</key><array/>
        <key>NSPrivacyCollectedDataTypes</key>
        <array>
          <dict>
            <key>NSPrivacyCollectedDataType</key><string></string>
          </dict>
        </array>
        <key>NSPrivacyAccessedAPITypes</key>
        <array>
          <dict>
            <key>NSPrivacyAccessedAPIType</key><string>NSPrivacyAccessedAPICategoryFileTimestamp</string>
            <key>NSPrivacyAccessedAPITypeReasons</key><array/>
          </dict>
          <dict>
            <key>NSPrivacyAccessedAPIType</key><string>banana</string>
            <key>NSPrivacyAccessedAPITypeReasons</key><array><string>CA92.1</string></array>
          </dict>
          <dict>
            <key>NSPrivacyAccessedAPIType</key><string>NSPrivacyAccessedAPICategoryUserDefaults</string>
            <key>NSPrivacyAccessedAPITypeReasons</key><array><string>banana</string></array>
          </dict>
        </array>
      </dict>
      </plist>`);
    const rules = checkPrivacyManifest("PrivacyInfo.xcprivacy", bad).map((f) => f.rule);
    expect(rules).toStrictEqual([
      "privacy-tracking-domains-empty",
      "privacy-collected-data-invalid",
      "privacy-accessed-api-invalid",
      "privacy-accessed-api-unknown-type",
      "privacy-accessed-api-unknown-reason",
    ]);
  });
});

describe("scanAppleConfig", () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("reports missing PrivacyInfo.xcprivacy when Info.plist is present", () => {
    const dir = mkdtempSync(join(tmpdir(), "apple-cfg-"));
    dirs.push(dir);
    writeFileSync(join(dir, "Info.plist"), VALID_INFO_PLIST);
    const findings = scanAppleConfig([dir], { cwd: dir });
    expect(findings.map((f) => f.rule)).toStrictEqual(["privacy-manifest-missing"]);
  });

  it("checks explicitly named plist files and Info-*.plist files in directories", () => {
    const dir = mkdtempSync(join(tmpdir(), "apple-cfg-"));
    dirs.push(dir);
    const badPlist = `<?xml version="1.0" encoding="UTF-8"?>
      <plist version="1.0"><dict><key>NSAppTransportSecurity</key><dict>
      <key>NSAllowsArbitraryLoads</key><true/></dict></dict></plist>`;
    const releasePlist = join(dir, "Release.plist");
    writeFileSync(releasePlist, badPlist);
    writeFileSync(join(dir, "Info-Debug.plist"), badPlist);
    writeFileSync(join(dir, "PrivacyInfo.xcprivacy"), VALID_PRIVACY_MANIFEST);

    expect(scanAppleConfig([releasePlist], { cwd: dir }).map((f) => f.rule)).toStrictEqual([
      "ats-arbitrary-loads",
      "privacy-manifest-missing",
    ]);
    expect(scanAppleConfig([dir], { cwd: dir }).map((f) => f.rule)).toStrictEqual(["ats-arbitrary-loads"]);
  });

  it("walks past dead links and link loops, and says so", () => {
    const dir = mkdtempSync(join(tmpdir(), "apple-cfg-"));
    dirs.push(dir);
    mkdirSync(join(dir, "App"));
    writeFileSync(join(dir, "App", "Info.plist"), VALID_INFO_PLIST);
    writeFileSync(join(dir, "App", "PrivacyInfo.xcprivacy"), VALID_PRIVACY_MANIFEST);
    symlinkSync(join(dir, "gone"), join(dir, "dead"));
    symlinkSync("self", join(dir, "self"));
    symlinkSync("..", join(dir, "App", "up"));

    const skipped: string[] = [];
    const options = { cwd: dir, onSkip: (path: string, reason: string) => skipped.push(`${path}: ${reason}`) };
    expect(scanAppleConfig([dir], options)).toStrictEqual([]);
    expect(skipped).toStrictEqual(["dead: the link leads nowhere", "self: the link leads back to itself"]);
  });

  it("reads a manifest in a linked folder once", () => {
    const dir = mkdtempSync(join(tmpdir(), "apple-cfg-"));
    const shared = mkdtempSync(join(tmpdir(), "apple-cfg-"));
    dirs.push(dir, shared);
    writeFileSync(join(shared, "Info.plist"), VALID_INFO_PLIST);
    symlinkSync(shared, join(dir, "a"));
    symlinkSync(shared, join(dir, "b"));
    expect(scanAppleConfig([dir], { cwd: dir }).map((f) => f.rule)).toStrictEqual(["privacy-manifest-missing"]);
  });

  it("reports a manifest whose link is dead", () => {
    const dir = mkdtempSync(join(tmpdir(), "apple-cfg-"));
    dirs.push(dir);
    symlinkSync(join(dir, "gone"), join(dir, "Info.plist"));
    symlinkSync(join(dir, "gone"), join(dir, "PrivacyInfo.xcprivacy"));
    expect(scanAppleConfig([dir], { cwd: dir }).map((f) => `${f.file}: ${f.rule}`)).toStrictEqual([
      "Info.plist: manifest-link-broken",
      "PrivacyInfo.xcprivacy: manifest-link-broken",
    ]);
  });

  it("passes when both Info.plist and PrivacyInfo.xcprivacy are valid", () => {
    const dir = mkdtempSync(join(tmpdir(), "apple-cfg-"));
    dirs.push(dir);
    writeFileSync(join(dir, "Info.plist"), VALID_INFO_PLIST);
    writeFileSync(join(dir, "PrivacyInfo.xcprivacy"), VALID_PRIVACY_MANIFEST);
    expect(scanAppleConfig([dir], { cwd: dir })).toStrictEqual([]);
  });
});
