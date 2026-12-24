<!-- Generated: pnpm --filter coding-kit exec vitest run test/docs.test.ts -u -->

# eslint-plugin-regexp

The kit has **13** of these rules on. A rule's name opens its own docs, with examples.

## ✅ On

| Rule | Runs in | Why it is on |
| --- | --- | --- |
| [no-super-linear-backtracking](https://ota-meshi.github.io/eslint-plugin-regexp/rules/no-super-linear-backtracking.html) | Everywhere | disallow exponential and polynomial backtracking |
| [no-super-linear-move](https://ota-meshi.github.io/eslint-plugin-regexp/rules/no-super-linear-move.html) | Everywhere, not in tests | disallow quantifiers that cause quadratic moves |
| [no-empty-alternative](https://ota-meshi.github.io/eslint-plugin-regexp/rules/no-empty-alternative.html) | Everywhere | disallow alternatives without elements |
| [no-useless-quantifier](https://ota-meshi.github.io/eslint-plugin-regexp/rules/no-useless-quantifier.html) | Everywhere | disallow quantifiers that can be removed |
| [no-dupe-characters-character-class](https://ota-meshi.github.io/eslint-plugin-regexp/rules/no-dupe-characters-character-class.html) | Everywhere | disallow duplicate characters in the RegExp character class |
| [no-misleading-capturing-group](https://ota-meshi.github.io/eslint-plugin-regexp/rules/no-misleading-capturing-group.html) | Everywhere | disallow capturing groups that do not behave as one would expect |
| [no-obscure-range](https://ota-meshi.github.io/eslint-plugin-regexp/rules/no-obscure-range.html) | Everywhere | disallow obscure character ranges |
| [no-contradiction-with-assertion](https://ota-meshi.github.io/eslint-plugin-regexp/rules/no-contradiction-with-assertion.html) | Everywhere | disallow elements that contradict assertions |
| [no-empty-capturing-group](https://ota-meshi.github.io/eslint-plugin-regexp/rules/no-empty-capturing-group.html) | Everywhere | disallow capturing group that captures empty. |
| [no-empty-lookarounds-assertion](https://ota-meshi.github.io/eslint-plugin-regexp/rules/no-empty-lookarounds-assertion.html) | Everywhere | disallow empty lookahead assertion or empty lookbehind assertion |
| [no-potentially-useless-backreference](https://ota-meshi.github.io/eslint-plugin-regexp/rules/no-potentially-useless-backreference.html) | Everywhere | disallow backreferences that reference a group that might not be matched |
| [no-zero-quantifier](https://ota-meshi.github.io/eslint-plugin-regexp/rules/no-zero-quantifier.html) | Everywhere | disallow quantifiers with a maximum of zero |
| [strict](https://ota-meshi.github.io/eslint-plugin-regexp/rules/strict.html) | Everywhere | disallow not strictly valid regular expressions |
