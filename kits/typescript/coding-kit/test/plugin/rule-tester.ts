import { RuleTester } from "oxlint/plugins-dev";
import { describe, expect, it } from "vitest";

import type { RuleModule } from "../../src/plugin/ast.ts";
import { optimizeRule, RULE_PRECHECKS } from "../../src/plugin/fast.ts";

RuleTester.describe = describe;
RuleTester.it = it;

type OxlintRule = Parameters<RuleTester["run"]>[1];
export type Cases = Parameters<RuleTester["run"]>[2];

interface NamedRule {
  readonly name: string;
  readonly rule: RuleModule;
}

/** One rule as the plugin ships it, without loading the other 99. */
export async function getRule(name: string): Promise<NamedRule> {
  const module = (await import(`../../src/plugin/rules/${name}.ts`)) as Readonly<Record<string, RuleModule>>;
  const rule = module[name.replaceAll(/-([a-z\d])/g, (_, letter: string) => letter.toUpperCase())];
  if (rule === undefined) throw new Error(`rules/${name}.ts doesn't export the rule under its own name`);
  return { name, rule: optimizeRule(name, rule) };
}

/** Oxlint's `RuleTester` for the rules of `getRule()`. It also asks that no precheck skips a file with a mistake. */
export function createTester(lang: "ts" | "tsx") {
  const tester = new RuleTester({ languageOptions: { parserOptions: { lang } } });
  return {
    run(title: string, loading: Promise<NamedRule>, cases: Cases): void {
      describe("coding-kit", async () => {
        const { name, rule } = await loading;
        tester.run(title, rule as unknown as OxlintRule, cases);
        const precheck = RULE_PRECHECKS[name];
        if (precheck === undefined || cases.invalid.length === 0) return;
        it(`${title}: the precheck lets every invalid case through`, () => {
          const skipped = cases.invalid.filter(
            ({ code, filename, options }) => !precheck(code, filename ?? `file.${lang}`, options ?? []),
          );
          expect(skipped.map(({ code }) => code)).toEqual([]);
        });
      });
    },
  };
}
