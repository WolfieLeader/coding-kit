import type { ConfigData as HtmlValidateConfig, RuleConfig, RuleOptions } from "html-validate";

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
    const trimmedReason = exception.reason.trim();
    if (trimmedReason.length < 10) {
      throw new Error(
        `coding-kit htmlValidateConfig() exception for "${exception.rule}" requires a reason of at least 10 non-whitespace characters (got ${String(trimmedReason.length)}).`,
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
    config.elements = [...options.elements];
  }

  if (options.transform !== undefined && Object.keys(options.transform).length > 0) {
    config.transform = { ...options.transform };
  }

  return config;
}

export const defaultHtmlValidateConfig: HtmlValidateConfig = htmlValidateConfig();

export default defaultHtmlValidateConfig;
