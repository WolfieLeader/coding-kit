export type StylelintLayerName = "base" | "logical" | "tailwind" | "motion";

export interface StylelintOptionDecision {
  readonly value: unknown;
  readonly why: string;
}

export interface EnabledStylelintRule {
  readonly on: readonly StylelintLayerName[];
  readonly why: string;
  readonly primary?: StylelintOptionDecision;
  readonly options?: Readonly<Record<string, StylelintOptionDecision>>;
  readonly source?: string;
}

export interface DisabledStylelintRule {
  readonly off: string;
  readonly source?: string;
}

export type StylelintRuleDecision = EnabledStylelintRule | DisabledStylelintRule;

/** Text whose brackets pair up, `depth` levels of them. */
const paired = (depth: number): string => (depth === 0 ? "[^()]*" : `(?:[^()]|\\(${paired(depth - 1)}\\))*`);

/** An item of a `transition` with times, easings and keywords alone: it names no property, which means `all`. */
const IMPLICIT_ALL = (() => {
  const time = String.raw`[+-]?(?:\d+(?:\.\d+)?|\.\d+)m?s`;
  const call = String.raw`(?:cubic-bezier|steps|linear|calc|min|max|clamp)\(${paired(3)}\)`;
  const part = `(?:${time}|${call}|ease(?:-in(?:-out)?|-out)?|linear|step-(?:start|end)|normal|allow-discrete)`;
  const earlierItems = String.raw`(?:(?:[^,()]|\(${paired(3)}\))*,)*`;
  return String.raw`/^${earlierItems}\s*${part}(?:\s+${part})*\s*(?:,|$)/i`;
})();

export const stylelintDecisions: Readonly<Record<string, StylelintRuleDecision>> = {
  "alpha-value-notation": {
    off: "Number and percentage alpha values render the same, so the notation is taste.",
  },
  "annotation-no-unknown": {
    on: ["base"],
    why: "A misspelt annotation such as a misspelt `!important` makes the browser drop the whole declaration.",
    source: "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/annotation-no-unknown/README.md",
  },
  "at-charset-rule-no-invalid": {
    on: ["base"],
    why: "A `@charset` that is not the first thing in the file, or not in its exact form, is ignored by the browser.",
    source: "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/at-charset-rule-no-invalid/README.md",
  },
  "at-rule-allowed-list": {
    off: "An allowed list is a project's own choice, and no list is right for every project.",
  },
  "at-rule-descriptor-no-unknown": {
    on: ["base"],
    why: "The browser ignores a descriptor its at-rule does not define, such as a misspelt `font-display` in `@font-face`.",
    source: "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/at-rule-descriptor-no-unknown/README.md",
  },
  "at-rule-descriptor-value-no-unknown": {
    on: ["base"],
    why: "The browser ignores a descriptor whose value its at-rule does not accept, such as `font-display: quick`.",
    source:
      "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/at-rule-descriptor-value-no-unknown/README.md",
  },
  "at-rule-disallowed-list": {
    off: "A disallowed list is a project's own choice, and no list is right for every project.",
  },
  "at-rule-empty-line-before": {
    off: "Empty lines are oxfmt's to place.",
  },
  "at-rule-no-deprecated": {
    on: ["base"],
    why: "A removed at-rule such as `@viewport` or `@nest` is ignored together with everything inside it.",
    source: "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/at-rule-no-deprecated/README.md",
  },
  "at-rule-no-unknown": {
    on: ["base"],
    why: "The browser drops an at-rule it does not know together with its block, so a typo silently removes styles.",
    source: "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/at-rule-no-unknown/README.md",
  },
  "at-rule-no-vendor-prefix": {
    off: "It flags every prefix autoprefixer knows rather than what the Baseline target lacks, so its fix can remove a prefix a target browser still needs.",
  },
  "at-rule-prelude-no-invalid": {
    on: ["base"],
    why: "An invalid prelude invalidates the whole at-rule block, as MDN's CSS error handling guide describes.",
    options: {
      ignoreAtRules: {
        value: ["media"],
        why: "The rule media-query-no-invalid owns invalid `@media` preludes, as stylelint-config-recommended 19.1.0 sets it.",
      },
    },
    source: "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/at-rule-prelude-no-invalid/README.md",
  },
  "at-rule-property-required-list": {
    off: "A required list is a project's own choice, and no list is right for every project.",
  },
  "block-no-empty": {
    on: ["base"],
    why: "An empty block styles nothing; it is unfinished work or a leftover, and deleting it changes no rendering.",
    source: "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/block-no-empty/README.md",
  },
  "block-no-redundant-nested-style-rules": {
    off: "A redundant `& { }` wrapper renders the same as its contents, so removing it is churn.",
  },
  "color-function-alias-notation": {
    off: "`rgb()` and `rgba()` are aliases that render the same, so the choice is taste.",
  },
  "color-function-notation": {
    off: "Modern and legacy color syntax render the same, so the notation is taste.",
  },
  "color-hex-alpha": {
    off: "Whether a hex color carries an alpha channel is a design decision, not a defect.",
  },
  "color-hex-length": {
    off: "Short and long hex colors render the same, so the notation is taste.",
  },
  "color-named": {
    off: "Named and hex colors render the same, so the notation is taste.",
  },
  "color-no-hex": {
    off: "Hex colors are valid in every browser, and banning them is a design-system choice.",
  },
  "color-no-invalid-hex": {
    on: ["base"],
    why: "An invalid hex color drops its declaration, and this rule also reads custom property values, which declaration-property-value-no-unknown skips (checked with stylelint 18.3.0).",
    source: "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/color-no-invalid-hex/README.md",
  },
  "comment-empty-line-before": {
    off: "Empty lines are oxfmt's to place.",
  },
  "comment-no-empty": {
    off: "An empty comment changes nothing a browser does, so removing it is churn.",
  },
  "comment-pattern": {
    off: "Comment wording is taste, and a pattern rule moves information somewhere worse.",
  },
  "comment-whitespace-inside": {
    off: "Whitespace inside comments is oxfmt's to place, and Docusaurus turns it off because it breaks `/*rtl:raw:` directives.",
    source: "atlases/html-css/repos.md:216",
  },
  "comment-word-disallowed-list": {
    off: "A disallowed word list is a project's own choice, and a ban on `TODO` makes agents delete the note instead of the work.",
  },
  "container-name-pattern": {
    off: "Naming is taste.",
  },
  "custom-media-pattern": {
    off: "Naming is taste.",
  },
  "custom-property-empty-line-before": {
    off: "Empty lines are oxfmt's to place.",
  },
  "custom-property-no-missing-var-function": {
    on: ["base"],
    why: "A custom property used without `var()`, as in `color: --brand`, is an invalid value the browser drops.",
    source:
      "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/custom-property-no-missing-var-function/README.md",
  },
  "custom-property-pattern": {
    off: "Naming is taste.",
  },
  "declaration-block-no-duplicate-custom-properties": {
    on: ["base"],
    why: "The second custom property of the same name overrides the first, so the first is dead code or a mistake.",
    source:
      "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/declaration-block-no-duplicate-custom-properties/README.md",
  },
  "declaration-block-no-duplicate-properties": {
    on: ["base"],
    why: "A later property of the same name overrides the earlier one, so the earlier one is dead code or a mistake.",
    options: {
      ignore: {
        value: ["consecutive-duplicates-with-different-syntaxes"],
        why: "A fallback followed by a value of another syntax is how a stylesheet degrades in a browser without the newer value, as stylelint-config-recommended 19.1.0 sets it.",
      },
    },
    source:
      "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/declaration-block-no-duplicate-properties/README.md",
  },
  "declaration-block-no-redundant-longhand-properties": {
    off: "Merging longhands into a shorthand resets the sub-properties it does not name, so the fix can change rendering; 13 of 64 surveyed stylelint configs turn it off.",
    source: "atlases/html-css/repos.md:230",
  },
  "declaration-block-no-shorthand-property-overrides": {
    on: ["base"],
    why: "A shorthand after its longhand resets the longhand, so the longhand is dead code or a mistake.",
    source:
      "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/declaration-block-no-shorthand-property-overrides/README.md",
  },
  "declaration-empty-line-before": {
    off: "Empty lines are oxfmt's to place.",
  },
  "declaration-no-important": {
    off: "`!important` is how a declaration outranks cascade layers and how reduced-motion resets win, so removing it breaks correct code.",
  },
  "declaration-property-custom-property-allowed-list": {
    off: "An allowed list is a project's own choice, and no list is right for every project.",
  },
  "declaration-property-max-values": {
    off: "A cap on values is a size cap, and the kit keeps none for CSS.",
  },
  "declaration-property-unit-allowed-list": {
    off: "An allowed list is a project's own choice, and no list is right for every project.",
  },
  "declaration-property-unit-disallowed-list": {
    off: "A disallowed list is a project's own choice, and no list is right for every project.",
  },
  "declaration-property-value-allowed-list": {
    off: "An allowed list is a project's own choice, and no list is right for every project.",
  },
  "declaration-property-value-disallowed-list": {
    on: ["motion"],
    why: "Transitioning `all` (explicitly or by omitting the property name in `transition`) animates layout properties on every state change and causes jank; name explicit properties such as `transform` and `opacity`.",
    primary: {
      value: {
        "/^(?:-webkit-)?transition$/": [
          "/(?:^|[\\s,])all(?:$|[\\s,])/i",
          // Omitting the property name in a `transition` shorthand item defaults `transition-property` to `all`.
          IMPLICIT_ALL,
        ],
        "/^(?:-webkit-)?transition-property$/": ["/(?:^|[\\s,])all(?:$|[\\s,])/i"],
      },
      why: "Rejects explicit `all` and `transition` / `-webkit-transition` shorthand items that omit a property name (which CSS defaults to `all`), while allowing explicit properties, `none`, CSS-wide keywords, and `var(...)`.",
    },
    options: {
      message: {
        value:
          "Avoid transitioning `all` (explicit or implicit) — name explicit composited properties such as `transform` and `opacity`.",
        why: "Points authors directly to naming explicit composited properties.",
      },
    },
    source:
      "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/declaration-property-value-disallowed-list/README.md",
  },
  "declaration-property-value-keyword-no-deprecated": {
    on: ["base"],
    why: "A removed keyword, such as a deprecated system color like `ThreeDDarkShadow`, invalidates its declaration.",
    source:
      "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/declaration-property-value-keyword-no-deprecated/README.md",
  },
  "declaration-property-value-no-unknown": {
    on: ["base"],
    why: "The browser ignores a declaration whose value its property does not accept, such as `width: 10` without a unit.",
    source:
      "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/declaration-property-value-no-unknown/README.md",
  },
  "display-notation": {
    off: "Short and full `display` values render the same, so the notation is taste.",
  },
  "font-family-name-quotes": {
    off: "Quoting font family names is taste, and oxfmt keeps what is written.",
  },
  "font-family-no-duplicate-names": {
    on: ["base"],
    why: "A font family named twice is a copy mistake, and the second name never applies.",
    source: "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/font-family-no-duplicate-names/README.md",
  },
  "font-family-no-missing-generic-family-keyword": {
    on: ["base"],
    why: "Without a generic family the browser falls back to its default font when the named fonts fail to load.",
    source:
      "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/font-family-no-missing-generic-family-keyword/README.md",
  },
  "font-weight-notation": {
    off: "Numeric and named font weights render the same, so the notation is taste.",
  },
  "function-allowed-list": {
    off: "An allowed list is a project's own choice, and no list is right for every project.",
  },
  "function-calc-no-unspaced-operator": {
    on: ["base"],
    why: "`calc(1px+2px)` is invalid because `+` and `-` need spaces around them, and the browser drops the declaration.",
    source: "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/function-calc-no-unspaced-operator/README.md",
  },
  "function-disallowed-list": {
    off: "A disallowed list is a project's own choice, and no list is right for every project.",
  },
  "function-linear-gradient-no-nonstandard-direction": {
    on: ["base"],
    why: "A prefixed-era direction such as `linear-gradient(top, ...)` is invalid unprefixed, and this rule also reads custom property values, which declaration-property-value-no-unknown skips (checked with stylelint 18.3.0).",
    source:
      "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/function-linear-gradient-no-nonstandard-direction/README.md",
  },
  "function-name-case": {
    off: "Function names are case-insensitive, so case is oxfmt's or taste.",
  },
  "function-no-unknown": {
    on: ["base"],
    why: "An unknown function makes its value invalid, and this rule also reads custom property values, which declaration-property-value-no-unknown skips (checked with stylelint 18.3.0).",
    source: "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/function-no-unknown/README.md",
  },
  "function-url-no-scheme-relative": {
    off: "A scheme-relative URL loads over HTTPS on an HTTPS page, so it is a defect only on plain HTTP pages, which the kit does not target.",
  },
  "function-url-quotes": {
    off: "Quoting URLs is taste, and oxfmt keeps what is written.",
  },
  "function-url-scheme-allowed-list": {
    off: "An allowed list is a project's own choice, and no list is right for every project.",
  },
  "function-url-scheme-disallowed-list": {
    off: "A disallowed list is a project's own choice, and no list is right for every project.",
  },
  "hue-degree-notation": {
    off: "Number and angle hues render the same, so the notation is taste.",
  },
  "import-notation": {
    off: "String and `url()` imports load the same file, so the notation is taste.",
  },
  "keyframe-block-no-duplicate-selectors": {
    on: ["base"],
    why: "A keyframe selector written twice in one `@keyframes` block is a copy mistake, and the first is overridden.",
    source:
      "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/keyframe-block-no-duplicate-selectors/README.md",
  },
  "keyframe-declaration-no-important": {
    on: ["base"],
    why: "Browsers ignore a declaration marked `!important` inside a keyframe.",
    source: "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/keyframe-declaration-no-important/README.md",
  },
  "keyframe-selector-notation": {
    off: "`from` and `0%` mean the same, so the notation is taste.",
  },
  "keyframes-name-pattern": {
    off: "Naming is taste.",
  },
  "layer-name-pattern": {
    off: "Naming is taste.",
  },
  "length-zero-no-unit": {
    off: "`0px` and `0` render the same, so the notation is taste.",
  },
  "lightness-notation": {
    off: "Number and percentage lightness render the same, so the notation is taste.",
  },
  "max-nesting-depth": {
    off: "A depth cap is a size cap, and the kit keeps none for CSS; native nesting is Baseline widely available.",
  },
  "media-feature-name-allowed-list": {
    off: "An allowed list is a project's own choice, and no list is right for every project.",
  },
  "media-feature-name-disallowed-list": {
    off: "A disallowed list is a project's own choice, and no list is right for every project.",
  },
  "media-feature-name-no-unknown": {
    on: ["base"],
    why: "A media query with an unknown feature never matches, so its styles never apply.",
    source: "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/media-feature-name-no-unknown/README.md",
  },
  "media-feature-name-no-vendor-prefix": {
    off: "It flags every prefix autoprefixer knows rather than what the Baseline target lacks, so its fix can remove a prefix a target browser still needs.",
  },
  "media-feature-name-unit-allowed-list": {
    off: "An allowed list is a project's own choice, and no list is right for every project.",
  },
  "media-feature-name-value-allowed-list": {
    off: "An allowed list is a project's own choice, and no list is right for every project.",
  },
  "media-feature-name-value-no-unknown": {
    on: ["base"],
    why: "A media feature with a value it does not accept never matches, so its styles never apply.",
    source:
      "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/media-feature-name-value-no-unknown/README.md",
  },
  "media-feature-range-notation": {
    off: "Range and prefix notation match the same, and range notation is already Baseline widely available, so the choice is taste.",
  },
  "media-query-no-invalid": {
    on: ["base"],
    why: "An invalid media query is treated as `not all`, so its styles never apply.",
    source: "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/media-query-no-invalid/README.md",
  },
  "media-type-no-deprecated": {
    on: ["base"],
    why: "Deprecated media types such as `tv` and `handheld` match nothing in current browsers.",
    source: "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/media-type-no-deprecated/README.md",
  },
  "named-grid-areas-no-invalid": {
    on: ["base"],
    why: "Grid areas that are not rectangles, or rows of different lengths, make the whole `grid-template-areas` declaration invalid.",
    source: "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/named-grid-areas-no-invalid/README.md",
  },
  "nesting-selector-no-missing-scoping-root": {
    on: ["base"],
    why: "A `&` with no parent rule resolves to the root element, so it styles the whole page by mistake.",
    source:
      "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/nesting-selector-no-missing-scoping-root/README.md",
  },
  "no-descending-specificity": {
    off: "It compares selectors that match different elements and is the rule surveyed configs turn off most, 26 of 64.",
    source: "atlases/html-css/repos.md:228",
  },
  "no-duplicate-at-import-rules": {
    on: ["base"],
    why: "Importing the same file twice loads its rules twice, and the second copy wins the cascade over rules written between them.",
    source: "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/no-duplicate-at-import-rules/README.md",
  },
  "no-duplicate-selectors": {
    off: "Merging two rules with the same selector moves one past the rules between them, which changes the cascade; 11 of 64 surveyed configs turn it off.",
    source: "atlases/html-css/repos.md:232",
  },
  "no-empty-source": {
    off: "An empty stylesheet styles nothing and breaks nothing, and surveyed projects keep empty files as placeholders.",
    source: "atlases/html-css/repos.md:221",
  },
  "no-invalid-double-slash-comments": {
    on: ["base"],
    why: "CSS has no `//` comments, so the browser reads `// text` as part of the next declaration or selector and drops it.",
    source: "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/no-invalid-double-slash-comments/README.md",
  },
  "no-invalid-position-at-import-rule": {
    on: ["base"],
    why: "Browsers ignore an `@import` that comes after any rule other than `@charset` and `@layer` statements.",
    source: "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/no-invalid-position-at-import-rule/README.md",
  },
  "no-invalid-position-declaration": {
    on: ["base"],
    why: "A declaration outside any rule or at-rule block applies to nothing.",
    source: "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/no-invalid-position-declaration/README.md",
  },
  "no-irregular-whitespace": {
    on: ["base"],
    why: "A non-breaking or zero-width space looks like a space but is not CSS whitespace, so it breaks the selector or value it sits in.",
    source: "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/no-irregular-whitespace/README.md",
  },
  "no-unknown-animations": {
    off: "Stylelint reads one file at a time, so it reports every animation whose `@keyframes` live in another stylesheet.",
  },
  "no-unknown-custom-media": {
    off: "`@custom-media` works in no browser, and plugin/use-baseline already reports it.",
  },
  "no-unknown-custom-properties": {
    off: "Stylelint reads one file at a time, so it reports every custom property set in another stylesheet, a style attribute or script.",
  },
  "number-max-precision": {
    off: "Decimal places are taste, and a cap rounds values a design tool exported.",
  },
  "property-allowed-list": {
    off: "An allowed list is a project's own choice, and no list is right for every project.",
  },
  "property-disallowed-list": {
    off: "A disallowed list is a project's own choice, and no list is right for every project.",
  },
  "property-layout-mappings": {
    on: ["logical"],
    why: "In a project that ships right-to-left or vertical text, a physical property such as `margin-left` stays on the left when the text flows from the right.",
    primary: {
      value: "flow-relative",
      why: "Flow-relative properties follow the writing mode; `overflow`, `overflow-x`, and `overflow-y` are ignored when the Baseline target is `widely` or before 2025 because `overflow-inline` and `overflow-block` became Baseline newly available in 2025.",
    },
    source: "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/property-layout-mappings/README.md",
  },
  "property-no-deprecated": {
    on: ["base"],
    why: "A removed property invalidates its declaration, and a deprecated one such as `word-wrap` has a standard replacement.",
    source: "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/property-no-deprecated/README.md",
  },
  "property-no-unknown": {
    on: ["base"],
    why: "The browser ignores a property it does not know, so a typo silently removes the declaration.",
    source: "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/property-no-unknown/README.md",
  },
  "property-no-vendor-prefix": {
    off: "It flags every prefix autoprefixer knows rather than what the Baseline target lacks, so it asks to remove `-webkit-user-select` while plugin/use-baseline reports `user-select` as not widely available (checked with stylelint 18.3.0).",
  },
  "relative-selector-nesting-notation": {
    off: "Explicit and implicit `&` render the same, so the notation is taste.",
  },
  "rule-empty-line-before": {
    off: "Empty lines are oxfmt's to place.",
  },
  "rule-nesting-at-rule-required-list": {
    off: "A required list is a project's own choice, and no list is right for every project.",
  },
  "rule-selector-property-disallowed-list": {
    off: "A disallowed list is a project's own choice, and no list is right for every project.",
  },
  "selector-anb-no-unmatchable": {
    on: ["base"],
    why: "An `An+B` argument that is always 0, such as `:nth-child(0n)`, matches no element, so the rule never applies.",
    source: "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/selector-anb-no-unmatchable/README.md",
  },
  "selector-attribute-name-disallowed-list": {
    off: "A disallowed list is a project's own choice, and no list is right for every project.",
  },
  "selector-attribute-operator-allowed-list": {
    off: "An allowed list is a project's own choice, and no list is right for every project.",
  },
  "selector-attribute-operator-disallowed-list": {
    off: "A disallowed list is a project's own choice, and no list is right for every project.",
  },
  "selector-attribute-quotes": {
    off: "Quoting attribute values is taste, and oxfmt keeps what is written.",
  },
  "selector-class-pattern": {
    off: "Naming is taste, and surveyed configs turn this rule off second most, 20 of 64.",
    source: "atlases/html-css/repos.md:229",
  },
  "selector-combinator-allowed-list": {
    off: "An allowed list is a project's own choice, and no list is right for every project.",
  },
  "selector-combinator-disallowed-list": {
    off: "A disallowed list is a project's own choice, and no list is right for every project.",
  },
  "selector-disallowed-list": {
    off: "A disallowed list is a project's own choice, and no list is right for every project.",
  },
  "selector-id-pattern": {
    off: "Naming is taste.",
  },
  "selector-max-attribute": {
    off: "A cap on attribute selectors is a size cap, and the kit keeps none for CSS.",
  },
  "selector-max-class": {
    off: "A cap on classes is a size cap, and the kit keeps none for CSS.",
  },
  "selector-max-combinators": {
    off: "A cap on combinators is a size cap, and the kit keeps none for CSS.",
  },
  "selector-max-compound-selectors": {
    off: "A cap on compound selectors is a size cap, and the kit keeps none for CSS.",
  },
  "selector-max-id": {
    off: "ID selectors are valid, cascade layers now settle specificity fights, and a cap is a design-system choice.",
  },
  "selector-max-pseudo-class": {
    off: "A cap on pseudo-classes is a size cap, and the kit keeps none for CSS.",
  },
  "selector-max-specificity": {
    off: "A specificity cap is a size cap, and cascade layers settle the fights it guards against.",
  },
  "selector-max-type": {
    off: "A cap on type selectors is a size cap, and the kit keeps none for CSS.",
  },
  "selector-max-universal": {
    off: "A cap on universal selectors is a size cap, and the kit keeps none for CSS.",
  },
  "selector-nested-pattern": {
    off: "Naming is taste.",
  },
  "selector-no-deprecated": {
    on: ["base"],
    why: "A removed selector such as `::shadow` invalidates the whole rule it sits in.",
    source: "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/selector-no-deprecated/README.md",
  },
  "selector-no-invalid": {
    on: ["base"],
    why: "One invalid selector in a selector list invalidates the whole rule, so every selector in the list stops applying.",
    source: "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/selector-no-invalid/README.md",
  },
  "selector-no-qualifying-type": {
    off: "Qualifying a class by type is valid, and banning it is a methodology choice.",
  },
  "selector-no-unmatchable": {
    on: ["base"],
    why: "A selector no element can match, such as `label:enabled`, makes the rule dead code.",
    source: "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/selector-no-unmatchable/README.md",
  },
  "selector-no-vendor-prefix": {
    off: "It flags every prefix autoprefixer knows rather than what the Baseline target lacks, so its fix can remove a prefix a target browser still needs.",
  },
  "selector-not-notation": {
    off: "Simple and complex `:not()` match the same in every Baseline browser, so the notation is taste.",
  },
  "selector-pseudo-class-allowed-list": {
    off: "An allowed list is a project's own choice, and no list is right for every project.",
  },
  "selector-pseudo-class-disallowed-list": {
    off: "A disallowed list is a project's own choice, and no list is right for every project.",
  },
  "selector-pseudo-class-no-unknown": {
    on: ["base"],
    why: "An unknown pseudo-class invalidates the selector, so the rule never applies.",
    source: "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/selector-pseudo-class-no-unknown/README.md",
  },
  "selector-pseudo-element-allowed-list": {
    off: "An allowed list is a project's own choice, and no list is right for every project.",
  },
  "selector-pseudo-element-colon-notation": {
    off: "Single and double colons work for the legacy pseudo-elements, so the notation is taste.",
  },
  "selector-pseudo-element-disallowed-list": {
    off: "A disallowed list is a project's own choice, and no list is right for every project.",
  },
  "selector-pseudo-element-no-unknown": {
    on: ["base"],
    why: "An unknown pseudo-element invalidates the selector, so the rule never applies.",
    source: "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/selector-pseudo-element-no-unknown/README.md",
  },
  "selector-type-case": {
    off: "HTML element names in selectors are case-insensitive, so case is taste.",
  },
  "selector-type-no-unknown": {
    on: ["base"],
    why: "A misspelt element name in a selector matches nothing, so the rule never applies.",
    options: {
      ignore: {
        value: ["custom-elements"],
        why: "A custom element name holds a hyphen and is valid without being known, as stylelint-config-recommended 19.1.0 sets it.",
      },
    },
    source: "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/selector-type-no-unknown/README.md",
  },
  "shorthand-property-no-redundant-values": {
    off: "`margin: 1px 1px` and `margin: 1px` render the same, so the notation is taste.",
  },
  "string-no-newline": {
    on: ["base"],
    why: "An unescaped newline ends a CSS string early and makes the rest of the declaration or selector invalid.",
    options: {
      ignore: {
        value: ["at-rule-preludes", "declaration-values"],
        why: "The rules at-rule-prelude-no-invalid and declaration-property-value-no-unknown own those places, as stylelint-config-recommended 19.1.0 sets it.",
      },
    },
    source: "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/string-no-newline/README.md",
  },
  "syntax-string-no-invalid": {
    on: ["base"],
    why: "An `@property` whose `syntax` string is invalid is ignored, so the custom property is not registered.",
    source: "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/syntax-string-no-invalid/README.md",
  },
  "time-min-milliseconds": {
    off: "A short duration is a design decision, and the rule cannot tell an instant transition from a typo.",
  },
  "unit-allowed-list": {
    off: "An allowed list is a project's own choice, and no list is right for every project.",
  },
  "unit-disallowed-list": {
    off: "The fix for a banned unit depends on intent, as `100vh` becomes `100svh`, `100dvh` or `100lvh`, so no single message is right everywhere.",
  },
  "unit-layout-mappings": {
    on: ["logical"],
    why: "In a project that ships vertical text, a physical viewport unit such as `vw` measures the wrong axis.",
    primary: {
      value: "flow-relative",
      why: "The `vi` and `vb` units follow the writing mode and are Baseline widely available.",
    },
    source: "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/unit-layout-mappings/README.md",
  },
  "unit-no-unknown": {
    on: ["base"],
    why: "An unknown unit makes the value invalid, and this rule also reads custom property values and media queries, which declaration-property-value-no-unknown skips (checked with stylelint 18.3.0).",
    source: "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/unit-no-unknown/README.md",
  },
  "value-keyword-case": {
    off: "CSS keywords are case-insensitive, so case is taste.",
  },
  "value-keyword-layout-mappings": {
    on: ["logical"],
    why: "In a project that ships right-to-left text, `float: left` and `text-align: left` stay on the left when the text flows from the right.",
    primary: {
      value: "flow-relative",
      why: "Flow-relative keywords such as `inline-start` follow the writing mode.",
    },
    options: {
      ignoreProperties: {
        value: ["resize"],
        why: "Desktop Safari 16 supports `resize: inline` and `resize: block`, but iOS Safari doesn't support `resize` at all. `plugin/use-baseline` still rejects both values after `baselineIgnore` allows the property, so forcing them contradicts it.",
      },
    },
    source: "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/value-keyword-layout-mappings/README.md",
  },
  "value-no-invalid": {
    on: ["base"],
    why: "A value that is invalid whatever its property, such as an unclosed function, drops its declaration.",
    source: "https://github.com/stylelint/stylelint/blob/18.3.0/lib/rules/value-no-invalid/README.md",
  },
  "value-no-vendor-prefix": {
    off: "It flags every prefix autoprefixer knows rather than what the Baseline target lacks, so its fix can remove a prefix a target browser still needs.",
  },
  "value-type-custom-property-required-list": {
    off: "A required list is a project's own choice, and no list is right for every project.",
  },
};

export const baselineDecisions: Readonly<Record<string, StylelintRuleDecision>> = {
  "plugin/use-baseline": {
    on: ["base"],
    why: "A feature outside the project's Baseline target renders nothing in a target browser unless it sits behind `@supports`, and the plugin also reports an `@supports` block that guards only features the target already has.",
    source: "https://github.com/ryo-manba/stylelint-plugin-use-baseline/blob/v1.6.0/README.md",
  },
};
