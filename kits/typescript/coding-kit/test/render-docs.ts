import regexp from "eslint-plugin-regexp";

import { htmlValidateDecisions } from "../src/html-validate/decisions.ts";
import { effectDiagnostics } from "../src/oxlint/effect-diagnostics.ts";
import { defineCodingKitConfig, oxlintDecisions } from "../src/oxlint/index.ts";
import { baselineDecisions, stylelintDecisions } from "../src/stylelint/decisions.ts";

/** What the index needs from a rule's page. */
export interface RuleEntry {
  readonly rule: string;
  readonly summary: string;
  /** One of the four in kits/README.md. */
  readonly severity: string;
  /** The stack the rule is about, then the others it helps. */
  readonly stacks: readonly string[];
  readonly runs: string;
}

type Decision = {
  readonly on?: readonly string[];
  readonly why?: string;
  readonly off?: string;
  readonly prodOnly?: boolean;
};

interface Tool {
  readonly file: string;
  readonly title: string;
  readonly decisions: Readonly<Record<string, Decision>>;
  readonly url: (rule: string) => string;
}

const oxlint = (key: keyof typeof oxlintDecisions, title: string): Tool => ({
  file: key.replaceAll("_", "-"),
  title: `Oxlint: ${title}`,
  decisions: oxlintDecisions[key],
  url: (rule) => `https://oxc.rs/docs/guide/usage/linter/rules/${key}/${rule}`,
});

/** `cryptoRandomUUIDInEffect` → `crypto-random-uuid-in-effect`, the file name of the diagnostic's page. */
const toKebab = (name: string): string =>
  name.replaceAll(/(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/gu, "-").toLowerCase();

const base = defineCodingKitConfig({ runtime: ["universal"], style: "plain" });
/** The kit turns on 13 rules of this plugin and says nothing about the rest, so the reason is the rule's own line. */
const regexpDecisions = Object.fromEntries(
  Object.keys(base.rules ?? {})
    .filter((name) => name.startsWith("regexp/"))
    .map((name) => {
      const rule = name.slice("regexp/".length);
      const prodOnly = base.overrides?.some(({ rules }) => rules?.[name] === "off") ?? false;
      return [rule, { on: ["base"], prodOnly, why: regexp.rules?.[rule]?.meta?.docs?.description ?? "" }];
    }),
);

export const tools: readonly Tool[] = [
  oxlint("eslint", "JavaScript"),
  oxlint("typescript", "TypeScript"),
  oxlint("oxc", "Oxc's own"),
  oxlint("unicorn", "Unicorn"),
  oxlint("import", "imports"),
  oxlint("promise", "promises"),
  oxlint("jsdoc", "JSDoc"),
  {
    file: "regexp",
    title: "eslint-plugin-regexp",
    decisions: regexpDecisions,
    url: (rule) => `https://ota-meshi.github.io/eslint-plugin-regexp/rules/${rule}.html`,
  },
  oxlint("node", "Node.js"),
  {
    file: "effect",
    title: "Effect (@effect/tsgo)",
    decisions: effectDiagnostics,
    url: (rule) => `https://github.com/Effect-TS/tsgo/blob/main/docs/rules/${toKebab(rule)}.md`,
  },
  oxlint("react", "React"),
  oxlint("react_perf", "React performance"),
  oxlint("jsx_a11y", "accessibility"),
  oxlint("nextjs", "Next.js"),
  oxlint("vue", "Vue"),
  oxlint("vitest", "Vitest"),
  oxlint("jest", "Jest"),
  {
    file: "stylelint",
    title: "Stylelint (CSS)",
    decisions: { ...stylelintDecisions, ...baselineDecisions },
    url: (rule) =>
      rule in baselineDecisions
        ? "https://github.com/ryo-manba/stylelint-plugin-use-baseline#readme"
        : `https://stylelint.io/user-guide/rules/${rule}/`,
  },
  {
    file: "html-validate",
    title: "html-validate (HTML)",
    decisions: htmlValidateDecisions,
    url: (rule) => `https://html-validate.org/rules/${rule}.html`,
  },
];

/** Every stack in the order the index lists it, with the tools that have rules for it. */
export const STACKS: Readonly<Record<string, readonly string[]>> = {
  "Core TypeScript": ["eslint", "typescript", "oxc", "unicorn", "import", "promise", "jsdoc", "regexp"],
  Security: [],
  Services: ["node"],
  Hono: [],
  Effect: ["effect"],
  "Effect UI": [],
  React: ["react", "react-perf", "jsx-a11y"],
  TanStack: [],
  "Next.js": ["nextjs"],
  Astro: [],
  "Vue & Nuxt": ["vue"],
  "Svelte & SvelteKit": [],
  "React Native": [],
  Drizzle: [],
  Zod: [],
  "Design system": ["stylelint", "html-validate"],
  Tests: ["vitest", "jest"],
  Architecture: [],
};

const GENERATED = "<!-- Generated: pnpm --filter coding-kit exec vitest run test/docs.test.ts -u -->";
/** Text for a table cell: a `|` would end it, and a bare `<button>` would be taken for HTML. */
const cell = (text: string): string =>
  text.replaceAll("|", String.raw`\|`).replaceAll(/`[^`]*`|</gu, (part) => (part === "<" ? "&lt;" : part));
const table = (header: readonly string[], rows: readonly (readonly string[])[]): string =>
  [header, header.map(() => "---"), ...rows].map((row) => `| ${row.join(" | ")} |`).join("\n");

function split(tool: Tool): {
  readonly on: readonly [string, Decision][];
  readonly off: readonly [string, Decision][];
} {
  const all = Object.entries(tool.decisions);
  return { on: all.filter(([, { on }]) => on !== undefined), off: all.filter(([, { on }]) => on === undefined) };
}

/** `on: ["base"]` reads "Everywhere"; `prodOnly` leaves the tests out. */
function runsIn({ on = [], prodOnly }: Decision): string {
  const where = on.includes("base") ? "Everywhere" : on.map((layer) => `\`${layer}\``).join(", ");
  return prodOnly === true ? `${where}, not in tests` : where;
}

export function renderTool(tool: Tool): string {
  const { on, off } = split(tool);
  const link = (rule: string): string => `[${rule}](${tool.url(rule)})`;
  const parts = [
    GENERATED,
    `# ${tool.title}`,
    `The kit has **${String(on.length)}** of these rules on${off.length > 0 ? ` and **${String(off.length)}** off` : ""}. A rule's name opens its own docs, with examples.`,
  ];
  if (on.length > 0) {
    parts.push(
      "## ✅ On",
      table(
        ["Rule", "Runs in", "Why it is on"],
        on.map(([rule, decision]) => [link(rule), runsIn(decision), cell(decision.why ?? "")]),
      ),
    );
  }
  if (off.length > 0) {
    parts.push(
      "## Off",
      table(
        ["Rule", "Why it is off"],
        off.map(([rule, decision]) => [link(rule), cell(decision.off ?? "")]),
      ),
    );
  }
  return `${parts.join("\n\n")}\n`;
}

export function renderIndex(rules: readonly RuleEntry[]): string {
  const link = ({ rule }: RuleEntry): string => `[\`${rule}\`](${rule}.md)`;
  const toolLink = ({ file, title }: Tool): string => `[${title}](../tools/${file}.md)`;
  const sections = Object.entries(STACKS).map(([stack, files]) => {
    const own = rules.filter(({ stacks }) => stacks[0] === stack);
    const others = rules.filter(({ stacks }) => stacks.slice(1).includes(stack));
    const more = tools.filter(({ file }) => files.includes(file));
    return [
      `## ${stack}`,
      table(
        ["Rule", "Severity", "In one line", "Runs"],
        own.map((entry) => [link(entry), entry.severity, cell(entry.summary), entry.runs]),
      ),
      ...(others.length > 0 ? [`**Also for ${stack}:** ${others.map(link).join(", ")}`] : []),
      ...(more.length > 0
        ? [
            `**From other tools:** ${more.map((tool) => `${toolLink(tool)} (${String(split(tool).on.length)} on)`).join(", ")}`,
          ]
        : []),
    ].join("\n\n");
  });
  return `${[
    GENERATED,
    "# Rules",
    `The kit's own ${String(rules.length)} rules, by stack. Each page says why, with a bad and a good example. The tests run every example, so a page can't be wrong about its rule.`,
    [
      "- **Severity:** how bad one mistake is, [in four steps](https://github.com/WolfieLeader/coding-kit/blob/main/kits/README.md#severity).",
      "- **Always:** in every file.",
      "- **Prod:** not in tests. `paths.tests` names yours, when they aren't `*.test.*`, `*.spec.*` or in a `test`, `tests` or `__tests__` folder.",
      "- **Opt-in:** off until you turn it on. **Auto:** the stack or a helper sets it.",
    ].join("\n"),
    ...sections,
    "## Rules of other tools",
    "The kit decides every rule of these tools, and each list says why. The one exception is `eslint-plugin-regexp`, where it picks 13. Two more rules, for [Opengrep](../opengrep.md), follow what a user sends from file to file.",
    table(
      ["Tool", "On", "Off"],
      tools.map((tool) => [toolLink(tool), String(split(tool).on.length), String(split(tool).off.length)]),
    ),
  ].join("\n\n")}\n`;
}
