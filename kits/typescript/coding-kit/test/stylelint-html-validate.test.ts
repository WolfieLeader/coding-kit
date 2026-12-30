import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { HtmlValidate } from "html-validate";
import stylelint from "stylelint";
import { describe, expect, it } from "vitest";

import { htmlValidateConfig } from "../src/html-validate/index.ts";
import type { HtmlValidateMode, StylelintBaselineIgnore } from "../src/index.ts";
import { stylelintConfig, stylelintDecisions } from "../src/stylelint/index.ts";

async function lintCss(
  code: string,
  options: Parameters<typeof stylelintConfig>[0] = {},
): Promise<{
  readonly errored: boolean;
  readonly rules: readonly string[];
  readonly invalidOptions: readonly string[];
}> {
  const { errored, results } = await stylelint.lint({ code, config: stylelintConfig(options) });
  return {
    errored,
    rules: results.flatMap(({ warnings }) => warnings.map(({ rule }) => rule)),
    invalidOptions: results.flatMap(({ invalidOptionWarnings }) => invalidOptionWarnings.map(({ text }) => text)),
  };
}

async function lintHtml(
  html: string,
  options: Parameters<typeof htmlValidateConfig>[0] = {},
  filename?: string,
): Promise<{ readonly valid: boolean; readonly rules: readonly string[] }> {
  const validator = new HtmlValidate(htmlValidateConfig(options));
  const report =
    filename === undefined ? await validator.validateString(html) : await validator.validateString(html, filename);
  return {
    valid: report.valid,
    rules: report.results.flatMap(({ messages }) => messages.map(({ ruleId }) => ruleId)),
  };
}

const wrapDoc = (body: string, head = "<title>Page</title>"): string =>
  `<!doctype html><html lang="en"><head>${head}</head><body>${body}</body></html>`;

describe("Stylelint baseline + logical Catch-22", () => {
  it("allows overflow-x/y, 2-value overflow, and @supports-guarded resize: vertical under { baseline: 'widely', logical: true } while still rejecting margin-left and float: left", async () => {
    const cleanOverflow = await lintCss(
      ".panel { overflow-x: auto; overflow-y: hidden; } .split { overflow: hidden auto; }",
      { baseline: "widely", logical: true },
    );
    expect(cleanOverflow.invalidOptions).toEqual([]);
    expect(cleanOverflow.rules).toEqual([]);

    const cfg = stylelintConfig({ baseline: "widely", logical: true });
    expect(cfg.rules?.["value-keyword-layout-mappings"]).toEqual(["flow-relative", { ignoreProperties: ["resize"] }]);
    const resizeDecision = stylelintDecisions["value-keyword-layout-mappings"];
    expect(
      resizeDecision !== undefined && "options" in resizeDecision
        ? resizeDecision.options?.["ignoreProperties"]?.why
        : "",
    ).toContain("iOS Safari");

    const cleanResize = await lintCss("@supports (resize: vertical) { textarea { resize: vertical; } }", {
      baseline: "widely",
      logical: true,
    });
    expect(cleanResize.invalidOptions).toEqual([]);
    expect(cleanResize.rules).toEqual([]);

    const physicalMargin = await lintCss(".box { margin-left: 8px; }", { baseline: "widely", logical: true });
    expect(physicalMargin.rules).toEqual(["property-layout-mappings"]);

    const physicalKeyword = await lintCss(".box { float: left; text-align: left; }", {
      baseline: "widely",
      logical: true,
    });
    expect(physicalKeyword.rules).toEqual(["value-keyword-layout-mappings", "value-keyword-layout-mappings"]);
  });

  it("ignores overflow-x/y for numeric baseline years before 2025 and enforces them for newly and >= 2025", async () => {
    const pre2025 = await lintCss(".box { overflow-x: auto; overflow-y: hidden; }", {
      baseline: 2024,
      logical: true,
    });
    expect(pre2025.invalidOptions).toEqual([]);
    expect(pre2025.rules).toEqual([]);

    const in2025 = await lintCss(".box { overflow-x: auto; }", { baseline: 2025, logical: true });
    expect(in2025.rules).toEqual(["property-layout-mappings"]);

    const in2025Logical = await lintCss(".box { overflow-inline: auto; }", { baseline: 2025, logical: true });
    expect(in2025Logical.rules).toEqual([]);

    const newlyPhysical = await lintCss(".box { overflow-x: auto; }", { baseline: "newly", logical: true });
    expect(newlyPhysical.rules).toEqual(["property-layout-mappings"]);

    const newlyResize = await lintCss("@supports (resize: vertical) { textarea { resize: vertical; } }", {
      baseline: "newly",
      logical: true,
    });
    expect(newlyResize.rules).toEqual([]);
  });

  it("documents property-layout-mappings accurately without claiming all flow-relative properties are widely available", () => {
    const decision = stylelintDecisions["property-layout-mappings"];
    expect(decision).toBeDefined();
    expect(decision !== undefined && "primary" in decision ? decision.primary?.why : "").not.toContain(
      "every one of them is Baseline widely available",
    );
  });
});

describe("Stylelint Tailwind CSS 4 + baselineIgnore", () => {
  it.each([
    ["@import source", '@import "tailwindcss" source("../src");'],
    ["@import source + prefix", '@import "tailwindcss" source("../src") prefix(tw);'],
    ["@import prefix + theme", '@import "tailwindcss" prefix(tw) theme(static);'],
    ["@import source + important", '@import "tailwindcss" source("../src") important;'],
    ["@theme with oklch", "@theme { --color-brand: oklch(0.6 0.2 250); }"],
    ["@theme with nested @media", "@theme { @media (prefers-color-scheme: dark) { --color-brand: #fff; } }"],
    ["@utility functional", "@utility tab-* { tab-size: --value(integer); line-height: --modifier(integer); }"],
    [
      "@utility nested --value/--modifier",
      "@utility tab-* { &:hover { tab-size: --value(integer); line-height: --modifier(integer); } }",
    ],
    ["@utility with nested @media", "@utility card { @media (width >= 40rem) { display: flex; } }"],
    ["@variant block", "@variant dark { &:hover { color: red; } }"],
    ["@variant nested @media", ".card { @variant dark { @media (width >= 40rem) { color: red; } } }"],
    ["@plugin options", '@plugin "@tailwindcss/typography" { className: wysiwyg; }'],
    ["@plugin nested @media", '@plugin "@tailwindcss/typography" { @media (width >= 40rem) { className: wysiwyg; } }'],
  ])("accepts valid Tailwind CSS 4 syntax (%s)", async (_label, code) => {
    const res = await lintCss(code, { tailwind: true });
    expect(res.invalidOptions).toEqual([]);
    expect(res.rules).toEqual([]);
  });

  it("still flags invalid CSS declarations when tailwind: true is enabled", async () => {
    const badProp = await lintCss(".card { colr: red; }", { tailwind: true });
    expect(badProp.rules).toContain("property-no-unknown");

    const badVal = await lintCss(".card { width: bogus; }", { tailwind: true });
    expect(badVal.rules).toContain("declaration-property-value-no-unknown");

    const badPos = await lintCss("color: red;", { tailwind: true });
    expect(badPos.rules).toContain("no-invalid-position-declaration");
  });

  it("passes baselineIgnore options through to plugin/use-baseline and combines cleanly with logical: true", async () => {
    const css = [
      "@view-transition { navigation: auto; }",
      ".card { accent-color: red; color: light-dark(black, white); overflow-x: auto; resize: vertical; }",
      "details:open { font-size: 1rcap; }",
    ].join("\n");

    const withoutIgnore = await lintCss(css, { baseline: "widely", logical: true });
    expect(withoutIgnore.rules.filter((r) => r === "plugin/use-baseline").length).toBeGreaterThanOrEqual(4);

    const baselineIgnore: StylelintBaselineIgnore = {
      ignoreAtRules: ["view-transition"],
      ignoreProperties: { "accent-color": [], resize: [] },
      ignoreFunctions: ["light-dark"],
      ignoreSelectors: ["open"],
      ignoreUnits: ["rcap"],
    };
    const withIgnore = await lintCss(css, {
      baseline: "widely",
      logical: true,
      baselineIgnore,
    });
    expect(withIgnore.invalidOptions).toEqual([]);
    expect(withIgnore.rules).toEqual([]);

    // Non-ignored features and physical properties still error.
    const stillFlagged = await lintCss(".card { margin-left: 8px; field-sizing: content; resize: block; }", {
      baseline: "widely",
      logical: true,
      baselineIgnore: {
        ignoreProperties: { resize: [] },
      },
    });
    expect(stillFlagged.rules).toContain("property-layout-mappings");
    expect(stillFlagged.rules).toContain("plugin/use-baseline");
  });
});

describe("Stylelint motion layer & implicit all transition shorthand", () => {
  it("records declaration-property-value-disallowed-list on the motion layer in stylelintDecisions", () => {
    const decision = stylelintDecisions["declaration-property-value-disallowed-list"];
    expect(decision).toBeDefined();
    expect(decision !== undefined && "on" in decision ? decision.on : []).toEqual(["motion"]);

    const withoutMotion = stylelintConfig({ motion: false });
    expect(withoutMotion.rules?.["declaration-property-value-disallowed-list"]).toBeUndefined();
  });

  it.each([
    "transition: all 200ms ease-out;",
    "transition: ALL 200ms;",
    "transition: 200ms all;",
    "transition: opacity 200ms ease-out, all 100ms;",
    "transition: 200ms ease-out;",
    "transition: 0.2s;",
    "transition: .2s ease;",
    "transition: 200ms 100ms ease-in-out;",
    "transition: ease-out 200ms;",
    "transition: 200ms cubic-bezier(0.4, 0, 0.2, 1);",
    "transition: 200ms cubic-bezier(var(--a), 0, 1, 1);",
    "transition: 200ms steps(4, end);",
    "transition: 200ms steps(calc(2 + 2), end);",
    "transition: 200ms linear(0, 0.5 50%, 1);",
    "transition: calc(100ms + 50ms) ease-out;",
    "transition: calc(var(--duration) * 2) ease-out;",
    "transition: calc(1s * (2 + (3 - (1 + 1)))) ease-out;",
    "transition: min(200ms, var(--t)) ease-out;",
    "transition: max(100ms, 0.2s);",
    "transition: clamp(100ms, calc(var(--t) * (1 + 1)), 1s) ease;",
    "transition: opacity min(200ms, var(--t)), 200ms ease-in;",
    "transition: 200ms allow-discrete;",
    "transition: opacity 200ms ease-out, 200ms ease-in;",
    "transition: 200ms, opacity 100ms;",
    "transition-property: all;",
    "transition-property: opacity, all;",
    "-webkit-transition: all 200ms ease-out;",
    "-webkit-transition: 200ms ease-out;",
    "-webkit-transition-property: all;",
  ])("flags explicit or implicit all in motion mode: %s", async (decl) => {
    const res = await lintCss(`.card { ${decl} }`, { motion: true });
    expect(res.invalidOptions).toEqual([]);
    expect(res.rules).toContain("declaration-property-value-disallowed-list");
  });

  it.each([
    "transition: none;",
    "transition: inherit;",
    "transition: opacity 200ms ease-out;",
    "transition: 200ms ease-out opacity;",
    "transition: transform 200ms ease-out, opacity 200ms ease-out;",
    "transition: opacity 200ms cubic-bezier(0.4, 0, 0.2, 1);",
    "transition: opacity 200ms cubic-bezier(var(--a), 0, 1, 1);",
    "transition: opacity 200ms steps(4, end);",
    "transition: opacity calc(100ms + 50ms) ease-out;",
    "transition: opacity 200ms linear(0, 0.5 50%, 1);",
    "transition: opacity calc(1s * (2 + (3 - (1 + 1)))) ease-out;",
    "transition: min(200ms, var(--t)) opacity;",
    "transition: opacity clamp(100ms, calc(var(--t) * (1 + 1)), 1s) ease;",
    "transition: var(--transition-fast);",
    "transition: var(--t, 200ms ease-out);",
    "transition: 200ms var(--easing);",
    "transition: --all-state 200ms ease-out;",
    "transition-property: opacity, transform;",
    "transition-property: none;",
    "-webkit-transition: transform 200ms ease-out;",
    "-webkit-transition-property: transform;",
  ])("allows explicit properties, none, keywords, and CSS variables in motion mode: %s", async (decl) => {
    const res = await lintCss(`.card { ${decl} }`, { motion: true });
    expect(res.invalidOptions).toEqual([]);
    expect(res.rules).not.toContain("declaration-property-value-disallowed-list");
  });
});

describe("htmlValidateConfig() fragment mode, htmx, and file-scoped exceptions", () => {
  it("supports mode: 'fragment' for partials while keeping a11y and security rules active", async () => {
    const partial =
      '<section aria-labelledby="page-h1"><h3>Results</h3><button type="button" hx-get="/more" hx-target="#list">Load more</button></section>';

    const docMode = await lintHtml(partial);
    expect(docMode.rules).toEqual(
      expect.arrayContaining(["missing-doctype", "heading-level", "no-missing-references"]),
    );

    const fragmentMode: HtmlValidateMode = "fragment";
    const fragMode = await lintHtml(partial, { mode: fragmentMode });
    expect(fragMode.valid).toBe(true);
    expect(fragMode.rules).toEqual([]);

    const badFrag = await lintHtml('<section><button tabindex="2">Broken</button><img src="a.png"></section>', {
      mode: "fragment",
    });
    expect(badFrag.valid).toBe(false);
    expect(badFrag.rules).toEqual(
      expect.arrayContaining(["no-implicit-button-type", "wcag/h37", "coding-kit/no-positive-tabindex"]),
    );
  });

  it("supports htmx: true metadata validation alongside fragment mode and custom elements", async () => {
    const goodHtmx =
      '<div hx-boost="true" hx-preserve><form hx-post="/items" hx-validate="true" hx-encoding="multipart/form-data"><button type="submit" hx-target="#out" hx-swap="morph:outerHTML" hx-on::after-request="done()">Save</button></form></div>';
    const goodRes = await lintHtml(goodHtmx, { mode: "fragment", htmx: true });
    expect(goodRes.valid).toBe(true);

    const goodWithCustomEl = await lintHtml(`<x-panel hx-history="false" hx-disable="true">${goodHtmx}</x-panel>`, {
      mode: "fragment",
      htmx: true,
      elements: [{ "x-panel": { flow: true } }],
    });
    expect(goodWithCustomEl.valid).toBe(true);

    const badBoost = await lintHtml('<div hx-boost="yes">Hi</div>', { mode: "fragment", htmx: true });
    expect(badBoost.valid).toBe(false);
    expect(badBoost.rules).toContain("attribute-allowed-values");

    const badHistory = await lintHtml('<div hx-history="true">Hi</div>', { mode: "fragment", htmx: true });
    expect(badHistory.valid).toBe(false);
    expect(badHistory.rules).toContain("attribute-allowed-values");
  });

  it("supports file-scoped exceptions without disabling rules globally", async () => {
    expect(() =>
      htmlValidateConfig({
        exceptions: [{ rule: "wcag/h37", files: [], reason: "Legacy email template uses decorative pixel." }],
      }),
    ).toThrow(/at least one file glob/);

    expect(() =>
      htmlValidateConfig({
        exceptions: [{ rule: "", reason: "Empty rule name should be rejected clearly." }],
      }),
    ).toThrow(/unknown or invalid rule/i);

    expect(() =>
      htmlValidateConfig({
        exceptions: [{ rule: "coding-kit/no-zoom-lok", reason: "Mistyped custom rule name should fail loudly." }],
      }),
    ).toThrow(/unknown or invalid rule/i);

    expect(() =>
      htmlValidateConfig({
        exceptions: [{ rule: "not-a-real-rule", reason: "Unknown upstream rule name should fail loudly." }],
      }),
    ).toThrow(/unknown or invalid rule/i);

    const options = {
      mode: "fragment" as const,
      exceptions: [
        {
          rule: "wcag/h37",
          files: ["templates/email/**/*.html", "*.email.html"],
          reason: "Transactional email templates include a decorative tracking pixel.",
        },
        {
          rule: "coding-kit/no-positive-tabindex",
          files: ["legacy/*.html"],
          reason: "Third-party legacy embed manages its own positive tab order.",
        },
      ],
    };

    const emailRes = await lintHtml('<img src="pixel.gif">', options, "templates/email/welcome.html");
    expect(emailRes.valid).toBe(true);

    const nestedBasenameRes = await lintHtml('<img src="pixel.gif">', options, "apps/mailer/welcome.email.html");
    expect(nestedBasenameRes.valid).toBe(true);

    const absEmailPath = path.resolve(process.cwd(), "templates/email/nested/receipt.html");
    const absEmailRes = await lintHtml('<img src="pixel.gif">', options, absEmailPath);
    expect(absEmailRes.valid).toBe(true);

    const appRes = await lintHtml('<img src="hero.png">', options, "src/pages/home.html");
    expect(appRes.valid).toBe(false);
    expect(appRes.rules).toContain("wcag/h37");

    const legacyRes = await lintHtml('<button type="button" tabindex="3">Go</button>', options, "legacy/widget.html");
    expect(legacyRes.valid).toBe(true);

    const modernRes = await lintHtml('<button type="button" tabindex="3">Go</button>', options, "src/widget.html");
    expect(modernRes.valid).toBe(false);
    expect(modernRes.rules).toContain("coding-kit/no-positive-tabindex");
  });
});

describe("coding-kit html-validate security & WCAG 2.2 plugin rules", () => {
  describe("coding-kit/no-zoom-lock", () => {
    it.each([
      '<meta name="viewport" content="width=device-width, initial-scale=1, user-scalable=no">',
      '<meta name="viewport" content="width=device-width, user-scalable=0">',
      '<meta name="viewport" content="width=device-width, user-scalable=false">',
      '<meta name="viewport" content="width=device-width, user-scalable=none">',
      '<meta name="viewport" content="width=device-width user-scalable=no">',
      '<meta name="viewport" content="width=device-width, user-scalable=&#110;o">',
      '<meta name="viewport" content="width=device-width, maximum-scale=1">',
      '<meta name="viewport" content="width=device-width, maximum-scale=1.0x">',
      '<meta name="viewport" content="width=device-width, maximum-scale=yes">',
      '<meta name="viewport" content="width=device-width, maximum-scale=0">',
      '<meta name="viewport" content="width=device-width, maximum-scale=no">',
      '<meta name="viewport" content="width=device-width, user-scalable=0.5">',
      '<meta name="viewport" content="width=device-width, user-scalable=true">',
      '<meta name="viewport" content="user-scalable=yes; width=device-width">',
      '<meta name="viewport" content="width=device-width;user-scalable=no">',
      '<meta name="viewport" content="width = device-width ; maximum-scale = 1.5">',
      '<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1.5">',
      '<meta name="viewport" content="width=device-width; user-scalable=NO">',
      '<meta name="viewport" content="width=device-width;user-scalable=0">',
      '<meta name="viewport" content="width=device-width;user-scalable=false">',
      '<meta name="VIEWPORT" content="width=device-width, MAXIMUM-SCALE=1.9">',
    ])("flags zoom-locking viewport meta: %s", async (meta) => {
      const res = await lintHtml(wrapDoc("<p>Hello</p>", `<title>Page</title>${meta}`));
      expect(res.valid).toBe(false);
      expect(res.rules).toContain("coding-kit/no-zoom-lock");
    });

    it.each([
      '<meta name="viewport" content="width=device-width, initial-scale=1">',
      '<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=2">',
      '<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=5, user-scalable=yes">',
      '<meta name="viewport" content="width=device-width, maximum-scale=-1">',
      '<meta name="viewport" content="width=device-width, maximum-scale=device-width">',
      '<meta name="viewport" content="width=device-width, user-scalable=1">',
      '<meta name="viewport" content="width=device-width, user-scalable=device-width">',
      '<meta name="viewport" content="width=device-width, user-scalable=no, user-scalable=yes">',
      '<meta name="viewport" content="width=device-width, bare-token">',
      // Gecko alone separates at `;`, and it locks on `0`, `no` and `false` only.
      '<meta name="viewport" content="width=device-width;user-scalable=true">',
      '<meta name="viewport" content="width=device-width;user-scalable=0.5">',
      '<meta name="description" content="user-scalable=no maximum-scale=1">',
    ])("allows zoom-friendly meta tags: %s", async (meta) => {
      const res = await lintHtml(wrapDoc("<p>Hello</p>", `<title>Page</title>${meta}`));
      expect(res.valid).toBe(true);
    });
  });

  describe("coding-kit/no-positive-tabindex", () => {
    it.each([
      '<button type="button" tabindex="1">Next</button>',
      '<button type="button" tabindex="+2">Next</button>',
      '<button type="button" tabindex="&#49;">Next</button>',
      '<button type="button" tabindex="&plus;2">Next</button>',
      '<a href="/home" tabindex="10">Home</a>',
    ])("flags positive tabindex: %s", async (el) => {
      const res = await lintHtml(wrapDoc(el));
      expect(res.valid).toBe(false);
      expect(res.rules).toContain("coding-kit/no-positive-tabindex");
    });

    it.each([
      '<button type="button" tabindex="0">Next</button>',
      '<div tabindex="-1">Focus target</div>',
      '<button type="button">Natural order</button>',
    ])("allows 0, -1, and omitted tabindex: %s", async (el) => {
      const res = await lintHtml(wrapDoc(el));
      expect(res.valid).toBe(true);
    });
  });

  describe("coding-kit/no-target-blank-opener", () => {
    it.each([
      '<a href="https://example.com" target="_blank" rel="opener">External</a>',
      '<a href="https://example.com" target="&#95;blank" rel="opener">External</a>',
      '<a href="https://example.com" target="&lowbar;blank" rel="&#111;pener">External</a>',
      '<a href="https://example.com" target="&UnderBar;blank" rel="opener">External</a>',
      '<a href="https://example.com" target="_BLANK" rel="external OPENER">External</a>',
      '<form action="https://example.com" target="_blank" rel="opener"><button type="submit">Go</button></form>',
      '<map name="m"><area shape="rect" coords="0,0,10,10" href="https://example.com" alt="Map" target="_blank" rel="opener"></map>',
    ])("flags target=_blank with explicit rel~=opener: %s", async (el) => {
      const res = await lintHtml(wrapDoc(el));
      expect(res.valid).toBe(false);
      expect(res.rules).toContain("coding-kit/no-target-blank-opener");
    });

    it.each([
      '<a href="https://example.com" target="_blank">External</a>',
      '<a href="https://example.com" target="_blank" rel="noopener noreferrer">External</a>',
      '<a href="/next" target="_self" rel="opener">Same tab</a>',
      '<a href="/next" rel="opener">No target</a>',
    ])("allows safe target/rel combinations: %s", async (el) => {
      const res = await lintHtml(wrapDoc(el));
      expect(res.valid).toBe(true);
    });
  });

  describe("coding-kit/no-javascript-url", () => {
    it.each([
      '<a href="javascript:void(0)">Click</a>',
      '<a href="JAVASCRIPT:alert(1)">Click</a>',
      '<a href="   javascript:alert(1)">Click</a>',
      '<a href="java\tscript:alert(1)">Click</a>',
      '<a href="&#106;avascript:alert(1)">Click</a>',
      '<a href="&#x6a;avascript:alert(1)">Click</a>',
      '<a href="&#106avascript:alert(1)">Click</a>',
      '<a href="javascript&colon;alert(1)">Click</a>',
      '<a href="java&Tab;script:alert(1)">Click</a>',
      '<a href="java&NewLine;script:alert(1)">Click</a>',
      '<svg><a xlink:href="javascript:alert(1)"><text>Click</text></a></svg>',
      "<svg><g><a XLINK:HREF = 'java&Tab;script:alert(1)'><text>Click</text></a></g></svg>",
      "<p>Text</p><svg><a href=javascript:alert(1)><text>Click</text></a></svg>",
      '<iframe src="javascript:alert(1)" title="Bad"></iframe>',
      '<iframe src="&#106;avascript&colon;alert(1)" title="Bad"></iframe>',
      '<form action="javascript:submitForm()"><button type="submit">Send</button></form>',
      '<form action="/save"><button type="submit" formaction="javascript:hijack()">Send</button></form>',
    ])("flags javascript: URLs: %s", async (el) => {
      const res = await lintHtml(wrapDoc(el));
      expect(res.valid).toBe(false);
      expect(res.rules).toContain("coding-kit/no-javascript-url");
    });

    it.each([
      '<a href="https://example.com">Site</a>',
      '<a href="https://example.com/?a=1&copy=2">Query</a>',
      '<a href="/docs/javascript:guide">Guide</a>',
      '<a href="#top">Top</a>',
      '<svg><a xlink:href="/docs" title="javascript:"><text>Docs</text></a></svg>',
      '<a href="mailto:hello@example.com">Email</a>',
      '<iframe src="https://example.com/embed" title="Safe"></iframe>',
    ])("allows non-javascript URLs: %s", async (el) => {
      const res = await lintHtml(wrapDoc(el));
      expect(res.valid).toBe(true);
    });
  });

  describe("coding-kit/no-unsafe-iframe-sandbox", () => {
    it.each([
      '<iframe src="https://example.com" title="Widget" sandbox="allow-scripts allow-same-origin"></iframe>',
      '<iframe src="https://example.com" title="Widget" sandbox="allow-scripts&#32;allow-same-origin"></iframe>',
      '<iframe src="https://example.com" title="Widget" sandbox="allow-scripts&#x09;allow-same-origin"></iframe>',
      '<iframe src="https://example.com" title="Widget" sandbox="allow-forms ALLOW-SAME-ORIGIN allow-scripts"></iframe>',
    ])("flags combined allow-scripts + allow-same-origin sandbox: %s", async (el) => {
      const res = await lintHtml(wrapDoc(el));
      expect(res.valid).toBe(false);
      expect(res.rules).toContain("coding-kit/no-unsafe-iframe-sandbox");
    });

    it.each([
      '<iframe src="https://example.com" title="Widget" sandbox="allow-scripts"></iframe>',
      '<iframe src="https://example.com" title="Widget" sandbox="allow-same-origin"></iframe>',
      '<iframe src="https://example.com" title="Widget" sandbox=""></iframe>',
      '<iframe src="https://example.com" title="Widget" sandbox></iframe>',
      '<iframe src="https://example.com" title="Widget"></iframe>',
    ])("allows safe iframe sandbox attributes: %s", async (el) => {
      const res = await lintHtml(wrapDoc(el));
      expect(res.valid).toBe(true);
    });
  });

  it("splits token lists on ASCII whitespace only, as browsers do", async () => {
    const res = await lintHtml(
      wrapDoc(
        '<iframe src="https://example.com" title="Widget" sandbox="allow-scripts&nbsp;allow-same-origin"></iframe><a href="https://example.com" target="_blank" rel="external&nbsp;opener">External</a>',
      ),
    );
    expect(res.rules).not.toContain("coding-kit/no-unsafe-iframe-sandbox");
    expect(res.rules).not.toContain("coding-kit/no-target-blank-opener");
  });

  it("integrates with inline disable directives, no-unused-disable, and contextual documentation", async () => {
    const validator = new HtmlValidate(htmlValidateConfig({ mode: "fragment" }));

    const disabledNext = await validator.validateString(
      '<!-- html-validate-disable-next coding-kit/no-positive-tabindex -- focus order override --><button type="button" tabindex="2">Go</button>',
    );
    expect(disabledNext.valid).toBe(true);

    const disabledBlock = await validator.validateString(
      '<div><!-- html-validate-disable-block coding-kit/no-javascript-url -- legacy link --><a href="javascript:void(0)">Legacy</a></div>',
    );
    expect(disabledBlock.valid).toBe(true);

    const toggleDisable = await validator.validateString(
      '<!-- html-validate-disable coding-kit/no-positive-tabindex -- legacy --><button type="button" tabindex="2">A</button><!-- html-validate-enable coding-kit/no-positive-tabindex --><button type="button" tabindex="3">B</button>',
    );
    expect(toggleDisable.valid).toBe(false);
    expect(toggleDisable.results.flatMap((r) => r.messages.map((m) => m.ruleId))).toEqual([
      "coding-kit/no-positive-tabindex",
    ]);

    const reEnableOffRule = new HtmlValidate(
      htmlValidateConfig({
        mode: "fragment",
        exceptions: [{ rule: "coding-kit/no-positive-tabindex", reason: "Disabled globally except one strict block." }],
      }),
    );
    const enabledInline = await reEnableOffRule.validateString(
      '<!-- html-validate-enable coding-kit/no-positive-tabindex --><button type="button" tabindex="4">Strict</button>',
    );
    expect(enabledInline.valid).toBe(false);
    expect(enabledInline.results.flatMap((r) => r.messages.map((m) => m.ruleId))).toEqual([
      "coding-kit/no-positive-tabindex",
    ]);

    const staleDisable = await validator.validateString(
      '<!-- html-validate-disable-next coding-kit/no-positive-tabindex -- stale --><button type="button" tabindex="0">Clean</button>',
    );
    expect(staleDisable.valid).toBe(false);
    expect(staleDisable.results.flatMap((r) => r.messages.map((m) => m.ruleId))).toContain("no-unused-disable");

    for (const ruleId of [
      "coding-kit/no-zoom-lock",
      "coding-kit/no-positive-tabindex",
      "coding-kit/no-target-blank-opener",
      "coding-kit/no-javascript-url",
      "coding-kit/no-unsafe-iframe-sandbox",
    ]) {
      const doc = await validator.getContextualDocumentation({ ruleId });
      expect(doc?.description, ruleId).toBeTruthy();
    }
  });

  it("loads inline coding-kit plugin and file-scoped exceptions through the real html-validate CLI", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "coding-kit-hv-cli-"));
    try {
      const entryUrl = pathToFileURL(path.resolve(import.meta.dirname, "../src/html-validate/index.ts")).href;
      fs.writeFileSync(
        path.join(tmp, ".htmlvalidate.mjs"),
        [
          `import { htmlValidateConfig } from ${JSON.stringify(entryUrl)};`,
          "export default htmlValidateConfig({",
          '  mode: "fragment",',
          "  exceptions: [",
          '    { rule: "coding-kit/no-positive-tabindex", files: ["legacy/*.html"], reason: "Legacy embed manages its own focus order." },',
          "  ],",
          "});",
          "",
        ].join("\n"),
      );
      fs.mkdirSync(path.join(tmp, "legacy"));
      fs.writeFileSync(path.join(tmp, "legacy", "ok.html"), '<button type="button" tabindex="2">Legacy</button>\n');
      fs.writeFileSync(path.join(tmp, "bad.html"), '<button type="button" tabindex="2">Bad</button>\n');

      const bin = path.resolve(import.meta.dirname, "../node_modules/.bin/html-validate");
      execFileSync(bin, ["legacy/ok.html"], { cwd: tmp, encoding: "utf8" });

      let cliOut = "";
      try {
        execFileSync(bin, ["bad.html"], { cwd: tmp, encoding: "utf8" });
      } catch (err: unknown) {
        const e = err as { stdout?: string; stderr?: string };
        cliOut = `${e.stdout ?? ""}\n${e.stderr ?? ""}`;
      }
      expect(cliOut).toContain("coding-kit/no-positive-tabindex");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
