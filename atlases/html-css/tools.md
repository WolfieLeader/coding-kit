# Tools

Every tool in scope: what it checks, how it ships, its rules, its output, and how a finding is suppressed. Snapshot basis and method: [README.md](README.md).

How the columns were read:

- Version and date: the npm `latest` dist-tag and its publish time from `registry.npmjs.org`, read 2026-12-13. Python tools: PyPI. Go tools: GitHub releases.
- Provenance: whether the npm `latest` version carries `dist.attestations` (npm provenance). "no" means the field is absent.
- Weekly downloads: `api.npmjs.org/downloads/point/2026-12-06:2026-12-12/<package>`.
- Rule counts: counted in source at the pinned commit linked in each section, unless the section says otherwise.
- "Refuse suppressions" means a documented switch that ignores or reports inline disable comments.

## Contents

- [Summary](#summary)
- [HTML and templates](#html-and-templates)
- [CSS](#css)
- [Tailwind CSS v4](#tailwind-css-v4)
- [CSS modules](#css-modules)
- [Accessibility](#accessibility)
- [Browser compatibility](#browser-compatibility)
- [Suppression and refusal](#suppression-and-refusal)
- [Overlap: one finding, several tools](#overlap-one-finding-several-tools)
- [Rule lists](#rule-lists)
- [Not verified](#not-verified)

## Summary

| Tool | Area | Version (date) | License | npm provenance | Weekly downloads | Rules | Machine output |
| --- | --- | --- | --- | --- | ---: | ---: | --- |
| html-validate | HTML | 11.29.0 (2026-12-13) | MIT | yes | 1,042,470 | 101 | json, checkstyle |
| Nu Html Checker (`vnu-jar`) | HTML | 26.12.12 (2026-12-12) | MIT | yes | 223,754 | none (no rule IDs) | json, xml, gnu |
| HTMLHint | HTML | 1.9.2 (2026-03-05) | MIT | no | 336,758 | 44 | json, sarif, checkstyle, junit |
| markuplint | HTML, JSX, Vue, Svelte, templates | 5.9.0 (2026-12-07) | MIT | yes | 95,773 | 115 | JSON, GitHub |
| `@html-eslint/eslint-plugin` | HTML via ESLint | 0.70.0 (2026-12-13) | MIT | no | 428,704 | 65 | ESLint formatters |
| Biome | HTML, CSS, JS | 2.6.11 (2026-12-12) | MIT OR Apache-2.0 | yes | 32,287,091 | HTML 141, CSS 53 | json, sarif, github, gitlab, junit, checkstyle, rdjson |
| oxlint | JS, TS, JSX | 1.97.0 (2026-12-07) | MIT | yes | 60,350,789 | no HTML or CSS rules | (not read) |
| Prettier | formatter | 3.10.2 (2026-12-03) | MIT | no | 207,438,866 | n/a | n/a |
| djLint | HTML templates (Python) | 1.54.8 (PyPI, 2026-12-08) | GPL-3.0-or-later | n/a | n/a | 65 | sarif, GitHub |
| stylelint | CSS, SCSS | 18.2.0 (2026-12-02) | MIT | yes | 15,876,277 | 153 | json, tap, unix, github (deprecated) |
| `@eslint/css` | CSS via ESLint | 2.0.1 (2026-10-15) | Apache-2.0 | yes | 932,193 | 15 | ESLint formatters |
| Lightning CSS | CSS parser, transformer, minifier | 1.33.0 (2026-07-20) | MPL-2.0 | no | 276,827,111 | none | n/a |
| axe-core | accessibility engine | 4.14.1 (2026-11-16) | MPL-2.0 | yes | 127,803,871 | 105 | JSON results object |
| Pa11y | accessibility runner | 10.0.0 (2026-08-28) | LGPL-3.0-only | yes | 294,148 | from runner | json, csv, tsv, html |
| Lighthouse | audits | 13.8.0 (2026-12-09) | Apache-2.0 | yes | 9,076,066 | 77 accessibility audit refs | json, html |
| Lighthouse CI (`@lhci/cli`) | audit assertions | 0.17.0 (2026-12-09) | Apache-2.0 | yes | 3,096,779 | asserts on audits | (not read) |
| IBM `accessibility-checker` | accessibility engine | 4.0.36 (2026-12-11) | Apache-2.0 | yes | 37,363 | policy-based | json, csv, xlsx, html |
| `eslint-plugin-jsx-a11y` | JSX accessibility | 6.10.2 (2024-10-26) | MIT | no | 66,029,611 | 39 | ESLint formatters |
| browserslist | target queries | 4.29.6 (2026-11-16) | MIT | yes | 297,039,469 | n/a | n/a |
| `web-features` | Baseline data | 3.50.0 (2026-12-10) | Apache-2.0 | no | 1,986,593 | 1,242 features | n/a |
| `eslint-plugin-compat` | JS API support | 7.0.2 (2026-04-29) | MIT | yes | 1,970,026 | 1 | ESLint formatters |
| doiuse | CSS support | 6.0.6 (2025-12-13) | MIT | no | 890,207 | n/a | json |
| `stylelint-plugin-use-baseline` | CSS Baseline | 1.5.0 (2026-11-24) | MIT | yes | 40,902 | 1 | stylelint formatters |

## HTML and templates

### html-validate

- Source: GitLab `html-validate/html-validate`, tag v11.29.0 = commit [`1bc47af5`](https://gitlab.com/html-validate/html-validate/-/tree/1bc47af518ec8a89c8fe5f71fe8d5f5290283fb9). 64 GitLab stars.
- What it is. The project homepage, read 2026-12-13 (https://html-validate.org/): "Offline HTML5 validator" and "HTML-validate performs all validation locally, no markup leaves your machine".
- Rules: 101. That is 94 entries in [`src/rules/index.ts` L102-198](https://gitlab.com/html-validate/html-validate/-/blob/1bc47af518ec8a89c8fe5f71fe8d5f5290283fb9/src/rules/index.ts#L102-198), plus 7 `wcag/*` rules spread in through `...WCAG`: h30, h32, h36, h37, h63, h67, h71.
- Categories, from each rule's documentation page: a11y 29, style 20, syntax 16, content-model 14, document 9, deprecated 6, security 3, seo 1, none 3.
- Presets, in `src/config/presets/`:

  | Preset | Rules it sets |
  | --- | --- |
  | `recommended` | 84 at error, `deprecated-rule` at warn, `svg-focusable` off. |
  | `standard` | 35 at error, 1 at warn. |
  | `a11y` | 30 at error, 1 at warn, 1 off. |
  | `document` | 5 at error: `input-missing-label`, `heading-level`, `missing-doctype`, `no-missing-references`, `require-sri`. |
  | `browser` | Turns 7 rules off. |
  | `prettier` | Turns 3 rules off. |

  `recommended.ts` also sets `void: "off"`, for a rule no longer in the rule index ([L84](https://gitlab.com/html-validate/html-validate/-/blob/1bc47af518ec8a89c8fe5f71fe8d5f5290283fb9/src/config/presets/recommended.ts#L84)).
- Rules outside `recommended` (15): `allowed-links`, `attr-pattern`, `class-pattern`, `deprecated-class`, `heading-level`, `id-pattern`, `input-missing-label`, `missing-doctype`, `name-pattern`, `no-missing-references`, `no-style-tag`, `no-unknown-attributes`, `no-unknown-elements`, `require-csp-nonce`, `require-sri`.
- Formatters: checkstyle, codeframe, json, stylish, text ([`docs/usage/cli.md` L55-66](https://gitlab.com/html-validate/html-validate/-/blob/1bc47af518ec8a89c8fe5f71fe8d5f5290283fb9/docs/usage/cli.md#L55-66)). No SARIF formatter is listed.
- Inline syntax: `<!-- html-validate-ACTION OPTIONS -- COMMENT -->`; "Comment is optional but encouraged." Actions are `enable`, `disable`, `disable-block` and `disable-next`. Brackets around the directive were required before 10.7.0 ([`docs/usage/inline-config.md` L13-29](https://gitlab.com/html-validate/html-validate/-/blob/1bc47af518ec8a89c8fe5f71fe8d5f5290283fb9/docs/usage/inline-config.md#L13-29)).
- Refusing suppressions: no configuration switch turns directives off. The rule `no-unused-disable` reports directives that suppress nothing.
- HTMX: `no-unknown-attributes` skips `[/^:/, /^@/, /^ng-/i, /^v-/i, /^x-/i, /^\[/, /^#/]` ([`src/rules/no-unknown-attributes.ts` L18](https://gitlab.com/html-validate/html-validate/-/blob/1bc47af518ec8a89c8fe5f71fe8d5f5290283fb9/src/rules/no-unknown-attributes.ts#L18)). `hx-*` is not in the list. The rule was added in 10.17.0, is not in any preset, and is marked experimental.
- Templates and frameworks: transformers `html-validate-vue`, `html-validate-angular` and `html-validate-markdown`. `html-validate-handlebars` exists on npm.
- Distribution: npm only, with provenance. No standalone binary.
- Full rule table: [html-validate rules](#html-validate-rules).

### Nu Html Checker (vnu)

- Source: [`validator/validator`](https://github.com/validator/validator/tree/de736b988a7bf8e7dcbc9931d7d24f766b104879) at the default branch on 2026-12-13. 2,018 stars. npm package `vnu-jar` 26.12.12.
- Distribution ([README L40-47](https://github.com/validator/validator/blob/de736b988a7bf8e7dcbc9931d7d24f766b104879/README.md#L40-L47)): "pre-compiled Linux, Windows, and macOS binaries that include an embedded Java runtime"; "`vnu.jar` and `vnu.war` files require you to have Java 17 or above installed". There is also a Docker image, `ghcr.io/validator/validator`.
- Releases: the GitHub release named `latest` was rebuilt on 2026-12-12. It carries the jar, the war and Linux, macOS and Windows zips, each with `.asc`, `.md5` and `.sha1` files. The last numbered GitHub release is 20.6.30.
- Output: `--format gnu|xml|json|text` ([`docs/vnu.1.md` L109-117](https://github.com/validator/validator/blob/de736b988a7bf8e7dcbc9931d7d24f766b104879/docs/vnu.1.md#L109-L117)).
  - A JSON message has `type` plus optional `subtype`, `message`, `extract`, `offset`, `url`, line and column fields ([wiki "Output » JSON"](https://github.com/validator/validator/wiki/Output-%C2%BB-JSON)).
  - No message carries a rule ID.
- Suppression: there is no inline comment. `--filterfile` and `--filterpattern` drop messages whose text matches a regular expression ([`docs/vnu.1.md` L87-107](https://github.com/validator/validator/blob/de736b988a7bf8e7dcbc9931d7d24f766b104879/docs/vnu.1.md#L87-L107)).
- Other flags: `--errors-only`, `--Werror`, `--also-check-css` and `--skip-non-html`.
- Offline: the jar, the binaries and the Docker image run locally. The W3C also hosts the checker as a public service.

### HTMLHint

- Source: [`htmlhint/HTMLHint` v1.9.2](https://github.com/htmlhint/HTMLHint/tree/2f60ba4c2e5a93feab8880cbc22d915b46954271). 3,328 stars.
- Rules: 44.
- Default ruleset: 10 rules ([`src/core/core.ts` L13-24](https://github.com/htmlhint/HTMLHint/blob/2f60ba4c2e5a93feab8880cbc22d915b46954271/src/core/core.ts#L13-L24)): `tagname-lowercase`, `attr-lowercase`, `attr-value-double-quotes`, `doctype-first`, `tag-pair`, `spec-char-escape`, `id-unique`, `src-not-empty`, `attr-no-duplication`, `title-require`.
- Inline syntax:
  - `<!-- htmlhint alt-require:true-->` sets a rule (L40).
  - `<!-- htmlhint-disable -->`, `<!-- htmlhint-enable -->` and `-next-line` take an optional rule list (L85-86).
- Formatters (`src/cli/formatters`): checkstyle, compact, default, html, json, junit, markdown, sarif, unix.
- Distribution: npm, without provenance.

### markuplint

- Source: [`markuplint/markuplint` v5.9.0](https://github.com/markuplint/markuplint/tree/f19512ecf1650a9f6162703f4fe3f4a05193e27a). 634 stars.
- Rules: 115 rule directories in `packages/@markuplint/rules/src`.
- Presets: `a11y`, `code-styles`, `compat`, `html-standard`, `performance`, `rdfa`, `recommended`, `recommended-react`, `recommended-static-html`, `recommended-svelte`, `recommended-vue`, `security`.
- Parsers: alpine, astro, ejs, erb, jsx, liquid, mustache, nunjucks, php, pug, smarty, svelte, vue.
- Output: `--format` takes "JSON", "Simple", "GitHub" or "Standard" ([`packages/markuplint/README.md` L79](https://github.com/markuplint/markuplint/blob/f19512ecf1650a9f6162703f4fe3f4a05193e27a/packages/markuplint/README.md#L79)).
- Suppression: there is no inline disable comment; a GitHub code search for `markuplint-disable` returned 0 results.
  - Rules are scoped by selector through `nodeRules`, `childNodeRules` and `overrides`.
  - `--suppress` ("[Experimental]") writes a bulk suppressions file ([README L97](https://github.com/markuplint/markuplint/blob/f19512ecf1650a9f6162703f4fe3f4a05193e27a/packages/markuplint/README.md#L97)).
- HTMX: `@markuplint/htmx-spec` defines 34 global `hx-*` attributes, from `hx-get` to `hx-validate`, plus `hx-on` directive patterns ([`packages/@markuplint/htmx-spec/src/index.ts` L68-267](https://github.com/markuplint/markuplint/blob/f19512ecf1650a9f6162703f4fe3f4a05193e27a/packages/@markuplint/htmx-spec/src/index.ts#L68-L267)).

### @html-eslint

- Source: [`yeonjuan/html-eslint` v0.70.0](https://github.com/yeonjuan/html-eslint/tree/6f30d77bad3820ecef727e33589734e22c3a1823). 276 stars.
- Rules: 65. They include `use-baseline`, `require-explicit-size`, `require-img-alt`, `no-inline-styles`, `no-non-scalable-viewport`, `no-skip-heading-levels`, `require-input-label` and `require-lang`.
- Output and suppression: ESLint's own (see [ESLint](#eslint-shared-by-the-eslint-plugins)).

### Biome (HTML)

- Source: [`biomejs/biome` @biomejs/biome@2.6.11](https://github.com/biomejs/biome/tree/522d2c6b2754ca231033724e250a231de2c1bd87). 26,441 stars.
- Distribution: npm with provenance. The GitHub release carries 8 standalone binaries and no checksum files.
- Status: the configuration schema, at [`packages/@biomejs/biome/configuration_schema.json` L2617](https://github.com/biomejs/biome/blob/522d2c6b2754ca231033724e250a231de2c1bd87/packages/@biomejs/biome/configuration_schema.json#L2617), says "Full HTML support and the HTML formatter are experimental".
  - `html.experimentalFullSupportEnabled` defaults to false.
  - The HTML formatter is "experimental and disabled by default" (L2668).
- Rules: 141 rule files under `crates/biome_html_analyze/src/lint/`, by group: a11y 37, correctness 17, nursery 77, performance 2, security 2, style 5, suspicious 1.
  - The nursery group includes 11 Tailwind rules, for example `noTailwindConflictingClasses` (2.6.9) and `useTailwindSortedClasses` (2.5.0).
  - Nursery rules are off until enabled: "On stable releases, you must enable them explicitly, even if they are marked as recommended" ([Linter guide, Nursery](https://biomejs.dev/guides/linter/#nursery), read 2026-12-13).
- Biome v2.4 blog, Feb 10, 2026: "Biome 2.4 introduces 15 comprehensive accessibility-focused lint rules for HTML" (https://biomejs.dev/blog/biome-v2-4/).
- Reporters ([CLI reference](https://biomejs.dev/reference/cli/#--reporterformat)): default, concise, summary, json, json-pretty, github, gitlab, junit, checkstyle, rdjson, sarif.
- Suppression ([Suppressions guide](https://biomejs.dev/guides/suppressions/)): `// biome-ignore lint/<group>/<rule>: <reason>`. The reason "is required". `biome-ignore-all` covers a file; `biome-ignore-start` and `biome-ignore-end` cover a range. Biome reports suppressions that suppress nothing.
- Full rule list: [Biome HTML rules](#biome-html-rules).

### oxc (oxlint, oxfmt)

- oxlint 1.97.0 ([`oxc-project/oxc` oxlint_v1.97.0](https://github.com/oxc-project/oxc/tree/574b02ecbd6084c438b4b07d73afa7cae43c514c/crates/oxc_linter/src/rules)).
  - Rule directories are eslint, import, jest, jsdoc, jsx_a11y, nextjs, node, oxc, promise, react, react_perf, typescript, unicorn, vitest and vue. None lints HTML or CSS files.
  - `jsx_a11y` has 36 rules.
- oxfmt, from the language-support page (https://oxc.rs/docs/guide/usage/formatter/language-support, read 2026-12-13):
  - Native formatting covers CSS/SCSS/Less (`.css`, `.scss`, `.less`, `.pcss`, `.postcss`), HTML, Vue and Angular `.component.html`.
  - Svelte, Astro, MDX, Handlebars and MJML "require Node.js and are only available with the `oxfmt` npm package. The standalone binary from GitHub Releases skips these files."
- Tailwind class sorting in oxfmt: `sortTailwindcss`, described as based on `prettier-plugin-tailwindcss`. It is off by default.

### Prettier

- 3.10.2 ([`prettier/prettier`](https://github.com/prettier/prettier/tree/8a71c996df67a1d16d0471c5c0c94f70fb55fdc6)). It formats HTML, CSS, SCSS, Less, Vue and Angular templates.
- Ignore comments ([`docs/ignore.md` L94-116](https://github.com/prettier/prettier/blob/8a71c996df67a1d16d0471c5c0c94f70fb55fdc6/docs/ignore.md#L94-L116)): `<!-- prettier-ignore -->` and `<!-- prettier-ignore-attribute -->` in HTML, and `/* prettier-ignore */` in CSS.

### Template linters

- **djLint 1.54.8** (PyPI, 2026-12-08). Source: [`djlint/djLint`](https://github.com/djlint/djLint/blob/bc48d0c079c4355040aa3bd38b1a2de55114a973/src/djlint/rules.yaml). 969 stars.
  - Rules: 65 in `src/djlint/rules.yaml`: H 44, T 15, D 4, J 2.
  - 59 are on by default; 6 are off: `T003`, `H006`, `H017`, `H018`, `T028`, `D059`.
  - Profiles: html, django, jinja, nunjucks, handlebars, liquid, golang, angular, tera, askama, mako, all.
  - Output flags: `--sarif`, `--github-output`, `--statistics`, `--linter-output-format`.
  - Ignore comments ([djlint.com, ignoring code](https://djlint.com/docs/ignoring-code/)): `{# djlint:off H025 #}`, `<!-- djlint:off -->` and `{{/* djlint:off */}}`.
  - Full table: [djLint rules](#djlint-rules).
- **curlylint** 0.13.1 (PyPI, 2022-03-30), for Jinja and Django templates. The [repository](https://github.com/thibaudcolas/curlylint) was last pushed on 2024-01-28.
- **j2lint** 1.3.0, Jinja2, from [`aristanetworks/j2lint`](https://github.com/aristanetworks/j2lint) (110 stars).
- **djhtml** 3.0.11: an indenter for Django, Jinja and similar templates.
- **templ** v0.3.1118 ([release](https://github.com/a-h/templ/releases/tag/v0.3.1118); [CLI docs](https://templ.guide/developer-tools/cli/)).
  - Commands: `generate`, `fmt` (with `-fail`), `lsp`, `info` and `version`. There is no lint command.
  - Release assets include `checksums.txt` and sigstore signatures.
- **templatecheck** ([`jba/templatecheck`](https://github.com/jba/templatecheck/tree/d07f74e8704e3e440b9afe01a59e4d4d52427007)): type-checks Go `text/template` and `html/template` files against Go types. Last pushed 2024-10-24.
- **ERB, Ember and Angular templates**: `erb_lint` (Ruby gem), `ember-template-lint` 7.9.4 and `@angular-eslint/eslint-plugin-template` 22.8.0. Their rules were not counted.

### HTMX checks

- htmx `latest` on npm is 2.0.11 (2026-09-22, 0BSD); the `next` dist-tag is 4.0.2.
- Attribute prefix. The htmx docs at v2.0.11 ([`www/content/docs.md` L99-102](https://github.com/bigskysoftware/htmx/blob/fa978b24e75fb03c137bf2cdae4fef0e711cf8a1/www/content/docs.md#L99-L102)): "if you prefer, you can use the [`data-`] prefix when using htmx". With `data-hx-*`, attributes pass HTML validators that reject unknown attributes.
- Which tools know `hx-*` attributes:
  - markuplint: `@markuplint/htmx-spec`, 34 attributes (above).
  - html-validate: `no-unknown-attributes` does not skip `hx-*`; the rule is off in every preset.
  - vnu: reports unknown attributes; filters are regular expressions on message text.
- JSX typings: `typed-htmx` 0.3.1 (2024-05-14) and `jsx-htmx` 4.0.100 (2026-09-05, AGPL-3.0-only) add `hx-*` attribute types for JSX.
- No dedicated HTMX linter package was found on npm or PyPI.

## CSS

### stylelint

- Source: [`stylelint/stylelint` 18.2.0](https://github.com/stylelint/stylelint/tree/e60149251e9cc353eda4ddf840b3ed6020cba80b). 11,576 stars.
- Rules: 153 in [`lib/rules/index.mjs` L22-176](https://github.com/stylelint/stylelint/blob/e60149251e9cc353eda4ddf840b3ed6020cba80b/lib/rules/index.mjs#L22-L176). Full list: [stylelint rules](#stylelint-rules).
  - Logical-property rules: `property-layout-mappings`, `unit-layout-mappings`, `value-keyword-layout-mappings`.
  - There is no Baseline rule in core.
- Shared configs:
  - [`stylelint-config-recommended` 19.1.0](https://github.com/stylelint/stylelint-config-recommended/blob/ccab36ef55ab390d3802c7082d33a87281876ceb/index.js): 46 rules.
  - [`stylelint-config-standard` 41.1.0](https://github.com/stylelint/stylelint-config-standard/blob/1e033d4213315b67b29ae6ab313d82e48397b415/index.js): extends `recommended` and adds 40 rules, 86 in total.
    - `selector-class-pattern` and `selector-id-pattern` require kebab-case ([L106-117](https://github.com/stylelint/stylelint-config-standard/blob/1e033d4213315b67b29ae6ab313d82e48397b415/index.js#L106-L117)).
  - Neither config enables `declaration-no-important`, `selector-max-id` or any `*-layout-mappings` rule.
- Formatters: compact, github ("DEPRECATED"), json, string, tap, unix, verbose ([`docs/user-guide/options.md` L92-108](https://github.com/stylelint/stylelint/blob/e60149251e9cc353eda4ddf840b3ed6020cba80b/docs/user-guide/options.md#L92-L108)). No SARIF formatter is listed.
- Inline syntax: `/* stylelint-disable foo -- Reason for disabling the foo rule. */` ([`docs/user-guide/ignore-code.md` L72-74](https://github.com/stylelint/stylelint/blob/e60149251e9cc353eda4ddf840b3ed6020cba80b/docs/user-guide/ignore-code.md#L72-L74)).
- Refusing suppressions, in [`options.md`](https://github.com/stylelint/stylelint/blob/e60149251e9cc353eda4ddf840b3ed6020cba80b/docs/user-guide/options.md):
  - `ignoreDisables` (`--ignore-disables`, L185) ignores `stylelint-disable` comments.
  - These options report disable comments: `reportDescriptionlessDisables` (L193), `reportInvalidScopeDisables` (L227), `reportNeedlessDisables` (L257) and `reportUnscopedDisables` (L289).
- Plugins seen in the survey: `stylelint-order`, `stylelint-scss`, `stylelint-declaration-strict-value`, `stylelint-config-recess-order`, `stylelint-config-clean-order`, `stylelint-config-html`, `stylelint-prettier` and `@double-great/stylelint-a11y`. Downloads are in the [npm table](#npm-figures-for-plugins-and-integrations).

### Biome (CSS)

- Rules: 53 rule files under `crates/biome_css_analyze/src/lint/`, by group: a11y 1, complexity 2, correctness 12, nursery 19, style 4, suspicious 15. Full list: [Biome CSS rules](#biome-css-rules).
  - `noImportantStyles` is in complexity.
  - `useLogicalProperties` is in nursery.
  - `useBaseline` is in suspicious. It was added in 2.4.7, is not in Biome's `recommended` set, and reports at Warning severity. Its sources are `@eslint/css` and `@html-eslint` `use-baseline`. Usage inside `@supports` is exempt ([`use_baseline.rs` L23-37, L228-233](https://github.com/biomejs/biome/blob/522d2c6b2754ca231033724e250a231de2c1bd87/crates/biome_css_analyze/src/lint/suspicious/use_baseline.rs#L23-L37)).
- Parser options ([schema L2016-2020](https://github.com/biomejs/biome/blob/522d2c6b2754ca231033724e250a231de2c1bd87/packages/@biomejs/biome/configuration_schema.json#L2016-L2020)):
  - `css.parser.cssModules` is on automatically for `.module.css`.
  - `css.parser.tailwindDirectives` "Enables parsing Tailwind CSS 4.0 directives"; it defaults to false.

### @eslint/css

- Source: [`eslint/css` css-v2.0.1](https://github.com/eslint/css/tree/c29255e6f9551360319c09470b406b03d2da31ca). 317 stars.
- Rules: 15 ([README L82-96](https://github.com/eslint/css/blob/c29255e6f9551360319c09470b406b03d2da31ca/README.md#L82-L96)).
  - In the `recommended` config: `use-baseline` and `no-important`.
  - Not in it: `prefer-logical-properties`, `relative-font-units`, `selector-complexity`, `use-layers`.
- Rename: web.dev, 2025-03-12 (updated 2025-03-26): "As of 0.6.0 release of ESLint The `require-baseline` rule name has changed to `use-baseline`."

### ESLint (shared by the ESLint plugins)

- ESLint 10.17.0.
- Built-in formatters: html, json-with-metadata, json, stylish ([docs](https://eslint.org/docs/latest/use/formatters/)).
- Inline config takes a `-- description` suffix.
- `linterOptions.noInlineConfig` turns inline config comments off.
- `reportUnusedDisableDirectives` defaults to "warn"; `reportUnusedInlineConfigs` defaults to "off".
- Bulk suppressions file: https://eslint.org/docs/latest/use/suppressions.

### Lightning CSS

- Source: [`parcel-bundler/lightningcss` v1.33.0](https://github.com/parcel-bundler/lightningcss/tree/c6a0c3cebf3395635e61075d2c81a96a710d4910). 7,751 stars.
- It parses, transforms and minifies CSS, and has no lint rules.
- `--error-recovery` turns parse errors into warnings ([`src/main.rs` L65](https://github.com/parcel-bundler/lightningcss/blob/c6a0c3cebf3395635e61075d2c81a96a710d4910/src/main.rs#L65), used at L149).
- `--browserslist` and `--targets` set the targets; `--css-modules` compiles CSS modules.
- `@tailwindcss/node` 4.3.5, used by Tailwind v4's build integrations, depends on `lightningcss` 1.33.0 (npm registry). A `lightningcss` dependency is therefore not by itself a lint step.

## Tailwind CSS v4

- `tailwindcss` 4.3.5 (2026-11-06, provenance, 200,326,979 weekly downloads). The v4 blog post (January 22, 2025) describes "CSS-first configuration".
- `prettier-plugin-tailwindcss` [0.8.1](https://www.npmjs.com/package/prettier-plugin-tailwindcss/v/0.8.1) (2026-07-15) sorts classes. For v4 it reads the stylesheet named in the `tailwindStylesheet` option.
- `eslint-plugin-tailwindcss` [4.4.0](https://www.npmjs.com/package/eslint-plugin-tailwindcss/v/4.4.0) (2026-08-21): 9 rules, "Made for Tailwind CSS v4". Tailwind v3 users stay on 3.x.
- `eslint-plugin-better-tailwindcss` [4.12.0](https://www.npmjs.com/package/eslint-plugin-better-tailwindcss/v/4.12.0) (2026-12-08): 15 rules, each marked for Tailwind 3 and 4. One is `enforce-logical-properties`.
- `eslint-plugin-tailwind-canonical-classes` 1.6.1 (2026-11-02).
- `@shadcn/lint` [0.2.5](https://www.npmjs.com/package/@shadcn/lint/v/0.2.5) (2026-11-02): "agent-first linter for Tailwind design systems". It works with Tailwind v4, ESLint and Oxlint.
- Biome: 11 nursery Tailwind rules in the HTML analyzer, plus the `tailwindDirectives` CSS parser option.
- oxfmt: `sortTailwindcss`, off by default.
- `tailwind-csstree` 0.4.4 adds Tailwind syntax to CSSTree, which `@eslint/css` uses as its parser. `stylelint-config-tailwindcss` is at 1.0.1.

## CSS modules

| Package | Version (date) | What it does |
| --- | --- | --- |
| `typed-css-modules` | 0.9.1 (2024-01-31) | Generates `.d.ts` files for class names. |
| `typescript-plugin-css-modules` | 5.3.1 (2026-11-23) | TypeScript language-service plugin. Editor only; `tsc` does not run it. |
| `happy-css-modules` | 5.0.2 (2026-07-02) | Generates `.d.ts` files plus declaration maps. |
| `@css-modules-kit/codegen`, `@css-modules-kit/ts-plugin` | 1.4.2 (2026-11-10) | Codegen CLI (`cmk`), a TypeScript plugin, and stylelint and ESLint plugins ([README](https://github.com/mizdra/css-modules-kit/blob/1dec592b930c6b65cf15169dc85cbabdd44ef64f/README.md)). |
| `eslint-plugin-css-modules` | 2.12.0 (2023-10-19) | Reports undefined and unused classes. |
| Biome | 2.6.11 | `css.parser.cssModules` parses `.module.css`. |
| Lightning CSS | 1.33.0 | `--css-modules` compiles CSS modules. |

The css-modules README defines the term: "A **CSS Module** is a CSS file where all class names and animation names are scoped locally by default." (https://github.com/css-modules/css-modules)

## Accessibility

### axe-core

- Source: [`dequelabs/axe-core` v4.14.1](https://github.com/dequelabs/axe-core/tree/c3f48c6357ceafa6677492091adbf89a72cad527). 8,017 stars.
- Rules: 105 JSON files in `lib/rules`.
  - Deprecated (5): `aria-roledescription`, `audio-caption`, `duplicate-id-active`, `duplicate-id`, `landmark-complementary-is-top-level`.
  - Experimental (6): `css-orientation-lock`, `focus-order-semantics`, `hidden-content`, `p-as-heading`, `table-fake-caption`, `td-has-header`.
  - 9 rules are off by default.
- Rules by level tag: wcag2a 62, wcag2aa 3, wcag2aaa 3, wcag21a 1, wcag21aa 3, wcag22aa 1, `best-practice` 30. Two (the duplicate-id rules) have no level tag. Full list: [axe rules by level](#axe-rules-by-level).
- Coverage claims ([README L19, L69](https://github.com/dequelabs/axe-core/blob/c3f48c6357ceafa6677492091adbf89a72cad527/README.md#L19)): "With axe-core, you can find **on average 57% of WCAG issues automatically**"; "It returns zero false positives (bugs notwithstanding)."
- Selection ([`doc/API.md`](https://github.com/dequelabs/axe-core/blob/c3f48c6357ceafa6677492091adbf89a72cad527/doc/API.md)):
  - Tags at L77-100.
  - `runOnly` by tag or rule at L425-537.
  - `rules: { id: { enabled: false } }` at L553.
- Output: a JSON results object with `violations`, `passes`, `incomplete` and `inapplicable`. Each entry carries the rule `id`, `impact`, `tags` and the matching nodes with their selectors.
- Integrations (all 4.14.1, [`dequelabs/axe-core-npm`](https://github.com/dequelabs/axe-core-npm/tree/722c21c130c574ad0aa52b27dc8eef12f03c89cd)):
  - `@axe-core/playwright` (30,749,202 weekly downloads). `AxeBuilder` offers `include`, `exclude`, `withRules`, `withTags` and `disableRules`.
  - `@axe-core/puppeteer`, `@axe-core/webdriverjs` and `@axe-core/cli`.
  - `@axe-core/react`: "This package does not support React 18 and above." ([README L9](https://github.com/dequelabs/axe-core-npm/blob/722c21c130c574ad0aa52b27dc8eef12f03c89cd/packages/react/README.md#L9))
- Test-runner wrappers:
  - `jest-axe` 11.0.0: "Color contrast checks do not work in JSDOM so are turned off in jest-axe." ([README](https://github.com/NickColley/jest-axe/blob/941a8e518166f6f18f382f58e0c71c6ce75a8b73/README.md))
  - `vitest-axe` 0.1.0 (2022-10-21) and `@chialab/vitest-axe` 0.19.3.
  - `cypress-axe` 1.7.0 and `axe-playwright` 2.2.2.
- Storybook `@storybook/addon-a11y` 11.0.5 runs axe per story. `parameters.a11y.test` takes `'off'`, `'todo'` or `'error'`; `'error'` makes a violation "a failing test in the Storybook UI and CLI/CI" ([docs](https://storybook.js.org/docs/writing-tests/accessibility-testing#test-behavior), read 2026-12-13).

### Pa11y and HTML_CodeSniffer

- `pa11y` 10.0.0 ([`pa11y/pa11y`](https://github.com/pa11y/pa11y/tree/920ad865270220336cee3186ff664aec8ddbc094)). License LGPL-3.0-only; it needs Node 22.13 or later.
  - Runners: `htmlcs` (the default) and `axe`.
  - Standards: WCAG2A, WCAG2AA, WCAG2AAA.
  - Reporters: cli, csv, html, json, tsv.
  - `--ignore` takes issue codes; `--threshold` sets how many issues are allowed.
- `pa11y-ci` 5.0.0 ([`pa11y/pa11y-ci`](https://github.com/pa11y/pa11y-ci/tree/b4e1316c78b92a8db44b743d5acad7bdfd52b9ca)) reads a `.pa11yci` file or a sitemap, and supports `--json` and `--threshold`.
- HTML_CodeSniffer, the default runner's engine ([`squizlabs/HTML_CodeSniffer`](https://github.com/squizlabs/HTML_CodeSniffer)): last push 2024-01-07; last npm release 2.5.1 (2020-04-13).

### Lighthouse and Lighthouse CI

- Lighthouse 13.8.0 ([`core/config/default-config.js` L479-591](https://github.com/GoogleChrome/lighthouse/blob/7c474882168a0a5aa7a7bd51294dc3f3a5ff383b/core/config/default-config.js#L479-L591)).
  - The accessibility category has 77 audit refs. Weights: 10 for 18 audits, 7 for 31, 3 for 5, 1 for 4, 0 for 19.
  - The category description (L37) says: "Automatic detection can only detect a subset of issues and does not guarantee the accessibility of your web app".
  - Scoring doc (https://developer.chrome.com/docs/lighthouse/accessibility/scoring): "The Lighthouse Accessibility score is a weighted average"; weights are based on "axe user impact assessments"; "Each accessibility audit is pass or fail."
- Lighthouse CI 0.17.0 ([`docs/configuration.md`](https://github.com/GoogleChrome/lighthouse-ci/blob/13c132defd4109f1c226154b94467f9fb0db6eca/docs/configuration.md#L703)).
  - Assertions follow "an eslint-style format of `level | [level, options]`". With no options, the defaults are `{"aggregationMethod": "optimistic", "minScore": 1}` (L703).
  - Presets (L825-827): `lighthouse:all`, `lighthouse:recommended`, `lighthouse:no-pwa`.

### IBM accessibility-checker

- `accessibility-checker` 4.0.36 ([`IBMa/equal-access` `accessibility-checker/src/README.md` L151-215](https://github.com/IBMa/equal-access/blob/0e8104c8ebdbfd7f909c2b7966bbfdeb292d2bfd/accessibility-checker/src/README.md#L151-L215)).
- Policies include `IBM_Accessibility` and `WCAG_2_1`.
- `failLevels` and `reportLevels` take `violation`, `potentialviolation`, `recommendation`, `potentialrecommendation` and `manual`.
- `outputFormat`: json, csv, xlsx, html, disable.

### Lint plugins for accessibility

| Package | Version (date) | Rules | Notes |
| --- | --- | ---: | --- |
| `eslint-plugin-jsx-a11y` | 6.10.2 (2024-10-26) | 39 | Last commit on the default branch: 2026-01-04. |
| `eslint-plugin-jsx-a11y-x` | 0.2.1 (2026-12-02) | not counted | A fork under `eslint-community`. |
| oxlint `jsx_a11y` | 1.97.0 | 36 | Native port. |
| Biome HTML a11y group | 2.6.11 | 37 | Plus `useControlLabel` and `noNonScalableViewport` in nursery. |
| `eslint-plugin-vuejs-accessibility` | 2.6.3 (2026-10-21) | not counted | Vue templates. |
| `eslint-plugin-lit-a11y` | 5.1.3 (2026-10-13) | not counted | Lit templates. |
| html-validate `a11y` category | 11.29.0 | 29 | Of which 7 are `wcag/*` technique rules. |
| `@double-great/stylelint-a11y` | 3.8.4 (2026-12-02) | not counted | stylelint plugin. |

## Browser compatibility

### browserslist

- 4.29.6 ([`browserslist/browserslist`](https://github.com/browserslist/browserslist/tree/786cd515d285bc41351f241a64422e924f87c4c9)); data from `caniuse-lite` 1.0.30001833 (CC-BY-4.0).
- `defaults` is "`> 0.5%, last 2 versions, Firefox ESR, not dead`" ([README L212-213](https://github.com/browserslist/browserslist/blob/786cd515d285bc41351f241a64422e924f87c4c9/README.md#L212-L213)).
- Baseline queries ([README L228-233](https://github.com/browserslist/browserslist/blob/786cd515d285bc41351f241a64422e924f87c4c9/README.md#L228-L233)):
  - `baseline widely available`
  - `baseline newly available`
  - `baseline widely available on YYYY-MM-DD`
  - `baseline 2022` (any year)
  - `… with downstream`
- The Baseline queries were added in 4.26.0 ([CHANGELOG L100-102](https://github.com/browserslist/browserslist/blob/786cd515d285bc41351f241a64422e924f87c4c9/CHANGELOG.md#L100-L102)), released 2025-09-12.
- Old-data warning: browserslist warns when its data is 6 months old or more. `BROWSERSLIST_IGNORE_OLD_DATA` silences the warning ([`node.js` L500-524](https://github.com/browserslist/browserslist/blob/786cd515d285bc41351f241a64422e924f87c4c9/node.js#L500-L524)).

### Baseline data

- `web-features` 3.50.0 ([npm](https://www.npmjs.com/package/web-features/v/3.50.0); tag commit [`c9491cf6`](https://github.com/web-platform-dx/web-features/tree/c9491cf6789188dcf4432a77a8d8503cf88b0a23)). Counted from the package's `data.json`:
  - 1,242 features, plus 10 entries of kind `moved` and 2 of kind `split`; 107 groups.
  - `status.baseline`: `high` (widely available) 661, `low` (newly available) 129, `false` 452. 59 features are marked discouraged.
  - By the prefix of their `compat_features` keys (a feature can count in several areas):

    | Area | Features | high | low | false |
    | --- | ---: | ---: | ---: | ---: |
    | css | 467 | 262 | 56 | 149 |
    | html | 221 | 137 | 15 | 69 |
    | api | 563 | not split | | |
    | javascript | 130 | not split | | |

- Definitions:
  - web.dev/baseline: "**Widely available:** 30 months have passed since the newly interoperable date."
  - MDN glossary (modified 2026-08-27): "Features listed as **widely available** have a consistent history of support in each of the Baseline browsers for at least 2.5 years."
- Other packages:
  - `baseline-browser-mapping` 2.11.44 maps Baseline to browser versions; browserslist uses it.
  - `compute-baseline` 0.5.0.
  - `@mdn/browser-compat-data` 8.1.13 (CC0-1.0) is the source data.

### Lint rules for compatibility

| Tool | Version | Data | Target setting | Notes |
| --- | --- | --- | --- | --- |
| Biome `useBaseline` | 2.4.7 and later | web-features | rule options | CSS. Suspicious group, not in `recommended`. |
| `@eslint/css` `use-baseline` | 2.0.1 | web-features | `available`: "widely", "newly" or a year | In `recommended`. |
| `@html-eslint` `use-baseline` | 0.70.0 | web-features | same pattern | HTML elements and attributes. |
| `stylelint-plugin-use-baseline` | [1.5.0](https://github.com/ryo-manba/stylelint-plugin-use-baseline/tree/ff54f7b26f7383af01d1d915454ea56e250228d0) | web-features | `available`: "widely", "newly" or YYYY | 42 stars. |
| `eslint-plugin-baseline-js` | [0.7.7](https://github.com/3ru/eslint-plugin-baseline-js/tree/1bb8308055fd434024347fa9eddd41d64c481e45) | web-features | Baseline level | JS syntax checks are delegated to `eslint-plugin-es-x`. |
| `eslint-plugin-compat` | [7.0.2](https://github.com/amilajack/eslint-plugin-compat/tree/1f73ad75b52867ef370385010c9836d61c4e36ec) | MDN browser-compat-data, caniuse | browserslist | `settings.polyfills` lists polyfilled APIs. Last push 2026-07-23. |
| doiuse | [6.0.6](https://github.com/anandthakker/doiuse/tree/6e1f2e0eaa1c69b774a0c5d5f061b7c019b85f12) | caniuse | browserslist | CSS; `--json` output; ignore list. Last push 2026-03-10. |
| `stylelint-no-unsupported-browser-features` | [8.1.2](https://github.com/RJWadley/stylelint-no-unsupported-browser-features/tree/5e45d7604bb14c79b187e14b5238f8fcf15b6b69) | doiuse | browserslist | `ignorePartialSupport` option. |

## Suppression and refusal

| Tool | Inline syntax | Reason field | Switch that ignores or reports suppressions |
| --- | --- | --- | --- |
| html-validate | `<!-- html-validate-disable-next rule -- reason -->` | optional ("encouraged") | `no-unused-disable` rule reports unused ones; no ignore switch |
| vnu | none | n/a | n/a (filters are regex on message text) |
| HTMLHint | `<!-- htmlhint-disable-next-line rule -->` | none | none found |
| markuplint | none | n/a | n/a (config scoping, experimental bulk file) |
| djLint | `<!-- djlint:off H025 -->` and template-comment forms | none | none found |
| Biome | `biome-ignore lint/<group>/<rule>: <reason>` | required | unused suppressions are reported |
| stylelint | `/* stylelint-disable rule -- reason */` | optional | `--ignore-disables`; `reportDescriptionlessDisables`, `reportNeedlessDisables`, `reportInvalidScopeDisables`, `reportUnscopedDisables` |
| ESLint plugins (`@html-eslint`, `@eslint/css`, jsx-a11y, compat) | `/* eslint-disable rule -- reason */` | optional | `linterOptions.noInlineConfig`; `reportUnusedDisableDirectives` (default "warn") |
| Prettier, oxfmt | `prettier-ignore` comments | none | none found |
| axe-core | none in markup; `rules`, `runOnly`, `exclude` in the test | n/a | n/a |
| Pa11y | `--ignore` codes, `hideElements` | n/a | n/a |
| Lighthouse CI | assertion level `off` per audit | n/a | n/a |

## Overlap: one finding, several tools

Rule IDs at the versions above. "—" means no rule with that purpose was found in the tool's rule list.

| Finding | axe-core (also Lighthouse) | html-validate | HTMLHint | Biome HTML | jsx-a11y / oxlint | @html-eslint | djLint |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Image alt text | `image-alt` | `wcag/h37` | `alt-require` | `useAltText` | `alt-text` | `require-img-alt` | `H013` |
| Form control label | `label` | `input-missing-label` | `input-requires-label` | `noLabelWithoutControl`, nursery `useControlLabel` | `label-has-associated-control` | `require-input-label` | — |
| Link text | `link-name` | `wcag/h30` | — | `useAnchorContent` | `anchor-has-content` | — | — |
| Button name or type | `button-name` | `text-content`, `no-implicit-button-type` | `button-type-require` (type) | `useButtonType` (type) | — | `require-button-type` | `H043` (type) |
| `html` `lang` | `html-has-lang`, `html-lang-valid` | `element-required-attributes` | `html-lang-require` | `useHtmlLang`, `useValidLang` | `html-has-lang`, `lang` | `require-lang` | `H005`, `H055` |
| Headings | `heading-order`, `empty-heading`, `page-has-heading-one` | `heading-level`, `empty-heading` | `h1-require` | `useHeadingContent` | `heading-has-content` | `no-skip-heading-levels`, `no-empty-headings` | — |
| Duplicate `id` | `duplicate-id` (deprecated), `duplicate-id-aria` | `no-dup-id` | `id-unique` | — | — | `no-duplicate-id` | `H053` |
| Valid ARIA role | `aria-roles` | `no-abstract-role` | — | `useValidAriaRole` | `aria-role` | `no-invalid-role` | `H051` |
| Valid ARIA attributes | `aria-valid-attr`, `aria-valid-attr-value` | `aria-allowed-attr`, `no-unknown-attributes` | — | `useValidAriaProps`, `useValidAriaValues` | `aria-props`, `aria-proptypes` | — | `H048` |
| Positive `tabindex` | `tabindex` | — | — | `noPositiveTabindex` | `tabindex-no-positive` | `no-positive-tabindex` | `H046` |
| `autofocus` | — | — | — | `noAutofocus` | `no-autofocus` | — | — |
| Color contrast | `color-contrast` | — | — | — | — | — | — |
| Landmarks | `region`, `landmark-one-main` | `unique-landmark`, `no-multiple-main` | `main-require` | — | — | — | — |
| Document title | `document-title` | `empty-title`, `long-title` | `title-require` | — | — | `require-title` | `H016` |
| `iframe` title | `frame-title` | `element-required-attributes` | `frame-title-require` | `useIframeTitle` | `iframe-has-title` | `require-frame-title` | `H045` |
| `autocomplete` value | `autocomplete-valid` | `valid-autocomplete` | — | `useValidAutocomplete` | `autocomplete-valid` | — | — |
| Table header scope | `scope-attr-valid`, `th-has-data-cells` | `wcag/h63` | — | `noHeaderScope` | `scope` | — | — |
| `accesskey` | `accesskeys` | — | — | `noAccessKey` | `no-access-key` | `no-accesskey-attrs` | — |
| Zoom blocked by viewport | `meta-viewport` | — | `meta-viewport-require` (presence only) | nursery `noNonScalableViewport` | — | `no-non-scalable-viewport` | `H049` |
| Video captions | `video-caption` | — | — | `useMediaCaption` | `media-has-caption` | — | `H057` |

The same finding in CSS and in markup-level style checks:

| Finding | stylelint | Biome | `@eslint/css` | Other |
| --- | --- | --- | --- | --- |
| Inline `style` attribute | — | `noInlineStyles` (HTML style group, not in `recommended`) | — | html-validate `no-inline-style`, HTMLHint `inline-style-disabled`, `@html-eslint` `no-inline-styles`, djLint `H021` |
| `!important` | `declaration-no-important` | `noImportantStyles` | `no-important` | — |
| ID selectors | `selector-max-id`, `selector-id-pattern` | — | — | — |
| Physical instead of logical properties | `property-layout-mappings`, `unit-layout-mappings`, `value-keyword-layout-mappings` | nursery `useLogicalProperties` | `prefer-logical-properties` | `eslint-plugin-better-tailwindcss` `enforce-logical-properties` |
| Feature outside a Baseline target | `stylelint-plugin-use-baseline` | `useBaseline` | `use-baseline` | `@html-eslint` `use-baseline`, doiuse, `eslint-plugin-compat` |
| Image without `width` and `height` | — | — | — | `@html-eslint` `require-explicit-size`, djLint `H006` (off by default) |
| Generic font family missing | `font-family-no-missing-generic-family-keyword` | `useGenericFontNames` | `font-family-fallbacks` | — |

## npm figures for plugins and integrations

Weekly downloads, 2026-12-06 to 2026-12-12.

| Package | Version | Weekly downloads |
| --- | --- | ---: |
| `stylelint-config-standard` | 41.1.0 | 9,071,773 |
| `stylelint-config-recommended` | 19.1.0 | 11,346,357 |
| `stylelint-scss` | 7.5.0 | 7,096,458 |
| `stylelint-order` | 9.0.0 | 3,306,354 |
| `stylelint-declaration-strict-value` | 1.13.0 | 1,402,028 |
| `stylelint-prettier` | 5.1.0 | 1,083,444 |
| `stylelint-config-html` | 2.0.0 | 1,026,683 |
| `stylelint-config-recess-order` | 7.10.2 | 759,388 |
| `stylelint-no-unsupported-browser-features` | 8.1.2 | 572,307 |
| `stylelint-config-clean-order` | 10.0.0 | 206,170 |
| `stylelint-plugin-use-baseline` | 1.5.0 | 40,902 |
| `@double-great/stylelint-a11y` | 3.8.4 | 37,267 |
| `prettier-plugin-tailwindcss` | 0.8.1 | 15,010,633 |
| `eslint-plugin-better-tailwindcss` | 4.12.0 | 3,013,873 |
| `eslint-plugin-tailwindcss` | 4.4.0 | 2,700,632 |
| `@shadcn/lint` | 0.2.5 | 4,966,786 |
| `typescript-plugin-css-modules` | 5.3.1 | 1,062,053 |
| `typed-css-modules` | 0.9.1 | 444,878 |
| `eslint-plugin-css-modules` | 2.12.0 | 158,540 |
| `@axe-core/playwright` | 4.14.1 | 30,749,202 |
| `@storybook/addon-a11y` | 11.0.5 | 22,372,417 |
| `jest-axe` | 11.0.0 | 3,803,405 |
| `vitest-axe` | 0.1.0 | 2,656,408 |
| `axe-playwright` | 2.2.2 | 1,080,525 |
| `@axe-core/react` | 4.14.1 | 1,080,215 |
| `cypress-axe` | 1.7.0 | 917,203 |
| `eslint-plugin-vuejs-accessibility` | 2.6.3 | 1,005,633 |
| `eslint-plugin-jsx-a11y-x` | 0.2.1 | 751,781 |
| `eslint-plugin-lit-a11y` | 5.1.3 | 168,509 |
| `pa11y-ci` | 5.0.0 | 152,235 |
| `eslint-plugin-baseline-js` | 0.7.7 | 85,870 |
| `@angular-eslint/eslint-plugin-template` | 22.8.0 | 5,558,733 |
| `ember-template-lint` | 7.9.4 | 227,738 |
| `htmx.org` | 2.0.11 | 636,608 |

## Rule lists

### html-validate rules

From each rule's documentation page and the preset files at v11.29.0. An empty preset cell means the preset does not set the rule.

| Rule | Category | Summary (from the rule page) | `recommended` | `standard` | `a11y` | `document` |
| --- | --- | --- | --- | --- | --- | --- |
| `allowed-links` | document | Disallow link types |  |  |  |  |
| `area-alt` | a11y | Require alternative text on `<area>` elements | error | error | error |  |
| `area-coords` | content-model | Require `<area>` coordinates to match the shape | error | error |  |  |
| `aria-allowed-attr` | a11y | Require ARIA attributes to be supported by the element role | error |  | error |  |
| `aria-hidden-body` | a11y | disallow `aria-hidden` from being set on `<body>` | error |  | error |  |
| `aria-hidden-html` | a11y | disallow `aria-hidden` from being set on `<html>` | error |  | error |  |
| `aria-label-misuse` | a11y | Disallow `aria-label` and `aria-labelledby` misuse | error | error | error |  |
| `attr-case` | style | Require a specific case for attribute names | error |  |  |  |
| `attr-delimiter` | syntax | Disallow whitespace between attribute key and value | error |  |  |  |
| `attr-pattern` | style | Require attributes to match configured patterns |  |  |  |  |
| `attr-quotes` | style | Require attribute quoting | error |  |  |  |
| `attr-spacing` | syntax | Require attributes to be separated by whitespace | error | error |  |  |
| `attribute-allowed-values` | content-model | Validate permitted attribute values | error | error |  |  |
| `attribute-boolean-style` | style | Require a specific style for boolean attributes | error |  |  |  |
| `attribute-empty-style` | style | Require a specific style for empty attributes | error |  |  |  |
| `attribute-misuse` | content-model | Require attribute to be used in correct context | error | error |  |  |
| `autocomplete-password` | security | Require autocomplete attribute on password inputs | error |  |  |  |
| `class-pattern` | style | Require classes to match a specific pattern |  |  |  |  |
| `close-attr` | syntax | Disallow end tags from having attributes | error | error |  |  |
| `close-order` | syntax | Require elements to be closed in correct order | error | error |  |  |
| `deprecated-class` | deprecated | Disallow usage of deprecated CSS classes |  |  |  |  |
| `deprecated-rule` | deprecated | Disallow usage of deprecated rules | warn | warn | warn |  |
| `deprecated` | deprecated | Disallow usage of deprecated elements | error | error |  |  |
| `dialog-name` | a11y | Require dialogs to have an accessible name | error |  | error |  |
| `doctype-html` | document | Require usage of html doctype | error | error |  |  |
| `doctype-style` | style | Require a specific case for DOCTYPE | error |  |  |  |
| `element-case` | style | Require a specific case for element names | error |  |  |  |
| `element-name` | syntax | Disallow invalid element names | error | error |  |  |
| `element-permitted-content` | content-model | Validate permitted content | error | error |  |  |
| `element-permitted-occurrences` | content-model | Validate permitted number of element occurrences | error | error |  |  |
| `element-permitted-order` | content-model | Validate required element order | error | error |  |  |
| `element-permitted-parent` | content-model | Validate permitted element parent | error | error |  |  |
| `element-required-ancestor` | content-model | Validate required element ancestors | error | error |  |  |
| `element-required-attributes` | content-model | Ensure required attributes are set | error | error |  |  |
| `element-required-content` | content-model | Ensure required elements are present | error | error |  |  |
| `empty-heading` | a11y | Require headings to have textual content | error |  | error |  |
| `empty-title` | a11y | Require title to have textual content | error |  | error |  |
| `form-dup-name` | syntax | Require form controls to have a unique name | error |  |  |  |
| `heading-level` | document | Require headings to start at h1 and increment by one |  |  |  | error |
| `hidden-focusable` | a11y | Disallows `aria-hidden` on focusable elements | error |  | error |  |
| `id-pattern` | style | Require IDs to match a specific pattern |  |  |  |  |
| `input-attributes` | content-model | Validates usage of input attributes | error |  |  |  |
| `input-missing-label` | a11y | Require input to have label |  |  |  | error |
| `long-title` | seo | Require title not to have too long text | error |  |  |  |
| `map-dup-name` | syntax | Require `<map name>` to be unique | error | error |  |  |
| `map-id-name` | syntax | Require name and id to match on `<map>` elements | error | error |  |  |
| `meta-refresh` | a11y | Require meta refresh to have 0 second delay | error |  | error |  |
| `missing-doctype` | document | Require document to have a doctype |  |  |  | error |
| `multiple-labeled-controls` | a11y | Disallow labels associated with multiple controls | error | error | error |  |
| `name-pattern` | style | Require form control names to match a specific pattern |  |  |  |  |
| `no-abstract-role` | a11y | Disallow usage of abstract WAI-ARIA roles | error | error | error |  |
| `no-autoplay` | a11y | Disallow autoplaying media elements | error |  | error |  |
| `no-conditional-comment` | deprecated | Disallow usage of conditional comments | error |  |  |  |
| `no-deprecated-aria-attr` | deprecated | Disallow ARIA attributes deprecated on the element role | error |  | error |  |
| `no-deprecated-attr` | deprecated | Disallow usage of deprecated attributes | error | error |  |  |
| `no-dup-attr` | syntax | Disallow duplicated attributes | error | error |  |  |
| `no-dup-class` | syntax | Disallow duplicated classes | error |  |  |  |
| `no-dup-id` | document | Disallow duplicated IDs | error | error | error |  |
| `no-implicit-button-type` | a11y | Disallow implicit button type | error |  | error |  |
| `no-implicit-close` | style | Require elements with optional end tags to be explicitly closed | error |  |  |  |
| `no-implicit-input-type` | style | Disallow implicit input type | error |  |  |  |
| `no-inline-style` | style | Disallow inline style | error |  |  |  |
| `no-missing-references` | document | Require all element references to exist |  |  |  | error |
| `no-multiple-main` | content-model | Disallow multiple `<main>` | error | error |  |  |
| `no-raw-characters` | syntax | Disallow the use of unescaped special characters | error | error |  |  |
| `no-redundant-aria-label` | a11y | Disallow aria-label and label with same text content | error |  | error |  |
| `no-redundant-for` | syntax | Disallow usage of redundant label for attributes | error |  | error |  |
| `no-redundant-role` | a11y | Disallow usage of redundant roles | error |  | error |  |
| `no-self-closing` | style | Disallow self-closing elements | error |  |  |  |
| `no-style-tag` | style | Disallow usage of `<style>` tag |  |  |  |  |
| `no-trailing-whitespace` | style | Disallow trailing whitespace | error |  |  |  |
| `no-unknown-attributes` | — | Disallow usage of unknown attributes |  |  |  |  |
| `no-unknown-elements` | — | Disallow usage of unknown elements |  |  |  |  |
| `no-unused-disable` | — | Disallow unused disable directives | error | error |  |  |
| `no-utf8-bom` | document | Disallow documents from having UTF-8 BOM | error |  |  |  |
| `prefer-button` | style | Prefer to use `<button>` instead of `<input>` for buttons | error |  |  |  |
| `prefer-native-element` | a11y | Prefer to use native HTML element over roles | error |  | error |  |
| `prefer-tbody` | style | Prefer to wrap `<tr>` inside `<tbody>` | error |  |  |  |
| `presentation-role-style` | style | Require a consistent role for presentational elements | error |  |  |  |
| `require-csp-nonce` | security | Require CSP nonce for resources |  |  |  |  |
| `require-sri` | security | Require SRI for resources |  |  |  | error |
| `script-element` | content-model | Require end tag for `<script>` | error | error |  |  |
| `script-type` | syntax | Require valid type for `<script>` element | error |  |  |  |
| `svg-focusable` | a11y | Require `<svg>` to have focusable attribute | off |  | off |  |
| `tel-non-breaking` | a11y | Require non-breaking characters in telephone numbers | error |  |  |  |
| `text-content` | a11y | Require elements to have valid text content | error |  | error |  |
| `unique-landmark` | a11y | Requires landmarks to have unique names | error |  | error |  |
| `unrecognized-char-ref` | syntax | Disallow unrecognized character references | error | error |  |  |
| `valid-autocomplete` | syntax | Require autocomplete attribute to be valid | error | error | error |  |
| `valid-for` | document | Require `<label>` to reference a labelable form control | error | error |  |  |
| `valid-id` | syntax | Require `id` to be a valid identifier | error | error |  |  |
| `valid-table-headers` | document | Require table cell `headers` to reference header cells in the same table | error | error |  |  |
| `void-content` | content-model | Disallow void element with content | error | error |  |  |
| `void-style` | style | Require a specific style for closing void elements | error |  |  |  |
| `wcag/h30` | a11y | WCAG H30: Providing link text | error |  | error |  |
| `wcag/h32` | a11y | WCAG H32: Providing submit buttons | error |  | error |  |
| `wcag/h36` | a11y | WCAG H36: Require alt text on images used as submit buttons | error |  | error |  |
| `wcag/h37` | a11y | WCAG H37: Using alt attributes on img elements | error |  | error |  |
| `wcag/h63` | a11y | WCAG H63: Using the scope attribute to associate header cells and data cells | error |  | error |  |
| `wcag/h67` | a11y | WCAG H67: Using null alt text and no title attribute on img elements | error |  | error |  |
| `wcag/h71` | a11y | WCAG H71: Providing a description for groups of form controls | error |  | error |  |

### stylelint rules

All 153, in index order ([`lib/rules/index.mjs`](https://github.com/stylelint/stylelint/blob/e60149251e9cc353eda4ddf840b3ed6020cba80b/lib/rules/index.mjs#L22-L176)):

`alpha-value-notation`, `annotation-no-unknown`, `at-charset-rule-no-invalid`, `at-rule-allowed-list`, `at-rule-descriptor-no-unknown`, `at-rule-descriptor-value-no-unknown`, `at-rule-disallowed-list`, `at-rule-empty-line-before`, `at-rule-no-deprecated`, `at-rule-no-unknown`, `at-rule-no-vendor-prefix`, `at-rule-prelude-no-invalid`, `at-rule-property-required-list`, `block-no-empty`, `block-no-redundant-nested-style-rules`, `color-function-alias-notation`, `color-function-notation`, `color-hex-alpha`, `color-hex-length`, `color-named`, `color-no-hex`, `color-no-invalid-hex`, `comment-empty-line-before`, `comment-no-empty`, `comment-pattern`, `comment-whitespace-inside`, `comment-word-disallowed-list`, `container-name-pattern`, `custom-media-pattern`, `custom-property-empty-line-before`, `custom-property-no-missing-var-function`, `custom-property-pattern`, `declaration-block-no-duplicate-custom-properties`, `declaration-block-no-duplicate-properties`, `declaration-block-no-redundant-longhand-properties`, `declaration-block-no-shorthand-property-overrides`, `declaration-empty-line-before`, `declaration-no-important`, `declaration-property-custom-property-allowed-list`, `declaration-property-max-values`, `declaration-property-unit-allowed-list`, `declaration-property-unit-disallowed-list`, `declaration-property-value-allowed-list`, `declaration-property-value-disallowed-list`, `declaration-property-value-keyword-no-deprecated`, `declaration-property-value-no-unknown`, `display-notation`, `font-family-name-quotes`, `font-family-no-duplicate-names`, `font-family-no-missing-generic-family-keyword`, `font-weight-notation`, `function-allowed-list`, `function-calc-no-unspaced-operator`, `function-disallowed-list`, `function-linear-gradient-no-nonstandard-direction`, `function-name-case`, `function-no-unknown`, `function-url-no-scheme-relative`, `function-url-quotes`, `function-url-scheme-allowed-list`, `function-url-scheme-disallowed-list`, `hue-degree-notation`, `import-notation`, `keyframe-block-no-duplicate-selectors`, `keyframe-declaration-no-important`, `keyframe-selector-notation`, `keyframes-name-pattern`, `layer-name-pattern`, `length-zero-no-unit`, `lightness-notation`, `max-nesting-depth`, `media-feature-name-allowed-list`, `media-feature-name-disallowed-list`, `media-feature-name-no-unknown`, `media-feature-name-no-vendor-prefix`, `media-feature-name-unit-allowed-list`, `media-feature-name-value-allowed-list`, `media-feature-name-value-no-unknown`, `media-feature-range-notation`, `media-query-no-invalid`, `media-type-no-deprecated`, `named-grid-areas-no-invalid`, `nesting-selector-no-missing-scoping-root`, `no-descending-specificity`, `no-duplicate-at-import-rules`, `no-duplicate-selectors`, `no-empty-source`, `no-invalid-double-slash-comments`, `no-invalid-position-at-import-rule`, `no-invalid-position-declaration`, `no-irregular-whitespace`, `no-unknown-animations`, `no-unknown-custom-media`, `no-unknown-custom-properties`, `number-max-precision`, `property-allowed-list`, `property-disallowed-list`, `property-layout-mappings`, `property-no-deprecated`, `property-no-unknown`, `property-no-vendor-prefix`, `relative-selector-nesting-notation`, `rule-empty-line-before`, `rule-nesting-at-rule-required-list`, `rule-selector-property-disallowed-list`, `selector-anb-no-unmatchable`, `selector-attribute-name-disallowed-list`, `selector-attribute-operator-allowed-list`, `selector-attribute-operator-disallowed-list`, `selector-attribute-quotes`, `selector-class-pattern`, `selector-combinator-allowed-list`, `selector-combinator-disallowed-list`, `selector-disallowed-list`, `selector-id-pattern`, `selector-max-attribute`, `selector-max-class`, `selector-max-combinators`, `selector-max-compound-selectors`, `selector-max-id`, `selector-max-pseudo-class`, `selector-max-specificity`, `selector-max-type`, `selector-max-universal`, `selector-nested-pattern`, `selector-no-deprecated`, `selector-no-invalid`, `selector-no-qualifying-type`, `selector-no-unmatchable`, `selector-no-vendor-prefix`, `selector-not-notation`, `selector-pseudo-class-allowed-list`, `selector-pseudo-class-disallowed-list`, `selector-pseudo-class-no-unknown`, `selector-pseudo-element-allowed-list`, `selector-pseudo-element-colon-notation`, `selector-pseudo-element-disallowed-list`, `selector-pseudo-element-no-unknown`, `selector-type-case`, `selector-type-no-unknown`, `shorthand-property-no-redundant-values`, `string-no-newline`, `syntax-string-no-invalid`, `time-min-milliseconds`, `unit-allowed-list`, `unit-disallowed-list`, `unit-layout-mappings`, `unit-no-unknown`, `value-keyword-case`, `value-keyword-layout-mappings`, `value-no-invalid`, `value-no-vendor-prefix`, `value-type-custom-property-required-list`

`stylelint-config-recommended` 19.1.0, 46 rules:

`annotation-no-unknown`, `at-charset-rule-no-invalid`, `at-rule-descriptor-no-unknown`, `at-rule-descriptor-value-no-unknown`, `at-rule-no-deprecated`, `at-rule-no-unknown`, `at-rule-prelude-no-invalid`, `block-no-empty`, `comment-no-empty`, `custom-property-no-missing-var-function`, `declaration-block-no-duplicate-custom-properties`, `declaration-block-no-duplicate-properties`, `declaration-block-no-shorthand-property-overrides`, `declaration-property-value-keyword-no-deprecated`, `declaration-property-value-no-unknown`, `font-family-no-duplicate-names`, `font-family-no-missing-generic-family-keyword`, `function-calc-no-unspaced-operator`, `keyframe-block-no-duplicate-selectors`, `keyframe-declaration-no-important`, `media-feature-name-no-unknown`, `media-feature-name-value-no-unknown`, `media-query-no-invalid`, `media-type-no-deprecated`, `named-grid-areas-no-invalid`, `nesting-selector-no-missing-scoping-root`, `no-descending-specificity`, `no-duplicate-at-import-rules`, `no-duplicate-selectors`, `no-empty-source`, `no-invalid-double-slash-comments`, `no-invalid-position-at-import-rule`, `no-invalid-position-declaration`, `no-irregular-whitespace`, `property-no-deprecated`, `property-no-unknown`, `selector-anb-no-unmatchable`, `selector-no-deprecated`, `selector-no-invalid`, `selector-no-unmatchable`, `selector-pseudo-class-no-unknown`, `selector-pseudo-element-no-unknown`, `selector-type-no-unknown`, `string-no-newline`, `syntax-string-no-invalid`, `value-no-invalid`

`stylelint-config-standard` 41.1.0 adds 40 rules:

`alpha-value-notation`, `at-rule-empty-line-before`, `at-rule-no-vendor-prefix`, `block-no-redundant-nested-style-rules`, `color-function-alias-notation`, `color-function-notation`, `color-hex-length`, `comment-empty-line-before`, `comment-whitespace-inside`, `container-name-pattern`, `custom-property-empty-line-before`, `custom-media-pattern`, `custom-property-pattern`, `declaration-block-no-redundant-longhand-properties`, `declaration-empty-line-before`, `font-family-name-quotes`, `function-name-case`, `function-url-quotes`, `hue-degree-notation`, `import-notation`, `keyframe-selector-notation`, `keyframes-name-pattern`, `layer-name-pattern`, `length-zero-no-unit`, `lightness-notation`, `media-feature-name-no-vendor-prefix`, `media-feature-range-notation`, `number-max-precision`, `property-no-vendor-prefix`, `rule-empty-line-before`, `selector-attribute-quotes`, `selector-class-pattern`, `selector-id-pattern`, `selector-no-vendor-prefix`, `selector-not-notation`, `selector-pseudo-element-colon-notation`, `selector-type-case`, `shorthand-property-no-redundant-values`, `value-keyword-case`, `value-no-vendor-prefix`

### Biome CSS rules

Groups from `crates/biome_css_analyze/src/lint/` at 2.6.11. ° marks a rule that is not in Biome's `recommended` set.

| Group | Rules | Names (° = not in `recommended`) |
| --- | ---: | --- |
| `a11y` | 1 | `useGenericFontNames` |
| `complexity` | 2 | `noExcessiveSelectorClasses°`, `noImportantStyles` |
| `correctness` | 12 | `noInvalidDirectionInLinearGradient`, `noInvalidGridAreas`, `noInvalidPositionAtImportRule`, `noMissingVarFunction`, `noUnknownFunction`, `noUnknownMediaFeatureName`, `noUnknownProperty`, `noUnknownPseudoClass`, `noUnknownPseudoElement`, `noUnknownTypeSelector`, `noUnknownUnit`, `noUnmatchableAnbSelector` |
| `nursery` | 19 | `noExcessiveNestedBlocks°`, `noExcessiveSelectorComplexity°`, `noInvalidPropertyInitValue`, `noMissingScssInterpolation°`, `noPseudoElementInFunctionalPseudoClass°`, `noScssDeprecatedColorFunctions°`, `noScssNullComparison`, `noSelfNestedLayer°`, `noShortTimeValues°`, `noUndeclaredCustomProperties°`, `noUnknownAtRuleDescriptor°`, `noUnusedClasses°`, `noZeroLengthUnit`, `useConsistentFontWeightNotation°`, `useConsistentLightnessNotation°`, `useConsistentUnicodeBom°`, `useLayeredStyles°`, `useLogicalProperties°`, `useNamedLayer°` |
| `style` | 4 | `noDescendingSpecificity`, `noExcessiveLinesPerFile°`, `noHexColors°`, `noValueAtRule°` |
| `suspicious` | 15 | `noDeprecatedMediaType`, `noDuplicateAtImportRules`, `noDuplicateCustomProperties`, `noDuplicateFontNames`, `noDuplicateProperties`, `noDuplicateSelectorsKeyframeBlock`, `noDuplicateSelectors°`, `noEmptyBlock`, `noEmptySource°`, `noImportantInKeyframe`, `noIrregularWhitespace`, `noShorthandPropertyOverrides`, `noUnknownAtRules`, `noUselessEscapeInString`, `useBaseline°` |

### Biome HTML rules

Groups from `crates/biome_html_analyze/src/lint/` at 2.6.11. ° marks a rule that is not in Biome's `recommended` set.

| Group | Rules | Names (° = not in `recommended`) |
| --- | ---: | --- |
| `a11y` | 37 | `noAccessKey`, `noAmbiguousAnchorText`, `noAriaHiddenOnFocusable`, `noAriaUnsupportedElements`, `noAutofocus`, `noDistractingElements`, `noHeaderScope`, `noInteractiveElementToNoninteractiveRole`, `noLabelWithoutControl`, `noNoninteractiveElementInteractions°`, `noNoninteractiveElementToInteractiveRole`, `noNoninteractiveTabindex`, `noPositiveTabindex`, `noRedundantAlt`, `noRedundantRoles`, `noStaticElementInteractions`, `noSvgWithoutTitle`, `useAltText`, `useAnchorContent`, `useAriaActivedescendantWithTabindex`, `useAriaPropsForRole`, `useAriaPropsSupportedByRole`, `useButtonType`, `useFocusableInteractive`, `useHeadingContent`, `useHtmlLang`, `useIframeTitle`, `useKeyWithClickEvents`, `useKeyWithMouseEvents`, `useMediaCaption`, `useSemanticElements`, `useValidAnchor`, `useValidAriaProps`, `useValidAriaRole`, `useValidAriaValues`, `useValidAutocomplete`, `useValidLang` |
| `correctness` | 17 | `noDuplicateAttributes`, `noRestrictedElements°`, `noVueVIfWithVFor`, `noVueVOnNumberValues`, `useVueVForKey`, `useVueValidTemplateRoot`, `useVueValidVBind`, `useVueValidVCloak`, `useVueValidVElse`, `useVueValidVElseIf`, `useVueValidVFor`, `useVueValidVHtml`, `useVueValidVIf`, `useVueValidVOn`, `useVueValidVOnce`, `useVueValidVPre`, `useVueValidVText` |
| `nursery` | 77 | `noAstroConflictingSetDirectives`, `noAstroSetHtmlDirective`, `noDisabledAttribute°`, `noInvalidFileInputAccept°`, `noMisplacedListElements`, `noNonScalableViewport°`, `noObsoleteAttributes`, `noObsoleteTags°`, `noSvelteAtDebugTags`, `noSvelteAtHtmlTags`, `noSvelteBindValueOnCheckableInputs`, `noSvelteClassDirective`, `noSvelteLegacyConst°`, `noTailwindArbitraryValue°`, `noTailwindConflictingClasses`, `noTailwindLegacyImportant`, `noTailwindLegacyUtilities`, `noTailwindRawColors°`, `noTailwindRestrictedClasses°`, `noTailwindRestyledComponents°`, `noUndeclaredClasses°`, `noUndeclaredCustomProperties°`, `noUnsafeIframeSandbox`, `noVueChildContent`, `noVueContentOutsideBlock°`, `noVueDeprecatedFunctionalTemplate`, `noVueDeprecatedHtmlElementIs`, `noVueDeprecatedInlineTemplate`, `noVueDeprecatedRouterLinkTagProp`, `noVueDeprecatedScopeAttribute`, `noVueDeprecatedSlotAttribute`, `noVueDeprecatedSlotScope`, `noVueDeprecatedVBindSync`, `noVueDeprecatedVIs`, `noVueDeprecatedVOnNativeModifier`, `noVueLoneTemplate`, `noVueNegationElse°`, `noVueRestrictedVOn°`, `noVueRootVIf`, `noVueTemplateKey`, `noVueTemplateShadow`, `noVueTextareaMustache`, `noVueUndeclaredDirectives°`, `noVueUndeclaredSlots°`, `noVueUnusedRefs°`, `noVueUselessTemplateAttributes`, `noVueUselessVBind°`, `noVueVForTemplateKeyOnChild`, `noVueVHtml`, `noVueVTextVHtmlOnComponent`, `noVueVText°`, `useAstroClientOnlyDirectiveValue°`, `useConsistentBlockLang°`, `useConsistentUnicodeBom°`, `useControlLabel°`, `useSvelteKitResolve`, `useSvelteShorthandDirective`, `useTailwindShorthandClasses°`, `useTailwindSortedClasses°`, `useTailwindStaticClassStrings°`, `useTailwindVariablesShorthand`, `useVueBlockOrder`, `useVueComponentIs`, `useVueConsistentBooleanPropStyle°`, `useVueConsistentEventHyphenation°`, `useVueConsistentVForDelimiter°`, `useVueConsistentVSlotStyle`, `useVueSlotNameCasing°`, `useVueToggleInsideTransition`, `useVueVModel`, `useVueVOnExact`, `useVueValidAttributeName`, `useVueValidVIs`, `useVueValidVMemo`, `useVueValidVModel`, `useVueValidVShow`, `useVueValidVSlot` |
| `performance` | 2 | `noSyncScripts°`, `useVueVapor°` |
| `security` | 2 | `noScriptUrl`, `useIframeSandbox°` |
| `style` | 5 | `noExcessiveLinesPerFile°`, `noInlineStyles°`, `useVueConsistentVBindStyle`, `useVueConsistentVOnStyle`, `useVueHyphenatedAttributes` |
| `suspicious` | 1 | `useScopedStyles` |

### axe rules by level

From the `tags` and `enabled` fields of each file in `lib/rules` at v4.14.1. A rule counts under its first WCAG level tag; rules without one count under `best-practice` or "no level tag".

| Level tag | Rules | IDs |
| --- | ---: | --- |
| `wcag2a` | 62 | `area-alt`, `aria-allowed-attr`, `aria-braille-equivalent`, `aria-command-name`, `aria-conditional-attr`, `aria-deprecated-role`, `aria-hidden-body`, `aria-hidden-focus`, `aria-input-field-name`, `aria-meter-name`, `aria-progressbar-name`, `aria-prohibited-attr`, `aria-required-attr`, `aria-required-children`, `aria-required-parent`, `aria-roledescription` (deprecated) (off by default), `aria-roles`, `aria-tab-name`, `aria-toggle-field-name`, `aria-tooltip-name`, `aria-valid-attr-value`, `aria-valid-attr`, `audio-caption` (deprecated) (off by default), `blink`, `button-name`, `bypass`, `definition-list`, `dlitem`, `document-title`, `duplicate-id-aria`, `form-field-multiple-labels`, `frame-focusable-content`, `frame-title-unique`, `frame-title`, `html-has-lang`, `html-lang-valid`, `html-xml-lang-mismatch`, `image-alt`, `input-button-name`, `input-image-alt`, `label`, `link-in-text-block`, `link-name`, `list`, `listitem`, `marquee`, `meta-refresh`, `nested-interactive`, `no-autoplay-audio`, `object-alt`, `p-as-heading` (experimental), `role-img-alt`, `scrollable-region-focusable`, `select-name`, `server-side-image-map`, `summary-name`, `svg-img-alt`, `table-fake-caption` (experimental), `td-has-header` (experimental), `td-headers-attr`, `th-has-data-cells`, `video-caption` |
| `wcag2aa` | 3 | `color-contrast`, `meta-viewport`, `valid-lang` |
| `wcag2aaa` | 3 | `color-contrast-enhanced` (off by default), `identical-links-same-purpose` (off by default), `meta-refresh-no-exceptions` (off by default) |
| `wcag21a` | 1 | `label-content-name-mismatch` |
| `wcag21aa` | 3 | `autocomplete-valid`, `avoid-inline-spacing`, `css-orientation-lock` (experimental) |
| `wcag22aa` | 1 | `target-size` (off by default) |
| `best-practice` | 30 | `accesskeys`, `aria-allowed-role`, `aria-dialog-name`, `aria-text`, `aria-treeitem-name`, `empty-heading`, `empty-table-header`, `focus-order-semantics` (experimental), `frame-tested`, `heading-order`, `hidden-content` (experimental), `image-redundant-alt`, `label-title-only`, `landmark-banner-is-top-level`, `landmark-complementary-is-top-level` (deprecated) (off by default), `landmark-contentinfo-is-top-level`, `landmark-main-is-top-level`, `landmark-no-duplicate-banner`, `landmark-no-duplicate-contentinfo`, `landmark-no-duplicate-main`, `landmark-one-main`, `landmark-unique`, `meta-viewport-large`, `page-has-heading-one`, `presentation-role-conflict`, `region`, `scope-attr-valid`, `skip-link`, `tabindex`, `table-duplicate-name` |
| `(no level tag)` | 2 | `duplicate-id-active` (deprecated) (off by default), `duplicate-id` (deprecated) (off by default) |

### djLint rules

From `src/djlint/rules.yaml` at 1.54.8. Messages are verbatim.

| Code | Message | Default | Excluded profiles |
| --- | --- | --- | --- |
| `D004` | (Django) Static urls should follow `{% static path/to/file %}` pattern. | on |  |
| `D018` | (Django) Internal links should use the `{% url ... %}` pattern. | on |  |
| `D058` | (Django) Template tag or comment spans lines, which Django reads as text. | on |  |
| `D059` | (Django) Consecutive `{# #}` comment lines should be one `{% comment %}` block. | off |  |
| `H005` | Html tag should have a non-empty lang attribute. | on |  |
| `H006` | Img tag should have height and width attributes. | off |  |
| `H007` | `<!DOCTYPE ... >` should be present before the html tag. | on |  |
| `H008` | Attributes should be double quoted. | on |  |
| `H009` | Tag names should be lowercase. | on |  |
| `H010` | Attribute names should be lowercase. | on |  |
| `H011` | Attribute values should be quoted. | on |  |
| `H012` | There should be no spaces around attribute =. | on |  |
| `H013` | Img tag should have an alt attribute. | on |  |
| `H014` | Found extra blank lines. | on |  |
| `H015` | Follow h tags with a line break. | on |  |
| `H016` | Missing title tag in html. | on |  |
| `H017` | Void tags should be self closing. | off |  |
| `H018` | Void tags are self closing by nature and must end with ">", not "/>" | off |  |
| `H019` | Replace 'javascript:abc()' with on_ event and real url. | on |  |
| `H020` | Empty tag pair found. Consider removing. | on |  |
| `H021` | Inline styles should be avoided. | on |  |
| `H022` | Use HTTPS for external links. | on |  |
| `H023` | Do not use entity references. | on |  |
| `H024` | Omit type on scripts and styles. | on |  |
| `H025` | Tag seems to be an orphan. | on |  |
| `H026` | Empty id and class tags can be removed. | on |  |
| `H029` | Consider using lowercase form method values. | on |  |
| `H030` | Consider adding a meta description. | on |  |
| `H033` | Extra whitespace found in form action. | on |  |
| `H036` | Do not use br tags for spacing. | on |  |
| `H037` | Duplicate attribute found. | on |  |
| `H041` | Tag is closed in a different template block than it was opened. | on |  |
| `H042` | Label for attribute has no matching element id in this file. | on |  |
| `H043` | Button tag should have a type attribute. | on |  |
| `H044` | Thead should not mix th and td cells. | on |  |
| `H045` | Iframe tag should have a title attribute. | on |  |
| `H046` | Tabindex should not be positive. | on |  |
| `H047` | Aria-hidden should not be set on a focusable element. | on |  |
| `H048` | Aria attribute is not one the specification defines. | on |  |
| `H049` | Viewport should not stop the page being zoomed. | on |  |
| `H050` | Element is obsolete and should be replaced. | on |  |
| `H051` | Role is not one ARIA defines for markup. | on |  |
| `H052` | Meta refresh should not reload or redirect the page on a timer. | on |  |
| `H053` | Id is used more than once in the file. | on |  |
| `H054` | Interactive element should not be nested inside another. | on |  |
| `H055` | Lang attribute should be a language tag such as en or pt-BR. | on |  |
| `H056` | Src should not be empty. | on |  |
| `H057` | Video should have a captions track. | on |  |
| `J004` | (Jinja) Static urls should follow `{{ url_for('static'..) }}` pattern. | on |  |
| `J018` | (Jinja) Internal links should use the `{{ url_for() ... }}` pattern. | on |  |
| `T001` | Variables should be wrapped in a whitespace. | on | handlebars, golang |
| `T002` | Double quotes should be used in tags. | on |  |
| `T003` | Endblock should have name. Ex: `{% endblock body %}`. | off |  |
| `T027` | Unclosed string found in template syntax. | on |  |
| `T028` | Consider using spaceless tags inside attribute values. `{%- if/for -%}` | off | django |
| `T032` | Extra whitespace found in template tags. | on |  |
| `T034` | Did you intend to use `{% ... %}` instead of `{% ... }%`? | on |  |
| `T038` | Block tag has no matching end tag. | on |  |
| `T039` | Unclosed template tag found. | on |  |
| `T040` | Missing or empty template name in extends or include tag. | on |  |
| `T041` | Extends tag should be the first tag in the template. | on | handlebars, golang, liquid, angular |
| `T042` | Content outside a block is not rendered in a template that extends another. | on | handlebars, golang, liquid, angular |
| `T043` | Block name is used more than once in the template. | on | handlebars, golang, liquid, angular |
| `T044` | Output tag holds a statement keyword; use a block tag. | on | golang, handlebars, angular |
| `T045` | Template tag inside an html comment still runs; use a template comment to disable it. | on |  |

## Not verified

- markuplint rule details (for example, whether an image-alt rule exists under another name) were not read rule by rule; only the 115 directories were counted.
- `@html-eslint`'s 65 rules were counted from its rule index; their `recommended` flags were not recorded.
- Machine-output formats for oxlint and Lighthouse CI were not read.
- Rule counts for `eslint-plugin-jsx-a11y-x`, `eslint-plugin-vuejs-accessibility`, `eslint-plugin-lit-a11y`, `ember-template-lint` and `erb_lint` were not taken.
- html-validate's open-issue count on GitLab was not available through the API used.
