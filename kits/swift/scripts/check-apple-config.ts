#!/usr/bin/env node
// Apple manifest checker for Swift mobile and native-module profiles.
//
// Copy into your repository (for example scripts/check-apple-config.ts) and run
// with Node 26+ (zero dependencies):
//   node scripts/check-apple-config.ts [PATH]... [--require-privacy-manifest] [--json]
//
// Checks Info.plist App Transport Security settings and PrivacyInfo.xcprivacy completeness.
// Exit code: 0 clean, 1 findings, 2 usage/read/parse error.

import { readdirSync, readFileSync, realpathSync, statSync, type Stats } from "node:fs";
import { basename, join, relative } from "node:path";
import process from "node:process";
import { parseArgs } from "node:util";

export type PlistValue = string | number | boolean | readonly PlistValue[] | { readonly [key: string]: PlistValue };

export interface AppleConfigFinding {
  readonly file: string;
  readonly rule: string;
  readonly message: string;
}

const SKIP_DIRS = new Set([".git", ".build", ".swiftpm", "DerivedData", "Pods", "Carthage", "node_modules", "build"]);
const LOCAL_DOMAINS = new Set(["localhost", "127.0.0.1", "::1", "localhost.localdomain"]);
const WEAK_TLS_VERSIONS = new Set(["TLSv1.0", "TLSv1.1"]);

// Documented Apple required-reason API categories and approved reason codes
// (developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api).
const APPROVED_PRIVACY_API_REASONS: Readonly<Record<string, ReadonlySet<string>>> = {
  NSPrivacyAccessedAPICategoryFileTimestamp: new Set(["0A2A.1", "3B52.1", "C617.1", "DDA9.1"]),
  NSPrivacyAccessedAPICategorySystemBootTime: new Set(["35F9.1", "3D61.1", "8FFB.1"]),
  NSPrivacyAccessedAPICategoryDiskSpace: new Set(["7D9E.1", "85F4.1", "B728.1", "E174.1"]),
  NSPrivacyAccessedAPICategoryActiveKeyboards: new Set(["3EC4.1", "54BD.1"]),
  NSPrivacyAccessedAPICategoryUserDefaults: new Set(["1C8F.1", "AC6B.1", "C56D.1", "CA92.1"]),
};

const XML_ENTITY_RE = /&(?:#x([0-9a-fA-F]+)|#([0-9]+)|(lt|gt|quot|apos|amp));/g;
// One pass over comments, instructions and tags, so that a `<?` inside a comment hides nothing.
const XML_TOKEN_RE =
  /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([A-Za-z][A-Za-z0-9_:-]*)(?:\s[^<>]*?)?(\/?)>/g;

function decodeXmlEntities(text: string): string {
  return text.replaceAll(XML_ENTITY_RE, (full, hex?: string, dec?: string, named?: string) => {
    if (hex !== undefined) {
      const cp = Number.parseInt(hex, 16);
      if (!Number.isInteger(cp) || cp < 0 || cp > 0x10_ff_ff) {
        throw new Error(`invalid hex character reference: ${full}`);
      }
      return String.fromCodePoint(cp);
    }
    if (dec !== undefined) {
      const cp = Number.parseInt(dec, 10);
      if (!Number.isInteger(cp) || cp < 0 || cp > 0x10_ff_ff) {
        throw new Error(`invalid decimal character reference: ${full}`);
      }
      return String.fromCodePoint(cp);
    }
    if (named === "lt") return "<";
    if (named === "gt") return ">";
    if (named === "quot") return '"';
    if (named === "apos") return "'";
    if (named === "amp") return "&";
    return full;
  });
}

function isPlistDict(value: PlistValue | undefined): value is { readonly [key: string]: PlistValue } {
  return typeof value === "object" && !Array.isArray(value);
}

function isPlistArray(value: PlistValue | undefined): value is readonly PlistValue[] {
  return Array.isArray(value);
}

type Frame =
  | { readonly kind: "dict"; readonly entries: [string, PlistValue][]; pendingKey: string | undefined }
  | { readonly kind: "array"; readonly items: PlistValue[] };

const SCALAR_TAGS = new Set(["key", "string", "integer", "real", "date", "data", "true", "false"]);

function pushPlistValue(stack: Frame[], val: PlistValue, setRoot: (v: PlistValue) => void): void {
  const top = stack.at(-1);
  if (top === undefined) {
    setRoot(val);
    return;
  }
  if (top.kind === "array") {
    top.items.push(val);
    return;
  }
  if (top.pendingKey === undefined) {
    throw new Error("plist <dict> value found without preceding <key>");
  }
  top.entries.push([top.pendingKey, val]);
  top.pendingKey = undefined;
}

function finishScalar(tag: string, raw: string, stack: Frame[], setRoot: (v: PlistValue) => void): void {
  if (tag === "key") {
    const top = stack.at(-1);
    if (top?.kind !== "dict") {
      throw new Error("<key> is only valid inside <dict>");
    }
    if (top.pendingKey !== undefined) {
      throw new Error(`<key>${top.pendingKey}</key> without value`);
    }
    top.pendingKey = raw;
    return;
  }
  if (tag === "true" || tag === "false") {
    if (raw !== "") throw new Error(`<${tag}> must be empty`);
    pushPlistValue(stack, tag === "true", setRoot);
    return;
  }
  if (tag === "integer") {
    const parsed = Number.parseInt(raw.trim(), 10);
    if (Number.isNaN(parsed)) throw new Error(`invalid <integer> value: ${raw}`);
    pushPlistValue(stack, parsed, setRoot);
    return;
  }
  if (tag === "real") {
    const parsed = Number.parseFloat(raw.trim());
    if (Number.isNaN(parsed)) throw new Error(`invalid <real> value: ${raw}`);
    pushPlistValue(stack, parsed, setRoot);
    return;
  }
  pushPlistValue(stack, raw, setRoot);
}

function handleContainerTag(
  tag: "dict" | "array",
  isClosing: boolean,
  isSelfClosing: boolean,
  stack: Frame[],
  setRoot: (v: PlistValue) => void,
): void {
  if (isSelfClosing) {
    pushPlistValue(stack, tag === "dict" ? {} : [], setRoot);
    return;
  }
  if (!isClosing) {
    stack.push(tag === "dict" ? { kind: "dict", entries: [], pendingKey: undefined } : { kind: "array", items: [] });
    return;
  }
  const popped = stack.pop();
  if (popped?.kind !== tag) {
    throw new Error(`mismatched </${tag}>`);
  }
  if (popped.kind === "dict") {
    if (popped.pendingKey !== undefined) {
      throw new Error(`dangling <key>${popped.pendingKey}</key> without value`);
    }
    pushPlistValue(stack, Object.fromEntries(popped.entries), setRoot);
  } else {
    pushPlistValue(stack, popped.items, setRoot);
  }
}

interface ParserState {
  readonly stack: Frame[];
  root: PlistValue | undefined;
  plistState: "none" | "open" | "closed";
  scalarTag: string | undefined;
  scalarChunks: string[];
  cursor: number;
}

function handlePlistWrapper(state: ParserState, isClosing: boolean, isSelfClosing: boolean): void {
  if (isSelfClosing) {
    throw new Error("empty <plist/> contains no root value");
  }
  if (!isClosing) {
    if (state.plistState !== "none") throw new Error("unexpected nested or duplicate <plist>");
    state.plistState = "open";
    return;
  }
  if (state.plistState !== "open" || state.stack.length > 0) {
    throw new Error("unexpected </plist> tag");
  }
  state.plistState = "closed";
}

function processToken(xml: string, match: RegExpExecArray, state: ParserState, setRoot: (v: PlistValue) => void): void {
  const [token, cdata, slash, tag = "", selfClosing] = match;
  const isClosing = slash === "/";
  const isSelfClosing = selfClosing === "/";
  const text = xml.slice(state.cursor, match.index);
  state.cursor = match.index + token.length;

  if (state.scalarTag !== undefined) {
    state.scalarChunks.push(decodeXmlEntities(text));
    if (cdata !== undefined) {
      state.scalarChunks.push(cdata);
      return;
    }
    if (!isClosing || tag !== state.scalarTag) {
      throw new Error(`unexpected markup ${token} inside <${state.scalarTag}>`);
    }
    finishScalar(state.scalarTag, state.scalarChunks.join(""), state.stack, setRoot);
    state.scalarTag = undefined;
    state.scalarChunks = [];
    return;
  }

  if (cdata !== undefined || (state.plistState === "open" && text.trim() !== "")) {
    throw new Error("unexpected text outside a value");
  }
  // A comment, an instruction, or the document type.
  if (tag === "") return;

  if (tag === "plist") {
    handlePlistWrapper(state, isClosing, isSelfClosing);
  } else if (tag === "dict" || tag === "array") {
    handleContainerTag(tag, isClosing, isSelfClosing, state.stack, setRoot);
  } else if (SCALAR_TAGS.has(tag)) {
    if (isClosing) throw new Error(`unexpected closing tag </${tag}>`);
    if (isSelfClosing) {
      finishScalar(tag, "", state.stack, setRoot);
    } else {
      state.scalarTag = tag;
      state.scalarChunks = [];
    }
  } else {
    throw new Error(`unsupported plist tag <${tag}>`);
  }
}

/**
 * Parses an Apple XML property list into a JavaScript value.
 * Decodes `<![CDATA[...]]>` sections and named/decimal/hex character entities to match `plutil`.
 */
export function parsePlistXml(xml: string): PlistValue {
  const state: ParserState = {
    stack: [],
    root: undefined,
    plistState: "none",
    scalarTag: undefined,
    scalarChunks: [],
    cursor: 0,
  };
  const setRoot = (val: PlistValue): void => {
    if (state.root !== undefined) throw new Error("plist contains multiple root values");
    state.root = val;
  };

  XML_TOKEN_RE.lastIndex = 0;
  let match = XML_TOKEN_RE.exec(xml);
  while (match !== null) {
    processToken(xml, match, state, setRoot);
    match = XML_TOKEN_RE.exec(xml);
  }

  if (state.scalarTag !== undefined) throw new Error(`unclosed <${state.scalarTag}> tag`);
  if (state.stack.length > 0) throw new Error("unclosed container tag in plist");
  if (state.plistState === "open") throw new Error("unclosed <plist> tag");
  if (state.plistState !== "closed" || state.root === undefined) {
    throw new Error("file is not a valid XML property list");
  }
  return state.root;
}

/** Validates App Transport Security settings inside an Info.plist dictionary. */
export function checkInfoPlist(file: string, plist: PlistValue): AppleConfigFinding[] {
  const findings: AppleConfigFinding[] = [];
  if (!isPlistDict(plist)) {
    return [{ file, rule: "info-plist-format", message: "Info.plist root must be a <dict>." }];
  }

  const ats = plist["NSAppTransportSecurity"];
  if (!isPlistDict(ats)) {
    return findings;
  }

  if (ats["NSAllowsArbitraryLoads"] === true) {
    findings.push({
      file,
      rule: "ats-arbitrary-loads",
      message:
        "NSAllowsArbitraryLoads is true, disabling App Transport Security globally. Remove it or scope exceptions to specific domains.",
    });
  }

  if (ats["NSAllowsArbitraryLoadsInWebContent"] === true) {
    findings.push({
      file,
      rule: "ats-arbitrary-loads-web-content",
      message:
        "NSAllowsArbitraryLoadsInWebContent is true, permitting cleartext HTTP loads in WKWebView. Serve web content over HTTPS.",
    });
  }

  if (ats["NSAllowsArbitraryLoadsForMedia"] === true) {
    findings.push({
      file,
      rule: "ats-arbitrary-loads-media",
      message: "NSAllowsArbitraryLoadsForMedia is true, permitting unencrypted media transport.",
    });
  }

  const exceptions = ats["NSExceptionDomains"];
  if (isPlistDict(exceptions)) {
    for (const [domain, rawConfig] of Object.entries(exceptions)) {
      if (LOCAL_DOMAINS.has(domain.toLowerCase()) || !isPlistDict(rawConfig)) {
        continue;
      }

      if (
        rawConfig["NSExceptionAllowsInsecureHTTPLoads"] === true ||
        rawConfig["NSTemporaryExceptionAllowsInsecureHTTPLoads"] === true ||
        rawConfig["NSThirdPartyExceptionAllowsInsecureHTTPLoads"] === true
      ) {
        findings.push({
          file,
          rule: "ats-insecure-exception-domain",
          message: `NSExceptionDomains[${domain}] allows insecure HTTP loads. Serve the endpoint over HTTPS with TLS 1.2+.`,
        });
      }

      const weakTls = [
        rawConfig["NSExceptionMinimumTLSVersion"],
        rawConfig["NSTemporaryExceptionMinimumTLSVersion"],
        rawConfig["NSThirdPartyExceptionMinimumTLSVersion"],
      ].find((version) => typeof version === "string" && WEAK_TLS_VERSIONS.has(version));
      if (typeof weakTls === "string") {
        findings.push({
          file,
          rule: "ats-weak-tls-version",
          message: `NSExceptionDomains[${domain}] lowers minimum TLS version to ${weakTls}. Require TLSv1.2 or TLSv1.3.`,
        });
      }

      if (
        rawConfig["NSExceptionRequiresForwardSecrecy"] === false ||
        rawConfig["NSTemporaryExceptionRequiresForwardSecrecy"] === false ||
        rawConfig["NSThirdPartyExceptionRequiresForwardSecrecy"] === false
      ) {
        findings.push({
          file,
          rule: "ats-no-forward-secrecy",
          message: `NSExceptionDomains[${domain}] disables forward secrecy. Remove *RequiresForwardSecrecy = false.`,
        });
      }
    }
  }

  return findings;
}

function validateAccessedApiEntries(
  file: string,
  entries: readonly PlistValue[],
  findings: AppleConfigFinding[],
): void {
  for (const [index, entry] of entries.entries()) {
    if (!isPlistDict(entry)) {
      findings.push({
        file,
        rule: "privacy-accessed-api-invalid",
        message: `NSPrivacyAccessedAPITypes[${String(index)}] must be a <dict>.`,
      });
      continue;
    }
    const apiType = entry["NSPrivacyAccessedAPIType"];
    const reasons = entry["NSPrivacyAccessedAPITypeReasons"];
    const validReasonStrings =
      isPlistArray(reasons) && reasons.length > 0 && reasons.every((r) => typeof r === "string" && r.trim() !== "");
    if (typeof apiType !== "string" || apiType.trim() === "" || !validReasonStrings) {
      findings.push({
        file,
        rule: "privacy-accessed-api-invalid",
        message: `NSPrivacyAccessedAPITypes[${String(index)}] must specify non-empty NSPrivacyAccessedAPIType and NSPrivacyAccessedAPITypeReasons.`,
      });
      continue;
    }

    const approvedReasons = APPROVED_PRIVACY_API_REASONS[apiType];
    if (approvedReasons === undefined) {
      findings.push({
        file,
        rule: "privacy-accessed-api-unknown-type",
        message: `NSPrivacyAccessedAPITypes[${String(index)}] uses undocumented API category "${apiType}".`,
      });
      continue;
    }

    for (const reason of reasons) {
      if (typeof reason === "string" && !approvedReasons.has(reason)) {
        findings.push({
          file,
          rule: "privacy-accessed-api-unknown-reason",
          message: `NSPrivacyAccessedAPITypes[${String(index)}] reason "${reason}" is not an Apple-approved reason code for ${apiType}.`,
        });
      }
    }
  }
}

/** Validates Apple PrivacyInfo.xcprivacy completeness and required-reason entries. */
export function checkPrivacyManifest(file: string, plist: PlistValue): AppleConfigFinding[] {
  const findings: AppleConfigFinding[] = [];
  if (!isPlistDict(plist)) {
    return [{ file, rule: "privacy-manifest-format", message: "PrivacyInfo.xcprivacy root must be a <dict>." }];
  }

  const tracking = plist["NSPrivacyTracking"];
  if (typeof tracking !== "boolean") {
    findings.push({
      file,
      rule: "privacy-tracking-key-missing",
      message: "PrivacyInfo.xcprivacy must declare boolean key NSPrivacyTracking.",
    });
  }

  const trackingDomains = plist["NSPrivacyTrackingDomains"];
  if (!isPlistArray(trackingDomains)) {
    findings.push({
      file,
      rule: "privacy-tracking-domains-missing",
      message: "PrivacyInfo.xcprivacy must declare array key NSPrivacyTrackingDomains.",
    });
  } else if (tracking === true && trackingDomains.length === 0) {
    findings.push({
      file,
      rule: "privacy-tracking-domains-empty",
      message: "NSPrivacyTracking is true but NSPrivacyTrackingDomains is empty; list every tracking domain.",
    });
  }

  const collectedData = plist["NSPrivacyCollectedDataTypes"];
  if (!isPlistArray(collectedData)) {
    findings.push({
      file,
      rule: "privacy-collected-data-types-missing",
      message: "PrivacyInfo.xcprivacy must declare array key NSPrivacyCollectedDataTypes.",
    });
  } else {
    for (const [index, entry] of collectedData.entries()) {
      if (!isPlistDict(entry)) {
        findings.push({
          file,
          rule: "privacy-collected-data-invalid",
          message: `NSPrivacyCollectedDataTypes[${String(index)}] must be a <dict>.`,
        });
        continue;
      }
      const dataType = entry["NSPrivacyCollectedDataType"];
      const linked = entry["NSPrivacyCollectedDataTypeLinked"];
      const entryTracking = entry["NSPrivacyCollectedDataTypeTracking"];
      const purposes = entry["NSPrivacyCollectedDataTypePurposes"];
      if (
        typeof dataType !== "string" ||
        dataType.trim() === "" ||
        typeof linked !== "boolean" ||
        typeof entryTracking !== "boolean" ||
        !isPlistArray(purposes) ||
        purposes.length === 0
      ) {
        findings.push({
          file,
          rule: "privacy-collected-data-invalid",
          message: `NSPrivacyCollectedDataTypes[${String(index)}] must specify non-empty NSPrivacyCollectedDataType, boolean Linked/Tracking flags, and non-empty Purposes.`,
        });
      }
    }
  }

  const accessedApis = plist["NSPrivacyAccessedAPITypes"];
  if (!isPlistArray(accessedApis)) {
    findings.push({
      file,
      rule: "privacy-accessed-api-types-missing",
      message: "PrivacyInfo.xcprivacy must declare array key NSPrivacyAccessedAPITypes.",
    });
  } else {
    validateAccessedApiEntries(file, accessedApis, findings);
  }

  return findings;
}

function isDiscoveredInfoPlistName(name: string): boolean {
  return name === "Info.plist" || name.endsWith("-Info.plist") || (name.startsWith("Info-") && name.endsWith(".plist"));
}

/** Reads what a path leads to, or says why a link leads nowhere. */
function followLink(path: string): Stats | string {
  try {
    return statSync(path);
  } catch (error) {
    const code = error instanceof Error && "code" in error ? error.code : undefined;
    if (code === "ENOENT") return "the link leads nowhere";
    if (code === "ELOOP") return "the link leads back to itself";
    throw error;
  }
}

interface ManifestFiles {
  readonly infoPlists: string[];
  readonly privacyManifests: string[];
  readonly brokenLinks: { readonly path: string; readonly reason: string }[];
}

function collectManifestFiles(target: string): ManifestFiles {
  const infoPlists: string[] = [];
  const privacyManifests: string[] = [];
  const brokenLinks: ManifestFiles["brokenLinks"] = [];

  const st = statSync(target);
  if (st.isFile()) {
    const name = basename(target);
    if (name === "PrivacyInfo.xcprivacy" || name.endsWith(".xcprivacy")) {
      privacyManifests.push(target);
    } else {
      infoPlists.push(target);
    }
    return { infoPlists, privacyManifests, brokenLinks };
  }

  // A link can lead back to a folder above it, or to one that another link names too.
  const visited = new Set<string>();
  const walk = (dir: string): void => {
    const real = realpathSync(dir);
    if (visited.has(real)) return;
    visited.add(real);
    for (const entry of readdirSync(dir).toSorted()) {
      if (SKIP_DIRS.has(entry)) continue;
      const full = join(dir, entry);
      const entryStat = followLink(full);
      if (typeof entryStat === "string") {
        brokenLinks.push({ path: full, reason: entryStat });
      } else if (entryStat.isDirectory()) {
        walk(full);
      } else if (entryStat.isFile()) {
        if (entry === "PrivacyInfo.xcprivacy") {
          privacyManifests.push(full);
        } else if (isDiscoveredInfoPlistName(entry)) {
          infoPlists.push(full);
        }
      }
    }
  };
  walk(target);
  return { infoPlists, privacyManifests, brokenLinks };
}

/** Scans one or more paths for Info.plist and PrivacyInfo.xcprivacy findings. */
export function scanAppleConfig(
  targets: readonly string[],
  options: {
    readonly requirePrivacyManifest?: boolean;
    readonly cwd?: string;
    /** Hears about each dead link that does not name a manifest. */
    readonly onSkip?: (path: string, reason: string) => void;
  } = {},
): AppleConfigFinding[] {
  const cwd = options.cwd ?? process.cwd();
  const findings: AppleConfigFinding[] = [];
  const infoPlists: string[] = [];
  const privacyManifests: string[] = [];
  let hasBrokenPrivacyManifest = false;

  for (const target of targets) {
    const found = collectManifestFiles(target);
    infoPlists.push(...found.infoPlists);
    privacyManifests.push(...found.privacyManifests);
    for (const { path, reason } of found.brokenLinks) {
      const name = basename(path);
      const label = relative(cwd, path) || path;
      const isManifest = name === "PrivacyInfo.xcprivacy" || isDiscoveredInfoPlistName(name);
      if (!isManifest) {
        options.onSkip?.(label, reason);
        continue;
      }
      findings.push({
        file: label,
        rule: "manifest-link-broken",
        message: `Can't read this manifest: ${reason}. Fix or remove the link.`,
      });
      if (name === "PrivacyInfo.xcprivacy") hasBrokenPrivacyManifest = true;
    }
  }

  for (const file of infoPlists) {
    const label = relative(cwd, file) || file;
    const plist = parsePlistXml(readFileSync(file, "utf8"));
    findings.push(...checkInfoPlist(label, plist));
  }

  for (const file of privacyManifests) {
    const label = relative(cwd, file) || file;
    const plist = parsePlistXml(readFileSync(file, "utf8"));
    findings.push(...checkPrivacyManifest(label, plist));
  }

  const needsPrivacyManifest = options.requirePrivacyManifest === true || infoPlists.length > 0;
  if (needsPrivacyManifest && privacyManifests.length === 0 && !hasBrokenPrivacyManifest) {
    findings.push({
      file: targets[0] ?? ".",
      rule: "privacy-manifest-missing",
      message:
        "No PrivacyInfo.xcprivacy found. Apple requires a privacy manifest declaring tracking posture and required-reason APIs.",
    });
  }

  return findings;
}

function runCli(): void {
  let parsed: {
    readonly values: {
      readonly "require-privacy-manifest"?: boolean;
      readonly json?: boolean;
      readonly help?: boolean;
    };
    readonly positionals: string[];
  };
  try {
    parsed = parseArgs({
      args: process.argv.slice(2),
      options: {
        "require-privacy-manifest": { type: "boolean", default: false },
        json: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
      allowPositionals: true,
    });
  } catch (error) {
    console.error(`check-apple-config: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(2);
  }

  if (parsed.values.help === true) {
    console.log("usage: node check-apple-config.ts [--require-privacy-manifest] [--json] [PATH]...");
    process.exit(0);
  }

  const targets = parsed.positionals.length > 0 ? parsed.positionals : ["."];
  let findings: AppleConfigFinding[];
  try {
    findings = scanAppleConfig(targets, {
      requirePrivacyManifest: parsed.values["require-privacy-manifest"] === true,
      onSkip: (path, reason) => {
        console.error(`check-apple-config: skipped ${path}: ${reason}`);
      },
    });
  } catch (error) {
    console.error(`check-apple-config: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(2);
  }

  if (parsed.values.json === true) {
    console.log(JSON.stringify(findings, null, 2));
  } else {
    for (const f of findings) {
      console.log(`${f.file}: ${f.rule}: ${f.message}`);
    }
  }

  if (findings.length > 0) {
    process.exit(1);
  }
}

if (import.meta.main) {
  runCli();
}
