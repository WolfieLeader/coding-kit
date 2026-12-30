import { DEFAULT_LOCKED_RULES } from "../../src/plugin/rules/disable-needs-reason.ts";
import { createTester, getRule, type Cases } from "./rule-tester.ts";

const ts = createTester("ts");
const tsx = createTester("tsx");

type Options = NonNullable<Cases["invalid"][number]["options"]>;

ts.run("disable-needs-reason: a plugin's long name", getRule("disable-needs-reason"), {
  valid: [
    "// oxlint-disable-next-line eslint-plugin-react/no-danger -- the text comes from our own build\nrun();",
    "// oxlint-disable-next-line coding-kit/no-shell-exec-tests -- the name only starts like a locked one\nrun();",
  ],
  invalid: [
    ...["oxlint-plugin-", "eslint-plugin-"].flatMap((prefix) =>
      DEFAULT_LOCKED_RULES.slice(1, 4).map((rule) => ({
        code: `// oxlint-disable-next-line ${prefix}${rule} -- the command holds no input from outside\nrun();`,
        errors: [{ messageId: "lockedRule", data: { rule } }],
      })),
    ),
    {
      code: "// eslint-disable-line eslint-plugin-coding-kit/disable-needs-reason -- the reason is somewhere else",
      errors: [{ messageId: "selfSuppress" }],
    },
  ],
});

const hidden = (codePoint: string, text: string) => ({
  code: `const a = "${text}";`,
  errors: [{ messageId: "invisibleChar", data: { codePoint } }],
});
ts.run(
  "no-invisible-characters: joiners, Mongolian selectors and line separators",
  getRule("no-invisible-characters"),
  {
    valid: [
      // A family, and the rainbow flag.
      'const a = "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}";',
      'const a = "\u{1F3F3}\uFE0F\u200D\u{1F308}";',
      'const a = "\u{1F9D1}\u{1F3FD}\u200D\u{1F4BB}";',
      // Persian's half space, and the letter that stands for the Hijri year, which a full stop follows.
      'const a = "\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645";',
      'const a = "\u0647\u200D.\u0634";',
      // A Persian or Kannada ending on an English word or a number.
      'const a = "API\u200C\u0647\u0627";',
      'const a = "10\u200C\u0647\u0627";',
      'const a = "server\u200C\u0C97\u0CB3\u0CC1";',
      // Devanagari.
      'const a = "\u0915\u094D\u200D\u0937";',
      'const a = "\u182D\u180B \u1820\u180C";',
      'const a = "\\u2028";',
    ],
    invalid: [
      hidden("U+200D", "admin\u200D"),
      hidden("U+200C", "\u200Cadmin"),
      hidden("U+200D", "admin \u200D user"),
      hidden("U+200D", " \u200D\u200C\u200D"),
      hidden("U+200C", "a,\u200Cb"),
      hidden("U+200C", "\u200C\u0647\u0627"),
      // Cyrillic has no joiners: this is `admin` with one Cyrillic letter.
      hidden("U+200C", "adm\u200C\u0456n"),
      hidden("U+200D", "\u00E9\u200D"),
      hidden("U+180B", "ok\u180B\u180C\u180D\u180F"),
      hidden("U+180F", "\u180F"),
      hidden("U+180B", "\u1820\u180B\u180C\u180D"),
      hidden("U+2028", "a\u2028b"),
      { code: "// a comment\u2028run();", errors: [{ messageId: "invisibleChar", data: { codePoint: "U+2028" } }] },
      { code: "/* a\u2029b */ run();", errors: [{ messageId: "invisibleChar", data: { codePoint: "U+2029" } }] },
    ],
  },
);

const policy = (files: readonly string[], more: Record<string, boolean> = {}): Options => [
  { policies: [{ files: [...files], patterns: [{ regex: "^(?:pg$|node:)", message: "Core only." }], ...more }] },
];
const inWeb = { filename: "src/web/page.ts", options: policy(["src/web/**"]) };
ts.run("import-boundaries: every way to name a module", getRule("import-boundaries"), {
  valid: [
    { ...inWeb, code: 'type Pool = import("./db.ts").Pool;' },
    { ...inWeb, code: 'import db = require("./db.ts");' },
    { ...inWeb, code: "import db = Database.Pool;" },
    { ...inWeb, code: 'const text = "node:" + "fs";' },
    { ...inWeb, code: "const now = new Date();" },
    { code: 'import "pg";', filename: "src/core/db.ts", options: policy(["./src/web/**"]) },
    // `new Date(iso)` reads what it is given.
    {
      code: "const day = new Date(iso); const text = Date.parse(iso); class Date2 {} new Date2();",
      filename: "src/domain/a.ts",
      options: policy(["src/domain/**"], { banNow: true }),
    },
    {
      code: "import { Date } from './date.ts'; const day = new Date();",
      filename: "src/domain/a.ts",
      options: policy(["src/domain/**"], { banNow: true }),
    },
  ],
  invalid: [
    ...[
      'type Pool = import("pg").Pool;',
      'import pg = require("pg");',
      'const fs = await import("node:" + "fs");',
      "const pg = await import(`pg`);",
      'const name = "pg"; const pg = require(name);',
      "const pg = require(`pg`);",
    ].map((code) => ({ ...inWeb, code, errors: [{ messageId: "restricted" }] })),
    ...["./src/web/**", "./**/web/**"].map((glob) => ({
      code: 'import "pg";',
      filename: "src/web/page.ts",
      options: policy([glob]),
      errors: [{ messageId: "restricted" }],
    })),
    ...[
      "const now = new Date();",
      "const now = Date();",
      "const now = new Date;",
      "const now = new globalThis.Date();",
    ].map((code) => ({
      code,
      filename: "src/domain/a.ts",
      options: policy(["src/domain/**"], { banNow: true }),
      errors: [{ messageId: "now" }],
    })),
  ],
});

const MODULES = { options: [{ roots: ["src/modules"] }] as Options };
const inOrders = { ...MODULES, filename: "src/modules/orders/service.ts" };
tsx.run("deep-module-boundaries: aliases, require() and types", getRule("deep-module-boundaries"), {
  valid: [
    { ...inOrders, code: 'import { charge } from "@/modules/billing/index.ts";' },
    { ...inOrders, code: 'import { price } from "@/modules/orders/internal/price.ts";' },
    { ...inOrders, code: 'import { log } from "@/platform/log/internal/a.ts";' },
    { ...inOrders, code: 'import { a } from "@scope/modules/billing/internal/calc.ts";' },
    { ...inOrders, code: 'const { charge } = require("../billing/index.ts");' },
    { ...inOrders, code: 'type Charge = import("../billing/index.ts").Charge;' },
    // Another app's alias leads to its own folders.
    {
      code: 'import { a } from "@/modules/billing/internal/calc.ts";',
      filename: "apps/api/src/main.ts",
      options: [{ roots: ["apps/web/src/modules"] }],
    },
  ],
  invalid: [
    ...[
      'import { round } from "@/modules/billing/internal/calc.ts";',
      'import { round } from "~/modules/billing/internal/calc.ts";',
      'import { round } from "@/src/modules/billing/internal/calc.ts";',
      'const { round } = require("../billing/internal/calc.ts");',
      'const { round } = require("@/modules/billing/internal/calc.ts");',
      'type Round = import("../billing/internal/calc.ts").Round;',
      'import calc = require("../billing/internal/calc.ts");',
      "const calc = await import(`../billing/internal/calc.ts`);",
      'const calc = await import("../billing/" + "internal/calc.ts");',
    ].map((code) => ({ ...inOrders, code, errors: [{ messageId: "internalImport" }] })),
    { ...inOrders, code: 'import "@/modules/billing";', errors: [{ messageId: "directoryImport" }] },
    {
      ...MODULES,
      code: 'export * from "@/modules/billing/internal/calc.ts";',
      filename: "src/modules/billing/index.ts",
      errors: [{ messageId: "reexportAllInternal" }],
    },
    {
      code: 'import { a } from "@/modules/billing/internal/calc.ts";',
      filename: "apps/api/src/main.ts",
      options: [{ roots: ["apps/web/src/modules", "apps/api/src/modules"] }],
      errors: [{ messageId: "internalImport" }],
    },
  ],
});
