<!-- Generated: pnpm --filter coding-kit exec vitest run test/docs.test.ts -u -->

# Stylelint (CSS)

The kit has **51** of these rules on and **103** off. A rule's name opens its own docs, with examples.

## ✅ On

| Rule | Runs in | Why it is on |
| --- | --- | --- |
| [annotation-no-unknown](https://stylelint.io/user-guide/rules/annotation-no-unknown/) | Everywhere | A misspelt annotation such as a misspelt `!important` makes the browser drop the whole declaration. |
| [at-charset-rule-no-invalid](https://stylelint.io/user-guide/rules/at-charset-rule-no-invalid/) | Everywhere | A `@charset` that is not the first thing in the file, or not in its exact form, is ignored by the browser. |
| [at-rule-descriptor-no-unknown](https://stylelint.io/user-guide/rules/at-rule-descriptor-no-unknown/) | Everywhere | The browser ignores a descriptor its at-rule does not define, such as a misspelt `font-display` in `@font-face`. |
| [at-rule-descriptor-value-no-unknown](https://stylelint.io/user-guide/rules/at-rule-descriptor-value-no-unknown/) | Everywhere | The browser ignores a descriptor whose value its at-rule does not accept, such as `font-display: quick`. |
| [at-rule-no-deprecated](https://stylelint.io/user-guide/rules/at-rule-no-deprecated/) | Everywhere | A removed at-rule such as `@viewport` or `@nest` is ignored together with everything inside it. |
| [at-rule-no-unknown](https://stylelint.io/user-guide/rules/at-rule-no-unknown/) | Everywhere | The browser drops an at-rule it does not know together with its block, so a typo silently removes styles. |
| [at-rule-prelude-no-invalid](https://stylelint.io/user-guide/rules/at-rule-prelude-no-invalid/) | Everywhere | An invalid prelude invalidates the whole at-rule block, as MDN's CSS error handling guide describes. |
| [block-no-empty](https://stylelint.io/user-guide/rules/block-no-empty/) | Everywhere | An empty block styles nothing; it is unfinished work or a leftover, and deleting it changes no rendering. |
| [color-no-invalid-hex](https://stylelint.io/user-guide/rules/color-no-invalid-hex/) | Everywhere | An invalid hex color drops its declaration, and this rule also reads custom property values, which declaration-property-value-no-unknown skips (checked with stylelint 18.3.0). |
| [custom-property-no-missing-var-function](https://stylelint.io/user-guide/rules/custom-property-no-missing-var-function/) | Everywhere | A custom property used without `var()`, as in `color: --brand`, is an invalid value the browser drops. |
| [declaration-block-no-duplicate-custom-properties](https://stylelint.io/user-guide/rules/declaration-block-no-duplicate-custom-properties/) | Everywhere | The second custom property of the same name overrides the first, so the first is dead code or a mistake. |
| [declaration-block-no-duplicate-properties](https://stylelint.io/user-guide/rules/declaration-block-no-duplicate-properties/) | Everywhere | A later property of the same name overrides the earlier one, so the earlier one is dead code or a mistake. |
| [declaration-block-no-shorthand-property-overrides](https://stylelint.io/user-guide/rules/declaration-block-no-shorthand-property-overrides/) | Everywhere | A shorthand after its longhand resets the longhand, so the longhand is dead code or a mistake. |
| [declaration-property-value-disallowed-list](https://stylelint.io/user-guide/rules/declaration-property-value-disallowed-list/) | `motion` | Transitioning `all` (explicitly or by omitting the property name in `transition`) animates layout properties on every state change and causes jank; name explicit properties such as `transform` and `opacity`. |
| [declaration-property-value-keyword-no-deprecated](https://stylelint.io/user-guide/rules/declaration-property-value-keyword-no-deprecated/) | Everywhere | A removed keyword, such as a deprecated system color like `ThreeDDarkShadow`, invalidates its declaration. |
| [declaration-property-value-no-unknown](https://stylelint.io/user-guide/rules/declaration-property-value-no-unknown/) | Everywhere | The browser ignores a declaration whose value its property does not accept, such as `width: 10` without a unit. |
| [font-family-no-duplicate-names](https://stylelint.io/user-guide/rules/font-family-no-duplicate-names/) | Everywhere | A font family named twice is a copy mistake, and the second name never applies. |
| [font-family-no-missing-generic-family-keyword](https://stylelint.io/user-guide/rules/font-family-no-missing-generic-family-keyword/) | Everywhere | Without a generic family the browser falls back to its default font when the named fonts fail to load. |
| [function-calc-no-unspaced-operator](https://stylelint.io/user-guide/rules/function-calc-no-unspaced-operator/) | Everywhere | `calc(1px+2px)` is invalid because `+` and `-` need spaces around them, and the browser drops the declaration. |
| [function-linear-gradient-no-nonstandard-direction](https://stylelint.io/user-guide/rules/function-linear-gradient-no-nonstandard-direction/) | Everywhere | A prefixed-era direction such as `linear-gradient(top, ...)` is invalid unprefixed, and this rule also reads custom property values, which declaration-property-value-no-unknown skips (checked with stylelint 18.3.0). |
| [function-no-unknown](https://stylelint.io/user-guide/rules/function-no-unknown/) | Everywhere | An unknown function makes its value invalid, and this rule also reads custom property values, which declaration-property-value-no-unknown skips (checked with stylelint 18.3.0). |
| [keyframe-block-no-duplicate-selectors](https://stylelint.io/user-guide/rules/keyframe-block-no-duplicate-selectors/) | Everywhere | A keyframe selector written twice in one `@keyframes` block is a copy mistake, and the first is overridden. |
| [keyframe-declaration-no-important](https://stylelint.io/user-guide/rules/keyframe-declaration-no-important/) | Everywhere | Browsers ignore a declaration marked `!important` inside a keyframe. |
| [media-feature-name-no-unknown](https://stylelint.io/user-guide/rules/media-feature-name-no-unknown/) | Everywhere | A media query with an unknown feature never matches, so its styles never apply. |
| [media-feature-name-value-no-unknown](https://stylelint.io/user-guide/rules/media-feature-name-value-no-unknown/) | Everywhere | A media feature with a value it does not accept never matches, so its styles never apply. |
| [media-query-no-invalid](https://stylelint.io/user-guide/rules/media-query-no-invalid/) | Everywhere | An invalid media query is treated as `not all`, so its styles never apply. |
| [media-type-no-deprecated](https://stylelint.io/user-guide/rules/media-type-no-deprecated/) | Everywhere | Deprecated media types such as `tv` and `handheld` match nothing in current browsers. |
| [named-grid-areas-no-invalid](https://stylelint.io/user-guide/rules/named-grid-areas-no-invalid/) | Everywhere | Grid areas that are not rectangles, or rows of different lengths, make the whole `grid-template-areas` declaration invalid. |
| [nesting-selector-no-missing-scoping-root](https://stylelint.io/user-guide/rules/nesting-selector-no-missing-scoping-root/) | Everywhere | A `&` with no parent rule resolves to the root element, so it styles the whole page by mistake. |
| [no-duplicate-at-import-rules](https://stylelint.io/user-guide/rules/no-duplicate-at-import-rules/) | Everywhere | Importing the same file twice loads its rules twice, and the second copy wins the cascade over rules written between them. |
| [no-invalid-double-slash-comments](https://stylelint.io/user-guide/rules/no-invalid-double-slash-comments/) | Everywhere | CSS has no `//` comments, so the browser reads `// text` as part of the next declaration or selector and drops it. |
| [no-invalid-position-at-import-rule](https://stylelint.io/user-guide/rules/no-invalid-position-at-import-rule/) | Everywhere | Browsers ignore an `@import` that comes after any rule other than `@charset` and `@layer` statements. |
| [no-invalid-position-declaration](https://stylelint.io/user-guide/rules/no-invalid-position-declaration/) | Everywhere | A declaration outside any rule or at-rule block applies to nothing. |
| [no-irregular-whitespace](https://stylelint.io/user-guide/rules/no-irregular-whitespace/) | Everywhere | A non-breaking or zero-width space looks like a space but is not CSS whitespace, so it breaks the selector or value it sits in. |
| [property-layout-mappings](https://stylelint.io/user-guide/rules/property-layout-mappings/) | `logical` | In a project that ships right-to-left or vertical text, a physical property such as `margin-left` stays on the left when the text flows from the right. |
| [property-no-deprecated](https://stylelint.io/user-guide/rules/property-no-deprecated/) | Everywhere | A removed property invalidates its declaration, and a deprecated one such as `word-wrap` has a standard replacement. |
| [property-no-unknown](https://stylelint.io/user-guide/rules/property-no-unknown/) | Everywhere | The browser ignores a property it does not know, so a typo silently removes the declaration. |
| [selector-anb-no-unmatchable](https://stylelint.io/user-guide/rules/selector-anb-no-unmatchable/) | Everywhere | An `An+B` argument that is always 0, such as `:nth-child(0n)`, matches no element, so the rule never applies. |
| [selector-no-deprecated](https://stylelint.io/user-guide/rules/selector-no-deprecated/) | Everywhere | A removed selector such as `::shadow` invalidates the whole rule it sits in. |
| [selector-no-invalid](https://stylelint.io/user-guide/rules/selector-no-invalid/) | Everywhere | One invalid selector in a selector list invalidates the whole rule, so every selector in the list stops applying. |
| [selector-no-unmatchable](https://stylelint.io/user-guide/rules/selector-no-unmatchable/) | Everywhere | A selector no element can match, such as `label:enabled`, makes the rule dead code. |
| [selector-pseudo-class-no-unknown](https://stylelint.io/user-guide/rules/selector-pseudo-class-no-unknown/) | Everywhere | An unknown pseudo-class invalidates the selector, so the rule never applies. |
| [selector-pseudo-element-no-unknown](https://stylelint.io/user-guide/rules/selector-pseudo-element-no-unknown/) | Everywhere | An unknown pseudo-element invalidates the selector, so the rule never applies. |
| [selector-type-no-unknown](https://stylelint.io/user-guide/rules/selector-type-no-unknown/) | Everywhere | A misspelt element name in a selector matches nothing, so the rule never applies. |
| [string-no-newline](https://stylelint.io/user-guide/rules/string-no-newline/) | Everywhere | An unescaped newline ends a CSS string early and makes the rest of the declaration or selector invalid. |
| [syntax-string-no-invalid](https://stylelint.io/user-guide/rules/syntax-string-no-invalid/) | Everywhere | An `@property` whose `syntax` string is invalid is ignored, so the custom property is not registered. |
| [unit-layout-mappings](https://stylelint.io/user-guide/rules/unit-layout-mappings/) | `logical` | In a project that ships vertical text, a physical viewport unit such as `vw` measures the wrong axis. |
| [unit-no-unknown](https://stylelint.io/user-guide/rules/unit-no-unknown/) | Everywhere | An unknown unit makes the value invalid, and this rule also reads custom property values and media queries, which declaration-property-value-no-unknown skips (checked with stylelint 18.3.0). |
| [value-keyword-layout-mappings](https://stylelint.io/user-guide/rules/value-keyword-layout-mappings/) | `logical` | In a project that ships right-to-left text, `float: left` and `text-align: left` stay on the left when the text flows from the right. |
| [value-no-invalid](https://stylelint.io/user-guide/rules/value-no-invalid/) | Everywhere | A value that is invalid whatever its property, such as an unclosed function, drops its declaration. |
| [plugin/use-baseline](https://github.com/ryo-manba/stylelint-plugin-use-baseline#readme) | Everywhere | A feature outside the project's Baseline target renders nothing in a target browser unless it sits behind `@supports`, and the plugin also reports an `@supports` block that guards only features the target already has. |

## Off

| Rule | Why it is off |
| --- | --- |
| [alpha-value-notation](https://stylelint.io/user-guide/rules/alpha-value-notation/) | Number and percentage alpha values render the same, so the notation is taste. |
| [at-rule-allowed-list](https://stylelint.io/user-guide/rules/at-rule-allowed-list/) | An allowed list is a project's own choice, and no list is right for every project. |
| [at-rule-disallowed-list](https://stylelint.io/user-guide/rules/at-rule-disallowed-list/) | A disallowed list is a project's own choice, and no list is right for every project. |
| [at-rule-empty-line-before](https://stylelint.io/user-guide/rules/at-rule-empty-line-before/) | Empty lines are oxfmt's to place. |
| [at-rule-no-vendor-prefix](https://stylelint.io/user-guide/rules/at-rule-no-vendor-prefix/) | It flags every prefix autoprefixer knows rather than what the Baseline target lacks, so its fix can remove a prefix a target browser still needs. |
| [at-rule-property-required-list](https://stylelint.io/user-guide/rules/at-rule-property-required-list/) | A required list is a project's own choice, and no list is right for every project. |
| [block-no-redundant-nested-style-rules](https://stylelint.io/user-guide/rules/block-no-redundant-nested-style-rules/) | A redundant `& { }` wrapper renders the same as its contents, so removing it is churn. |
| [color-function-alias-notation](https://stylelint.io/user-guide/rules/color-function-alias-notation/) | `rgb()` and `rgba()` are aliases that render the same, so the choice is taste. |
| [color-function-notation](https://stylelint.io/user-guide/rules/color-function-notation/) | Modern and legacy color syntax render the same, so the notation is taste. |
| [color-hex-alpha](https://stylelint.io/user-guide/rules/color-hex-alpha/) | Whether a hex color carries an alpha channel is a design decision, not a defect. |
| [color-hex-length](https://stylelint.io/user-guide/rules/color-hex-length/) | Short and long hex colors render the same, so the notation is taste. |
| [color-named](https://stylelint.io/user-guide/rules/color-named/) | Named and hex colors render the same, so the notation is taste. |
| [color-no-hex](https://stylelint.io/user-guide/rules/color-no-hex/) | Hex colors are valid in every browser, and banning them is a design-system choice. |
| [comment-empty-line-before](https://stylelint.io/user-guide/rules/comment-empty-line-before/) | Empty lines are oxfmt's to place. |
| [comment-no-empty](https://stylelint.io/user-guide/rules/comment-no-empty/) | An empty comment changes nothing a browser does, so removing it is churn. |
| [comment-pattern](https://stylelint.io/user-guide/rules/comment-pattern/) | Comment wording is taste, and a pattern rule moves information somewhere worse. |
| [comment-whitespace-inside](https://stylelint.io/user-guide/rules/comment-whitespace-inside/) | Whitespace inside comments is oxfmt's to place, and Docusaurus turns it off because it breaks `/*rtl:raw:` directives. |
| [comment-word-disallowed-list](https://stylelint.io/user-guide/rules/comment-word-disallowed-list/) | A disallowed word list is a project's own choice, and a ban on `TODO` makes agents delete the note instead of the work. |
| [container-name-pattern](https://stylelint.io/user-guide/rules/container-name-pattern/) | Naming is taste. |
| [custom-media-pattern](https://stylelint.io/user-guide/rules/custom-media-pattern/) | Naming is taste. |
| [custom-property-empty-line-before](https://stylelint.io/user-guide/rules/custom-property-empty-line-before/) | Empty lines are oxfmt's to place. |
| [custom-property-pattern](https://stylelint.io/user-guide/rules/custom-property-pattern/) | Naming is taste. |
| [declaration-block-no-redundant-longhand-properties](https://stylelint.io/user-guide/rules/declaration-block-no-redundant-longhand-properties/) | Merging longhands into a shorthand resets the sub-properties it does not name, so the fix can change rendering; 13 of 64 surveyed stylelint configs turn it off. |
| [declaration-empty-line-before](https://stylelint.io/user-guide/rules/declaration-empty-line-before/) | Empty lines are oxfmt's to place. |
| [declaration-no-important](https://stylelint.io/user-guide/rules/declaration-no-important/) | `!important` is how a declaration outranks cascade layers and how reduced-motion resets win, so removing it breaks correct code. |
| [declaration-property-custom-property-allowed-list](https://stylelint.io/user-guide/rules/declaration-property-custom-property-allowed-list/) | An allowed list is a project's own choice, and no list is right for every project. |
| [declaration-property-max-values](https://stylelint.io/user-guide/rules/declaration-property-max-values/) | A cap on values is a size cap, and the kit keeps none for CSS. |
| [declaration-property-unit-allowed-list](https://stylelint.io/user-guide/rules/declaration-property-unit-allowed-list/) | An allowed list is a project's own choice, and no list is right for every project. |
| [declaration-property-unit-disallowed-list](https://stylelint.io/user-guide/rules/declaration-property-unit-disallowed-list/) | A disallowed list is a project's own choice, and no list is right for every project. |
| [declaration-property-value-allowed-list](https://stylelint.io/user-guide/rules/declaration-property-value-allowed-list/) | An allowed list is a project's own choice, and no list is right for every project. |
| [display-notation](https://stylelint.io/user-guide/rules/display-notation/) | Short and full `display` values render the same, so the notation is taste. |
| [font-family-name-quotes](https://stylelint.io/user-guide/rules/font-family-name-quotes/) | Quoting font family names is taste, and oxfmt keeps what is written. |
| [font-weight-notation](https://stylelint.io/user-guide/rules/font-weight-notation/) | Numeric and named font weights render the same, so the notation is taste. |
| [function-allowed-list](https://stylelint.io/user-guide/rules/function-allowed-list/) | An allowed list is a project's own choice, and no list is right for every project. |
| [function-disallowed-list](https://stylelint.io/user-guide/rules/function-disallowed-list/) | A disallowed list is a project's own choice, and no list is right for every project. |
| [function-name-case](https://stylelint.io/user-guide/rules/function-name-case/) | Function names are case-insensitive, so case is oxfmt's or taste. |
| [function-url-no-scheme-relative](https://stylelint.io/user-guide/rules/function-url-no-scheme-relative/) | A scheme-relative URL loads over HTTPS on an HTTPS page, so it is a defect only on plain HTTP pages, which the kit does not target. |
| [function-url-quotes](https://stylelint.io/user-guide/rules/function-url-quotes/) | Quoting URLs is taste, and oxfmt keeps what is written. |
| [function-url-scheme-allowed-list](https://stylelint.io/user-guide/rules/function-url-scheme-allowed-list/) | An allowed list is a project's own choice, and no list is right for every project. |
| [function-url-scheme-disallowed-list](https://stylelint.io/user-guide/rules/function-url-scheme-disallowed-list/) | A disallowed list is a project's own choice, and no list is right for every project. |
| [hue-degree-notation](https://stylelint.io/user-guide/rules/hue-degree-notation/) | Number and angle hues render the same, so the notation is taste. |
| [import-notation](https://stylelint.io/user-guide/rules/import-notation/) | String and `url()` imports load the same file, so the notation is taste. |
| [keyframe-selector-notation](https://stylelint.io/user-guide/rules/keyframe-selector-notation/) | `from` and `0%` mean the same, so the notation is taste. |
| [keyframes-name-pattern](https://stylelint.io/user-guide/rules/keyframes-name-pattern/) | Naming is taste. |
| [layer-name-pattern](https://stylelint.io/user-guide/rules/layer-name-pattern/) | Naming is taste. |
| [length-zero-no-unit](https://stylelint.io/user-guide/rules/length-zero-no-unit/) | `0px` and `0` render the same, so the notation is taste. |
| [lightness-notation](https://stylelint.io/user-guide/rules/lightness-notation/) | Number and percentage lightness render the same, so the notation is taste. |
| [max-nesting-depth](https://stylelint.io/user-guide/rules/max-nesting-depth/) | A depth cap is a size cap, and the kit keeps none for CSS; native nesting is Baseline widely available. |
| [media-feature-name-allowed-list](https://stylelint.io/user-guide/rules/media-feature-name-allowed-list/) | An allowed list is a project's own choice, and no list is right for every project. |
| [media-feature-name-disallowed-list](https://stylelint.io/user-guide/rules/media-feature-name-disallowed-list/) | A disallowed list is a project's own choice, and no list is right for every project. |
| [media-feature-name-no-vendor-prefix](https://stylelint.io/user-guide/rules/media-feature-name-no-vendor-prefix/) | It flags every prefix autoprefixer knows rather than what the Baseline target lacks, so its fix can remove a prefix a target browser still needs. |
| [media-feature-name-unit-allowed-list](https://stylelint.io/user-guide/rules/media-feature-name-unit-allowed-list/) | An allowed list is a project's own choice, and no list is right for every project. |
| [media-feature-name-value-allowed-list](https://stylelint.io/user-guide/rules/media-feature-name-value-allowed-list/) | An allowed list is a project's own choice, and no list is right for every project. |
| [media-feature-range-notation](https://stylelint.io/user-guide/rules/media-feature-range-notation/) | Range and prefix notation match the same, and range notation is already Baseline widely available, so the choice is taste. |
| [no-descending-specificity](https://stylelint.io/user-guide/rules/no-descending-specificity/) | It compares selectors that match different elements and is the rule surveyed configs turn off most, 26 of 64. |
| [no-duplicate-selectors](https://stylelint.io/user-guide/rules/no-duplicate-selectors/) | Merging two rules with the same selector moves one past the rules between them, which changes the cascade; 11 of 64 surveyed configs turn it off. |
| [no-empty-source](https://stylelint.io/user-guide/rules/no-empty-source/) | An empty stylesheet styles nothing and breaks nothing, and surveyed projects keep empty files as placeholders. |
| [no-unknown-animations](https://stylelint.io/user-guide/rules/no-unknown-animations/) | Stylelint reads one file at a time, so it reports every animation whose `@keyframes` live in another stylesheet. |
| [no-unknown-custom-media](https://stylelint.io/user-guide/rules/no-unknown-custom-media/) | `@custom-media` works in no browser, and plugin/use-baseline already reports it. |
| [no-unknown-custom-properties](https://stylelint.io/user-guide/rules/no-unknown-custom-properties/) | Stylelint reads one file at a time, so it reports every custom property set in another stylesheet, a style attribute or script. |
| [number-max-precision](https://stylelint.io/user-guide/rules/number-max-precision/) | Decimal places are taste, and a cap rounds values a design tool exported. |
| [property-allowed-list](https://stylelint.io/user-guide/rules/property-allowed-list/) | An allowed list is a project's own choice, and no list is right for every project. |
| [property-disallowed-list](https://stylelint.io/user-guide/rules/property-disallowed-list/) | A disallowed list is a project's own choice, and no list is right for every project. |
| [property-no-vendor-prefix](https://stylelint.io/user-guide/rules/property-no-vendor-prefix/) | It flags every prefix autoprefixer knows rather than what the Baseline target lacks, so it asks to remove `-webkit-user-select` while plugin/use-baseline reports `user-select` as not widely available (checked with stylelint 18.3.0). |
| [relative-selector-nesting-notation](https://stylelint.io/user-guide/rules/relative-selector-nesting-notation/) | Explicit and implicit `&` render the same, so the notation is taste. |
| [rule-empty-line-before](https://stylelint.io/user-guide/rules/rule-empty-line-before/) | Empty lines are oxfmt's to place. |
| [rule-nesting-at-rule-required-list](https://stylelint.io/user-guide/rules/rule-nesting-at-rule-required-list/) | A required list is a project's own choice, and no list is right for every project. |
| [rule-selector-property-disallowed-list](https://stylelint.io/user-guide/rules/rule-selector-property-disallowed-list/) | A disallowed list is a project's own choice, and no list is right for every project. |
| [selector-attribute-name-disallowed-list](https://stylelint.io/user-guide/rules/selector-attribute-name-disallowed-list/) | A disallowed list is a project's own choice, and no list is right for every project. |
| [selector-attribute-operator-allowed-list](https://stylelint.io/user-guide/rules/selector-attribute-operator-allowed-list/) | An allowed list is a project's own choice, and no list is right for every project. |
| [selector-attribute-operator-disallowed-list](https://stylelint.io/user-guide/rules/selector-attribute-operator-disallowed-list/) | A disallowed list is a project's own choice, and no list is right for every project. |
| [selector-attribute-quotes](https://stylelint.io/user-guide/rules/selector-attribute-quotes/) | Quoting attribute values is taste, and oxfmt keeps what is written. |
| [selector-class-pattern](https://stylelint.io/user-guide/rules/selector-class-pattern/) | Naming is taste, and surveyed configs turn this rule off second most, 20 of 64. |
| [selector-combinator-allowed-list](https://stylelint.io/user-guide/rules/selector-combinator-allowed-list/) | An allowed list is a project's own choice, and no list is right for every project. |
| [selector-combinator-disallowed-list](https://stylelint.io/user-guide/rules/selector-combinator-disallowed-list/) | A disallowed list is a project's own choice, and no list is right for every project. |
| [selector-disallowed-list](https://stylelint.io/user-guide/rules/selector-disallowed-list/) | A disallowed list is a project's own choice, and no list is right for every project. |
| [selector-id-pattern](https://stylelint.io/user-guide/rules/selector-id-pattern/) | Naming is taste. |
| [selector-max-attribute](https://stylelint.io/user-guide/rules/selector-max-attribute/) | A cap on attribute selectors is a size cap, and the kit keeps none for CSS. |
| [selector-max-class](https://stylelint.io/user-guide/rules/selector-max-class/) | A cap on classes is a size cap, and the kit keeps none for CSS. |
| [selector-max-combinators](https://stylelint.io/user-guide/rules/selector-max-combinators/) | A cap on combinators is a size cap, and the kit keeps none for CSS. |
| [selector-max-compound-selectors](https://stylelint.io/user-guide/rules/selector-max-compound-selectors/) | A cap on compound selectors is a size cap, and the kit keeps none for CSS. |
| [selector-max-id](https://stylelint.io/user-guide/rules/selector-max-id/) | ID selectors are valid, cascade layers now settle specificity fights, and a cap is a design-system choice. |
| [selector-max-pseudo-class](https://stylelint.io/user-guide/rules/selector-max-pseudo-class/) | A cap on pseudo-classes is a size cap, and the kit keeps none for CSS. |
| [selector-max-specificity](https://stylelint.io/user-guide/rules/selector-max-specificity/) | A specificity cap is a size cap, and cascade layers settle the fights it guards against. |
| [selector-max-type](https://stylelint.io/user-guide/rules/selector-max-type/) | A cap on type selectors is a size cap, and the kit keeps none for CSS. |
| [selector-max-universal](https://stylelint.io/user-guide/rules/selector-max-universal/) | A cap on universal selectors is a size cap, and the kit keeps none for CSS. |
| [selector-nested-pattern](https://stylelint.io/user-guide/rules/selector-nested-pattern/) | Naming is taste. |
| [selector-no-qualifying-type](https://stylelint.io/user-guide/rules/selector-no-qualifying-type/) | Qualifying a class by type is valid, and banning it is a methodology choice. |
| [selector-no-vendor-prefix](https://stylelint.io/user-guide/rules/selector-no-vendor-prefix/) | It flags every prefix autoprefixer knows rather than what the Baseline target lacks, so its fix can remove a prefix a target browser still needs. |
| [selector-not-notation](https://stylelint.io/user-guide/rules/selector-not-notation/) | Simple and complex `:not()` match the same in every Baseline browser, so the notation is taste. |
| [selector-pseudo-class-allowed-list](https://stylelint.io/user-guide/rules/selector-pseudo-class-allowed-list/) | An allowed list is a project's own choice, and no list is right for every project. |
| [selector-pseudo-class-disallowed-list](https://stylelint.io/user-guide/rules/selector-pseudo-class-disallowed-list/) | A disallowed list is a project's own choice, and no list is right for every project. |
| [selector-pseudo-element-allowed-list](https://stylelint.io/user-guide/rules/selector-pseudo-element-allowed-list/) | An allowed list is a project's own choice, and no list is right for every project. |
| [selector-pseudo-element-colon-notation](https://stylelint.io/user-guide/rules/selector-pseudo-element-colon-notation/) | Single and double colons work for the legacy pseudo-elements, so the notation is taste. |
| [selector-pseudo-element-disallowed-list](https://stylelint.io/user-guide/rules/selector-pseudo-element-disallowed-list/) | A disallowed list is a project's own choice, and no list is right for every project. |
| [selector-type-case](https://stylelint.io/user-guide/rules/selector-type-case/) | HTML element names in selectors are case-insensitive, so case is taste. |
| [shorthand-property-no-redundant-values](https://stylelint.io/user-guide/rules/shorthand-property-no-redundant-values/) | `margin: 1px 1px` and `margin: 1px` render the same, so the notation is taste. |
| [time-min-milliseconds](https://stylelint.io/user-guide/rules/time-min-milliseconds/) | A short duration is a design decision, and the rule cannot tell an instant transition from a typo. |
| [unit-allowed-list](https://stylelint.io/user-guide/rules/unit-allowed-list/) | An allowed list is a project's own choice, and no list is right for every project. |
| [unit-disallowed-list](https://stylelint.io/user-guide/rules/unit-disallowed-list/) | The fix for a banned unit depends on intent, as `100vh` becomes `100svh`, `100dvh` or `100lvh`, so no single message is right everywhere. |
| [value-keyword-case](https://stylelint.io/user-guide/rules/value-keyword-case/) | CSS keywords are case-insensitive, so case is taste. |
| [value-no-vendor-prefix](https://stylelint.io/user-guide/rules/value-no-vendor-prefix/) | It flags every prefix autoprefixer knows rather than what the Baseline target lacks, so its fix can remove a prefix a target browser still needs. |
| [value-type-custom-property-required-list](https://stylelint.io/user-guide/rules/value-type-custom-property-required-list/) | A required list is a project's own choice, and no list is right for every project. |
