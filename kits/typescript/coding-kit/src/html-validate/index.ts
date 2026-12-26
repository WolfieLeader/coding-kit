import type { ConfigData as HtmlValidateConfig, RuleConfig, RuleOptions } from "html-validate";

import { MIN_OVERRIDE_REASON_LENGTH, normalizeMeaningfulReason } from "../oxlint/reason.ts";
import { htmlValidateDecisions } from "./decisions.ts";

export { htmlValidateDecisions };
export type {
  DisabledHtmlValidateRule,
  EnabledHtmlValidateRule,
  HtmlValidateOptionDecision,
  HtmlValidateRuleDecision,
} from "./decisions.ts";

export interface HtmlValidateException {
  readonly rule: string;
  readonly reason: string;
}

export interface HtmlValidateConfigOptions {
  readonly exceptions?: readonly HtmlValidateException[];
  /** Your own elements, beside those of HTML. */
  readonly elements?: readonly (string | Record<string, unknown>)[];
  readonly transform?: Readonly<Record<string, string>>;
}

export function htmlValidateConfig(options: HtmlValidateConfigOptions = {}): HtmlValidateConfig {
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

  for (const exception of options.exceptions ?? []) {
    if (normalizeMeaningfulReason(exception.reason) === undefined) {
      throw new Error(
        `coding-kit htmlValidateConfig() exception for "${exception.rule}" requires a meaningful reason of at least ${String(MIN_OVERRIDE_REASON_LENGTH)} characters and 2 distinct words (got ${JSON.stringify(exception.reason)}).`,
      );
    }
    rules[exception.rule] = "off";
  }

  const config: HtmlValidateConfig = {
    root: true,
    extends: [],
    rules,
  };

  if (options.elements !== undefined && options.elements.length > 0) {
    // It replaces html-validate's default, and without "html5" no rule knows any element of HTML.
    config.elements = ["html5", ...options.elements.filter((element) => element !== "html5")];
  }

  if (options.transform !== undefined && Object.keys(options.transform).length > 0) {
    config.transform = { ...options.transform };
  }

  return config;
}

export const defaultHtmlValidateConfig: HtmlValidateConfig = htmlValidateConfig();

export default defaultHtmlValidateConfig;
