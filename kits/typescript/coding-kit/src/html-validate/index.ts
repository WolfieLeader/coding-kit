import type { ConfigData as HtmlValidateConfig, RuleConfig, RuleOptions } from "html-validate";

import { MIN_OVERRIDE_REASON_LENGTH, normalizeMeaningfulReason } from "../oxlint/reason.ts";
import { htmlValidateDecisions } from "./decisions.ts";
import {
  CODING_KIT_HTML_VALIDATE_RULES,
  createCodingKitHtmlValidatePlugin,
  type ScopedHtmlValidateException,
} from "./plugin.ts";

export { htmlValidateDecisions };
export { CODING_KIT_HTML_VALIDATE_RULES, createCodingKitHtmlValidatePlugin } from "./plugin.ts";
export type { CodingKitHtmlValidateRuleId, ScopedHtmlValidateException } from "./plugin.ts";
export type {
  DisabledHtmlValidateRule,
  EnabledHtmlValidateRule,
  HtmlValidateOptionDecision,
  HtmlValidateRuleDecision,
} from "./decisions.ts";

export type HtmlValidateMode = "document" | "fragment";

export interface HtmlValidateException {
  readonly rule: string;
  readonly reason: string;
  /**
   * Optional file globs to scope the exception to matching files instead of disabling the rule globally.
   * Relative file paths match as given, absolute paths (for example from the `html-validate` CLI) are also
   * matched relative to `process.cwd()`, and basename-only globs (such as `"*.email.html"`) match at any depth.
   */
  readonly files?: readonly string[];
}

export interface HtmlValidateConfigOptions {
  /** `"document"` (default) validates full HTML pages; `"fragment"` disables document-only checks for partials/htmx fragments. */
  readonly mode?: HtmlValidateMode;
  /** Register htmx `hx-*` global attribute metadata (validated by `attribute-allowed-values`). */
  readonly htmx?: boolean;
  readonly exceptions?: readonly HtmlValidateException[];
  /** Your own elements, beside those of HTML. */
  readonly elements?: readonly (string | Record<string, unknown>)[];
  readonly transform?: Readonly<Record<string, string>>;
}

const FRAGMENT_DISABLED_RULES = ["missing-doctype", "heading-level", "no-missing-references"] as const;
const KNOWN_HTML_VALIDATE_RULES: ReadonlySet<string> = new Set([
  ...Object.keys(htmlValidateDecisions),
  ...CODING_KIT_HTML_VALIDATE_RULES,
]);

const HTMX_ELEMENT_METADATA: Readonly<Record<string, unknown>> = {
  "*": {
    attributes: {
      "hx-boost": { enum: ["true", "false"] },
      "hx-confirm": {},
      "hx-delete": {},
      "hx-disable": {},
      "hx-disabled-elt": {},
      "hx-disinherit": {},
      "hx-encoding": { enum: ["multipart/form-data", "application/x-www-form-urlencoded"] },
      "hx-ext": {},
      "hx-get": {},
      "hx-headers": {},
      "hx-history": { enum: ["false"] },
      "hx-history-elt": {},
      "hx-include": {},
      "hx-indicator": {},
      "hx-inherit": {},
      "hx-params": {},
      "hx-patch": {},
      "hx-post": {},
      "hx-preserve": {},
      "hx-prompt": {},
      "hx-push-url": {},
      "hx-put": {},
      "hx-replace-url": {},
      "hx-request": {},
      "hx-select": {},
      "hx-select-oob": {},
      "hx-swap": {},
      "hx-swap-oob": {},
      "hx-sync": {},
      "hx-target": {},
      "hx-trigger": {},
      "hx-validate": { enum: ["true", "false"] },
      "hx-vals": {},
    },
  },
};

export function htmlValidateConfig(options: HtmlValidateConfigOptions = {}): HtmlValidateConfig {
  const mode = options.mode ?? "document";
  const htmx = options.htmx ?? false;
  const rules: RuleConfig = {};

  for (const [name, decision] of Object.entries(htmlValidateDecisions)) {
    if ("off" in decision) continue;
    if (decision.options !== undefined && Object.keys(decision.options).length > 0) {
      const ruleOpts: RuleOptions = {};
      for (const [key, entry] of Object.entries(decision.options)) {
        ruleOpts[key] = Array.isArray(entry.value) ? Array.from<unknown>(entry.value) : entry.value;
      }
      rules[name] = ["error", ruleOpts];
    } else {
      rules[name] = "error";
    }
  }

  for (const ruleId of CODING_KIT_HTML_VALIDATE_RULES) {
    rules[ruleId] = "error";
  }

  if (mode === "fragment") {
    for (const ruleId of FRAGMENT_DISABLED_RULES) {
      rules[ruleId] = "off";
    }
  }

  const scopedExceptions: ScopedHtmlValidateException[] = [];
  for (const exception of options.exceptions ?? []) {
    if (!KNOWN_HTML_VALIDATE_RULES.has(exception.rule)) {
      throw new Error(
        `coding-kit htmlValidateConfig() exception references unknown or invalid rule ${JSON.stringify(exception.rule)}.`,
      );
    }
    if (normalizeMeaningfulReason(exception.reason) === undefined) {
      throw new Error(
        `coding-kit htmlValidateConfig() exception for "${exception.rule}" requires a meaningful reason of at least ${String(MIN_OVERRIDE_REASON_LENGTH)} characters and 2 distinct words (got ${JSON.stringify(exception.reason)}).`,
      );
    }
    if (exception.files !== undefined) {
      if (exception.files.length === 0) {
        throw new Error(
          `coding-kit htmlValidateConfig() exception for "${exception.rule}" requires at least one file glob in \`files\`.`,
        );
      }
      scopedExceptions.push({ rule: exception.rule, files: [...exception.files] });
    } else {
      rules[exception.rule] = "off";
    }
  }

  const config: HtmlValidateConfig = {
    root: true,
    extends: [],
    plugins: [createCodingKitHtmlValidatePlugin(scopedExceptions)],
    rules,
  };

  const extraElements: (string | Record<string, unknown>)[] = [];
  if (htmx) {
    extraElements.push({ ...HTMX_ELEMENT_METADATA });
  }
  if (options.elements !== undefined && options.elements.length > 0) {
    extraElements.push(...options.elements.filter((element) => element !== "html5"));
  }
  if (extraElements.length > 0) {
    // It replaces html-validate's default, and without "html5" no rule knows any element of HTML.
    config.elements = ["html5", ...extraElements];
  }

  if (options.transform !== undefined && Object.keys(options.transform).length > 0) {
    config.transform = { ...options.transform };
  }

  return config;
}

export const defaultHtmlValidateConfig: HtmlValidateConfig = htmlValidateConfig();

export default defaultHtmlValidateConfig;
