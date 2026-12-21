import type { DummyRuleMap } from "oxlint";

import { unsupportedPatternSyntax } from "../plugin/rules/import-boundaries.ts";
import { boundaryPolicySymbol, MIN_OVERRIDE_REASON_LENGTH, overrideReason } from "./reason.ts";
import type { ReasonedOverride } from "./types.ts";

export interface DomainPurityOptions {
  /** Glob patterns matching pure domain modules (e.g. `["src/domain/**\/*.ts"]`). */
  readonly files: readonly string[];
  /** Additional module specifiers or regex patterns to forbid inside pure domain code. */
  readonly extraBannedImports?: readonly string[];
  /** Allow `Date.now` / `new Date()` when true (default: false — inject a Clock capability). */
  readonly allowDate?: boolean;
  /** Allow `Math.random()` when true (default: false — inject an Rng capability). */
  readonly allowMathRandom?: boolean;
}

export interface BoundaryRule {
  /** Glob patterns of source files the restriction applies to. */
  readonly files: readonly string[];
  /** Module specifier regex patterns or exact paths forbidden from being imported by `files`. */
  readonly disallow: readonly string[];
  /** Explanation shown in the Oxlint diagnostic. */
  readonly message?: string;
}

/** Refuse a pattern that `coding-kit/import-boundaries` would read as literal text and so never match. */
function assertLinearPatterns(helper: string, regexes: readonly string[]): void {
  for (const regex of regexes) {
    const problem = unsupportedPatternSyntax(regex);
    if (problem !== undefined) {
      throw new Error(
        `coding-kit ${helper}: pattern ${JSON.stringify(regex)} uses ${problem}, which coding-kit/import-boundaries cannot match. Write it with literals, \`.\`, \`[...]\`, \`\\d\`, \`\\w\`, \`\\s\`, \`(?:...)\`, \`|\`, \`^\`, \`$\` and \`*\`, \`+\`, \`?\`.`,
      );
    }
  }
}

/**
 * Enforce explicit capabilities inside pure domain modules using Oxlint's native restriction rules:
 * forbids `node:*` built-ins, `fetch`, `process`, timers, `Date.now`, and `Math.random` so domain
 * logic receives Clock/Rng/Store capabilities explicitly and tests run deterministically.
 */
export function domainPurity(options: DomainPurityOptions): ReasonedOverride {
  const patterns: { readonly regex: string; readonly message: string }[] = [
    {
      regex: "^node:",
      message: "Pure domain modules must not import Node.js built-ins. Inject the required capability instead.",
    },
  ];

  assertLinearPatterns("domainPurity()", options.extraBannedImports ?? []);
  for (const extra of options.extraBannedImports ?? []) {
    patterns.push({
      regex: extra,
      message:
        "Pure domain modules must not import infrastructure adapters. Depend on an injected capability interface.",
    });
  }

  const globals: Record<string, unknown>[] = [
    {
      name: "fetch",
      message: "Pure domain modules must not call fetch directly. Inject an HTTP/client capability instead.",
    },
    {
      name: "process",
      message: "Pure domain modules must not read ambient process state. Pass parsed config explicitly.",
    },
    {
      name: "setTimeout",
      message: "Pure domain modules must not schedule real timers. Inject a Clock/Scheduler capability.",
    },
    {
      name: "setInterval",
      message: "Pure domain modules must not schedule real timers. Inject a Clock/Scheduler capability.",
    },
  ];

  const properties: Record<string, unknown>[] = [];
  if (options.allowDate !== true) {
    properties.push({
      object: "Date",
      property: "now",
      message: "Inject a Clock capability instead of reading Date.now() in pure domain modules.",
    });
  }
  if (options.allowMathRandom !== true) {
    properties.push({
      object: "Math",
      property: "random",
      message: "Inject a deterministic Rng capability instead of calling Math.random() in pure domain modules.",
    });
  }

  const rules: DummyRuleMap = {
    "eslint/no-restricted-imports": ["error", { patterns }],
    "eslint/no-restricted-globals": ["error", ...globals],
  };

  if (properties.length > 0) {
    rules["eslint/no-restricted-properties"] = ["error", ...properties];
  }

  return {
    files: [...options.files],
    rules,
    [overrideReason]: "Enforces pure domain capability isolation without ambient I/O or globals.",
    [boundaryPolicySymbol]: {
      files: [...options.files],
      patterns,
    },
  };
}

/**
 * Enforce architectural import boundaries across modules/slices using Oxlint's native
 * `eslint/no-restricted-imports` rule.
 */
export function boundaries(rules: readonly BoundaryRule[]): ReasonedOverride[] {
  return rules.map((rule) => {
    const rawMessage =
      rule.message ??
      "Import violates architectural module boundary. Depend on the target module's public interface or invert the dependency.";
    const message = rawMessage.trim();
    if (message.length < MIN_OVERRIDE_REASON_LENGTH) {
      throw new Error(
        `coding-kit boundaries() requires a message of at least ${String(MIN_OVERRIDE_REASON_LENGTH)} non-whitespace characters (got ${String(message.length)}).`,
      );
    }
    assertLinearPatterns("boundaries()", rule.disallow);
    const patterns = rule.disallow.map((regex) => ({ regex, message }));
    return {
      files: [...rule.files],
      rules: {
        "eslint/no-restricted-imports": ["error", { patterns }],
      },
      [overrideReason]: message,
      [boundaryPolicySymbol]: {
        files: [...rule.files],
        patterns,
      },
    };
  });
}

export interface CoreOnlyImportsOptions {
  /** Glob patterns matching non-core application files (e.g. `["src/**\/*.ts"]`). */
  readonly files: readonly string[];
  /** Glob patterns matching the core/adapter boundary exempt from the restriction (e.g. `["src/core/**"]`). */
  readonly excludeFiles?: readonly string[];
  /** Additional infrastructure/SDK import regex patterns restricted to `core/`. */
  readonly extraRestrictedImports?: readonly string[];
  /** Allow Effect v4 `HttpClient` (`effect/http`) outside core (default: true). */
  readonly allowEffectHttpClient?: boolean;
}

const DEFAULT_CORE_ONLY_PATTERNS: readonly string[] = [
  "^pg$",
  "^postgres$",
  "^@neondatabase/",
  "^@planetscale/",
  "^@libsql/",
  "^drizzle-orm/postgres",
  "^drizzle-orm/node-postgres",
  "^drizzle-orm/neon",
  "^drizzle-orm/d1",
  "^drizzle-orm/libsql",
  "^ioredis$",
  "^@upstash/redis$",
  "^pg-boss$",
  "^bullmq$",
  "^stripe$",
];

/**
 * Restrict raw database drivers, queue clients, and third-party infrastructure SDKs to a dedicated
 * `core/` boundary while allowing Effect v4 core (`effect`, `Context.Service`, and optionally `HttpClient`)
 * everywhere. Built on Oxlint's native `eslint/no-restricted-imports`.
 */
export function coreOnlyImports(options: CoreOnlyImportsOptions): ReasonedOverride {
  assertLinearPatterns("coreOnlyImports()", options.extraRestrictedImports ?? []);
  const restricted = [...DEFAULT_CORE_ONLY_PATTERNS, ...(options.extraRestrictedImports ?? [])];
  if (options.allowEffectHttpClient === false) {
    restricted.push("^effect/http(?:/|$)");
  }
  const message =
    "Import raw infrastructure drivers and third-party SDKs only inside the core/ adapter boundary; expose typed Effect Context.Service capabilities to application code.";
  const patterns = restricted.map((regex) => ({ regex, message }));

  const entry: ReasonedOverride = {
    files: [...options.files],
    ...(options.excludeFiles !== undefined && options.excludeFiles.length > 0
      ? { excludeFiles: [...options.excludeFiles] }
      : {}),
    rules: {
      "eslint/no-restricted-imports": ["error", { patterns }],
    },
    [overrideReason]: "Restricts raw infrastructure drivers and SDKs to the core/ boundary.",
    [boundaryPolicySymbol]: {
      files: [...options.files],
      ...(options.excludeFiles !== undefined && options.excludeFiles.length > 0
        ? { excludeFiles: [...options.excludeFiles] }
        : {}),
      patterns,
    },
  };

  return entry;
}
