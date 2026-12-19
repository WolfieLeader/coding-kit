import type { DummyRuleMap } from "oxlint";

import { MIN_OVERRIDE_REASON_LENGTH, overrideReason } from "./reason.ts";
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

/**
 * Enforce explicit capabilities inside pure domain modules using Oxlint's native restriction rules:
 * forbids `node:*` built-ins, `fetch`, `process`, timers, `Date.now`, and `Math.random` so domain
 * logic receives Clock/Rng/Store capabilities explicitly and tests run deterministically.
 */
export function domainPurity(options: DomainPurityOptions): ReasonedOverride {
  const patterns: Record<string, unknown>[] = [
    {
      regex: "^node:",
      message: "Pure domain modules must not import Node.js built-ins. Inject the required capability instead.",
    },
  ];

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
    const patterns = rule.disallow.map((regex) => ({ regex, message }));
    return {
      files: [...rule.files],
      rules: {
        "eslint/no-restricted-imports": ["error", { patterns }],
      },
      [overrideReason]: message,
    };
  });
}
