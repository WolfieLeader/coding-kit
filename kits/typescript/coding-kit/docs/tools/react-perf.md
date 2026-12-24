<!-- Generated: pnpm --filter coding-kit exec vitest run test/docs.test.ts -u -->

# Oxlint: React performance

The kit has **0** of these rules on and **4** off. A rule's name opens its own docs, with examples.

## Off

| Rule | Why it is off |
| --- | --- |
| [jsx-no-jsx-as-prop](https://oxc.rs/docs/guide/usage/linter/rules/react_perf/jsx-no-jsx-as-prop) | React Compiler 1.0 memoizes a JSX element passed as a prop, so the child gets the same element until its inputs change. |
| [jsx-no-new-array-as-prop](https://oxc.rs/docs/guide/usage/linter/rules/react_perf/jsx-no-new-array-as-prop) | React Compiler 1.0 memoizes an array literal passed as a prop, so the child gets the same array until its inputs change. |
| [jsx-no-new-function-as-prop](https://oxc.rs/docs/guide/usage/linter/rules/react_perf/jsx-no-new-function-as-prop) | React Compiler 1.0 memoizes an inline function passed as a prop, so the child gets the same function until its inputs change. |
| [jsx-no-new-object-as-prop](https://oxc.rs/docs/guide/usage/linter/rules/react_perf/jsx-no-new-object-as-prop) | React Compiler 1.0 memoizes an object literal passed as a prop, so the child gets the same object until its inputs change. |
