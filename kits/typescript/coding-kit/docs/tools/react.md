<!-- Generated: pnpm --filter coding-kit exec vitest run test/docs.test.ts -u -->

# Oxlint: React

The kit has **33** of these rules on and **52** off. A rule's name opens its own docs, with examples.

## ✅ On

| Rule | Runs in | Why it is on |
| --- | --- | --- |
| [button-has-type](https://oxc.rs/docs/guide/usage/linter/rules/react/button-has-type) | `react` | A &lt;button> without a type submits its enclosing form, so a button meant for a menu or a dialog sends the form. |
| [checked-requires-onchange-or-readonly](https://oxc.rs/docs/guide/usage/linter/rules/react/checked-requires-onchange-or-readonly) | `react` | A checkbox with checked and no onChange or readOnly cannot be toggled, and React logs that it rendered a read-only field. |
| [error-boundaries](https://oxc.rs/docs/guide/usage/linter/rules/react/error-boundaries) | `react` | A try/catch around JSX never sees a child's render error, because the child renders later; only an error boundary catches it. |
| [exhaustive-deps](https://oxc.rs/docs/guide/usage/linter/rules/react/exhaustive-deps) | `react` | A hook dependency list that misses a value it reads runs the effect or memo with a stale value from an earlier render. |
| [forbid-dom-props](https://oxc.rs/docs/guide/usage/linter/rules/react/forbid-dom-props) | `react` | An iframe's srcDoc renders a string as a whole HTML document, an XSS sink that no-danger does not see. |
| [globals](https://oxc.rs/docs/guide/usage/linter/rules/react/globals) | `react` | Writing to a module variable during render makes the output depend on how often React rendered, which Strict Mode and concurrent rendering change. |
| [iframe-missing-sandbox](https://oxc.rs/docs/guide/usage/linter/rules/react/iframe-missing-sandbox) | `react` | An iframe without sandbox runs its page with every permission, and sandbox with both allow-scripts and allow-same-origin lets the framed page remove its own sandbox. |
| [immutability](https://oxc.rs/docs/guide/usage/linter/rules/react/immutability) | `react` | Mutating props, state or a hook's value in place skips React's change check, so the screen keeps showing the old value. |
| [incompatible-library](https://oxc.rs/docs/guide/usage/linter/rules/react/incompatible-library) | `react` | APIs such as TanStack Table's useReactTable expect a re-render on every change, so under React Compiler's memoization the screen stops updating. |
| [jsx-key](https://oxc.rs/docs/guide/usage/linter/rules/react/jsx-key) | `react` | Without a key, React matches list items by position, so state and focus move to the wrong item when the list changes. |
| [jsx-no-comment-textnodes](https://oxc.rs/docs/guide/usage/linter/rules/react/jsx-no-comment-textnodes) | `react` | JSX text that starts with // or /* renders on the page as text instead of being a comment. |
| [jsx-no-script-url](https://oxc.rs/docs/guide/usage/linter/rules/react/jsx-no-script-url) | `react` | A "javascript:" URL is an XSS sink, and React 19 blocks it at runtime, so the link never works. |
| [jsx-props-no-spread-multi](https://oxc.rs/docs/guide/usage/linter/rules/react/jsx-props-no-spread-multi) | `react` | Spreading the same object twice silently overrides every prop written between the two spreads. |
| [no-clone-element](https://oxc.rs/docs/guide/usage/linter/rules/react/no-clone-element) | `react` | React lists cloneElement under its legacy APIs and says it "can lead to fragile code"; pass data through props or context instead. |
| [no-danger](https://oxc.rs/docs/guide/usage/linter/rules/react/no-danger) | `react` | `dangerouslySetInnerHTML` renders a string as HTML, the XSS sink React's escaping exists to avoid; the one module that sanitizes with DOMPurify takes an override() with a reason. |
| [no-danger-with-children](https://oxc.rs/docs/guide/usage/linter/rules/react/no-danger-with-children) | `react` | React throws when an element has both children and dangerouslySetInnerHTML, and this still holds where no-danger is lifted. |
| [no-direct-mutation-state](https://oxc.rs/docs/guide/usage/linter/rules/react/no-direct-mutation-state) | `react` | Writing this.state directly skips a render and a later setState overwrites it; error boundaries are still classes, so this can happen in React 19. |
| [no-react-children](https://oxc.rs/docs/guide/usage/linter/rules/react/no-react-children) | `react` | React lists Children under its legacy APIs and says it "can lead to fragile code"; pass data as props instead. |
| [no-unknown-property](https://oxc.rs/docs/guide/usage/linter/rules/react/no-unknown-property) | `react` | A hyphenated DOM attribute such as stroke-width passes tsc, which allows any hyphenated name, but React expects strokeWidth and warns. |
| [no-unsafe](https://oxc.rs/docs/guide/usage/linter/rules/react/no-unsafe) | `react` | `componentWillMount`, `componentWillReceiveProps` and `componentWillUpdate` are deprecated since React 16.9 and misbehave under concurrent rendering, with or without the UNSAFE_ prefix. |
| [prefer-function-component](https://oxc.rs/docs/guide/usage/linter/rules/react/prefer-function-component) | `react` | React lists class components under its legacy APIs; an error boundary, which React 19 can only write as a class, stays allowed by the rule's default. |
| [preserve-manual-memoization](https://oxc.rs/docs/guide/usage/linter/rules/react/preserve-manual-memoization) | `react` | When React Compiler cannot keep a hand-written useMemo, useCallback or memo, it skips the whole component, so the memoization the code asks for is lost. |
| [purity](https://oxc.rs/docs/guide/usage/linter/rules/react/purity) | `react` | Date.now(), Math.random() or new Date() during render give a different screen for the same props and state, and break hydration and memoization. |
| [refs](https://oxc.rs/docs/guide/usage/linter/rules/react/refs) | `react` | Reading or writing ref.current during render reads a value React may not have attached yet and does not re-render when it changes. |
| [rules-of-hooks](https://oxc.rs/docs/guide/usage/linter/rules/react/rules-of-hooks) | `react` | React keeps hook state by call order, so a hook called conditionally or in a loop reads another hook's state. |
| [set-state-in-effect](https://oxc.rs/docs/guide/usage/linter/rules/react/set-state-in-effect) | `react` | A synchronous setState in an effect renders twice and shows a stale screen first; derive the value during render or use useSyncExternalStore. |
| [set-state-in-render](https://oxc.rs/docs/guide/usage/linter/rules/react/set-state-in-render) | `react` | An unconditional setState during render schedules another render, forever. |
| [static-components](https://oxc.rs/docs/guide/usage/linter/rules/react/static-components) | `react` | A component created during render is a new type every render, so React unmounts it and loses its state and DOM each time. |
| [syntax](https://oxc.rs/docs/guide/usage/linter/rules/react/syntax) | `react` | It reports code React Compiler finds invalid, such as assigning to a const, which throws at runtime. |
| [unsupported-syntax](https://oxc.rs/docs/guide/usage/linter/rules/react/unsupported-syntax) | `react` | `eval` or `with` inside a component makes React Compiler skip it for good, and eval runs strings as code. |
| [use-memo](https://oxc.rs/docs/guide/usage/linter/rules/react/use-memo) | `react` | An async or generator useMemo callback memoizes a promise or iterator instead of the value. |
| [void-dom-elements-no-children](https://oxc.rs/docs/guide/usage/linter/rules/react/void-dom-elements-no-children) | `react` | React throws when a void element such as &lt;img> or &lt;br> gets children, and tsc lets it through (checked with tsrs 7.1.0 and TypeScript 7.0.2). |
| [void-use-memo](https://oxc.rs/docs/guide/usage/linter/rules/react/void-use-memo) | `react` | A useMemo callback that returns nothing, or whose result is unused, is a side effect hidden in render. |

## Off

| Rule | Why it is off |
| --- | --- |
| [capitalized-calls](https://oxc.rs/docs/guide/usage/linter/rules/react/capitalized-calls) | It reports Effect Schema constructors such as Schema.Struct(...) called in a component (oxlint 1.99.0 on a probe file), and the Effect style allows Effect Schema; static-components covers the component-defined-in-render bug. |
| [display-name](https://oxc.rs/docs/guide/usage/linter/rules/react/display-name) | A missing displayName only changes the name React DevTools shows; it changes no behavior. |
| [exhaustive-effect-dependencies](https://oxc.rs/docs/guide/usage/linter/rules/react/exhaustive-effect-dependencies) | `exhaustive-deps` reports the same missing effect dependencies and is in React's recommended preset; this compiler twin is in no preset. |
| [forbid-component-props](https://oxc.rs/docs/guide/usage/linter/rules/react/forbid-component-props) | It has no default list; a project bans its own props via override() in oxlint.config.ts. |
| [forbid-elements](https://oxc.rs/docs/guide/usage/linter/rules/react/forbid-elements) | It has no default list; a project bans its own elements via override() in oxlint.config.ts. |
| [forward-ref-uses-ref](https://oxc.rs/docs/guide/usage/linter/rules/react/forward-ref-uses-ref) | The React layer bans importing forwardRef (React 19 passes ref as a prop), so no forwardRef call is left to check. |
| [function-component-definition](https://oxc.rs/docs/guide/usage/linter/rules/react/function-component-definition) | Declaration, expression and arrow components behave the same; the form is taste. |
| [hook-use-state](https://oxc.rs/docs/guide/usage/linter/rules/react/hook-use-state) | The names of a useState pair are taste. |
| [hooks](https://oxc.rs/docs/guide/usage/linter/rules/react/hooks) | `rules-of-hooks` reports the same conditional and out-of-order hook calls; oxlint's own docs say upstream ships this one disabled for that overlap. |
| [invariant](https://oxc.rs/docs/guide/usage/linter/rules/react/invariant) | It reports bugs inside the React Compiler port, not in the project's code, so the project cannot fix what it reports. |
| [jsx-boolean-value](https://oxc.rs/docs/guide/usage/linter/rules/react/jsx-boolean-value) | `flag` and `flag={true}` are the same prop; the form is taste. |
| [jsx-curly-brace-presence](https://oxc.rs/docs/guide/usage/linter/rules/react/jsx-curly-brace-presence) | `a="x"` and `a={"x"}` are the same prop; the form is taste. |
| [jsx-filename-extension](https://oxc.rs/docs/guide/usage/linter/rules/react/jsx-filename-extension) | The type checker already refuses JSX in a .ts file, and the kit has no .jsx files. |
| [jsx-fragments](https://oxc.rs/docs/guide/usage/linter/rules/react/jsx-fragments) | `<></>` and `<Fragment>` render the same; the form is taste. |
| [jsx-handler-names](https://oxc.rs/docs/guide/usage/linter/rules/react/jsx-handler-names) | Handler naming is taste. |
| [jsx-max-depth](https://oxc.rs/docs/guide/usage/linter/rules/react/jsx-max-depth) | A nesting cap pushes code into extra components without fixing a bug. |
| [jsx-no-constructed-context-values](https://oxc.rs/docs/guide/usage/linter/rules/react/jsx-no-constructed-context-values) | React Compiler 1.0 memoizes an object literal passed as a context value (compiled with babel-plugin-react-compiler 1.0.0 on @babel/core 7.29.19), so it keeps its identity between renders. |
| [jsx-no-duplicate-props](https://oxc.rs/docs/guide/usage/linter/rules/react/jsx-no-duplicate-props) | The type checker owns it (TS17001, "JSX elements cannot have multiple attributes with the same name"). |
| [jsx-no-literals](https://oxc.rs/docs/guide/usage/linter/rules/react/jsx-no-literals) | It asks for a translation call around every string, which only an app with i18n wants. |
| [jsx-no-target-blank](https://oxc.rs/docs/guide/usage/linter/rules/react/jsx-no-target-blank) | The HTML standard makes target="_blank" imply noopener unless rel says opener, and the default referrer policy sends only the origin, so the missing rel it reports leaks nothing today (html.spec.whatwg.org/multipage/links.html, "get an element's noopener"). |
| [jsx-no-undef](https://oxc.rs/docs/guide/usage/linter/rules/react/jsx-no-undef) | The type checker owns it (TS2304, "Cannot find name"). |
| [jsx-no-useless-fragment](https://oxc.rs/docs/guide/usage/linter/rules/react/jsx-no-useless-fragment) | A fragment around one child renders the same DOM; removing it is taste. |
| [jsx-pascal-case](https://oxc.rs/docs/guide/usage/linter/rules/react/jsx-pascal-case) | Component name casing is taste; React only needs the first letter in upper case, which the JSX transform already relies on. |
| [jsx-props-no-spreading](https://oxc.rs/docs/guide/usage/linter/rules/react/jsx-props-no-spreading) | Forwarding props with a spread is how a wrapper component passes them on; banning it forces long prop lists. |
| [memo-dependencies](https://oxc.rs/docs/guide/usage/linter/rules/react/memo-dependencies) | `exhaustive-deps` reports the same missing useMemo and useCallback dependencies and is in React's recommended preset; this compiler twin is in no preset. |
| [no-array-index-key](https://oxc.rs/docs/guide/usage/linter/rules/react/no-array-index-key) | React's docs accept an index key for a list that never reorders (rendering-lists.md line 1146), the rule cannot tell such a list apart, and a fixed list of placeholders has no other key. |
| [no-children-prop](https://oxc.rs/docs/guide/usage/linter/rules/react/no-children-prop) | React renders a children prop the same as nested children; the form is taste. |
| [no-deriving-state-in-effects](https://oxc.rs/docs/guide/usage/linter/rules/react/no-deriving-state-in-effects) | `set-state-in-effect` already reports every synchronous setState in an effect body, which includes each value this rule reports. |
| [no-did-mount-set-state](https://oxc.rs/docs/guide/usage/linter/rules/react/no-did-mount-set-state) | React's docs allow setState in componentDidMount to measure a DOM node before paint (Component.md line 285); it costs a render, not correctness. |
| [no-did-update-set-state](https://oxc.rs/docs/guide/usage/linter/rules/react/no-did-update-set-state) | React's docs allow setState in componentDidUpdate behind a condition (Component.md line 352), and the rule reports guarded calls too. |
| [no-find-dom-node](https://oxc.rs/docs/guide/usage/linter/rules/react/no-find-dom-node) | The type checker owns it (TS2339, react-dom 19 has no findDOMNode). |
| [no-is-mounted](https://oxc.rs/docs/guide/usage/linter/rules/react/no-is-mounted) | The type checker owns it (TS2339, React 19's Component type has no isMounted). |
| [no-multi-comp](https://oxc.rs/docs/guide/usage/linter/rules/react/no-multi-comp) | Several small components in one file is how a page is built; the file split is taste. |
| [no-namespace](https://oxc.rs/docs/guide/usage/linter/rules/react/no-namespace) | The type checker owns it (TS2339, "Property 'svg:circle' does not exist on type 'JSX.IntrinsicElements'"). |
| [no-object-type-as-default-prop](https://oxc.rs/docs/guide/usage/linter/rules/react/no-object-type-as-default-prop) | React Compiler 1.0 memoizes a default such as items = [] (compiled with babel-plugin-react-compiler 1.0.0 on @babel/core 7.29.19), so it keeps its identity between renders. |
| [no-redundant-should-component-update](https://oxc.rs/docs/guide/usage/linter/rules/react/no-redundant-should-component-update) | It is about PureComponent classes, which prefer-function-component already refuses. |
| [no-render-return-value](https://oxc.rs/docs/guide/usage/linter/rules/react/no-render-return-value) | The type checker owns it (TS2339, react-dom 19 has no render). |
| [no-set-state](https://oxc.rs/docs/guide/usage/linter/rules/react/no-set-state) | It bans component state, which React apps need. |
| [no-string-refs](https://oxc.rs/docs/guide/usage/linter/rules/react/no-string-refs) | The type checker owns it (TS2322, a string is not assignable to Ref&lt;T> in @types/react 19). |
| [no-this-in-sfc](https://oxc.rs/docs/guide/usage/linter/rules/react/no-this-in-sfc) | The type checker owns it under strict (TS2683, "'this' implicitly has type 'any'"). |
| [no-unescaped-entities](https://oxc.rs/docs/guide/usage/linter/rules/react/no-unescaped-entities) | The characters it reports, such as ' and >, render as written in JSX text, and its fix replaces them with entities that are harder to read. |
| [no-unstable-nested-components](https://oxc.rs/docs/guide/usage/linter/rules/react/no-unstable-nested-components) | `static-components` reports the same component defined during render and is in React's recommended preset; this one also reports render props that are not components. |
| [no-will-update-set-state](https://oxc.rs/docs/guide/usage/linter/rules/react/no-will-update-set-state) | `no-unsafe` with checkAliases already reports every componentWillUpdate, the only place this rule looks. |
| [only-export-components](https://oxc.rs/docs/guide/usage/linter/rules/react/only-export-components) | It protects Fast Refresh state during development only and changes nothing in a build; TanStack route files export a Route object by design. |
| [prefer-es6-class](https://oxc.rs/docs/guide/usage/linter/rules/react/prefer-es6-class) | It is about createReactClass versus class syntax, and prefer-function-component refuses both. |
| [react-in-jsx-scope](https://oxc.rs/docs/guide/usage/linter/rules/react/react-in-jsx-scope) | The react-jsx transform the React layer sets imports the runtime itself, so no React import is needed. |
| [require-render-return](https://oxc.rs/docs/guide/usage/linter/rules/react/require-render-return) | It is in oxlint's nursery category and checks class render methods, which prefer-function-component refuses outside error boundaries. |
| [rule-suppression](https://oxc.rs/docs/guide/usage/linter/rules/react/rule-suppression) | At oxlint 1.99.0 it reports nothing (its docs say so); `unicorn/no-abusive-eslint-disable` and `reportUnusedDisableDirectives` enforce suppression hygiene. |
| [self-closing-comp](https://oxc.rs/docs/guide/usage/linter/rules/react/self-closing-comp) | `<X></X>` and `<X />` are the same element; the form is taste. |
| [state-in-constructor](https://oxc.rs/docs/guide/usage/linter/rules/react/state-in-constructor) | Where a class initializes state is taste, and prefer-function-component refuses classes outside error boundaries. |
| [style-prop-object](https://oxc.rs/docs/guide/usage/linter/rules/react/style-prop-object) | The type checker owns it (TS2559, a string is not a CSSProperties object). |
| [todo](https://oxc.rs/docs/guide/usage/linter/rules/react/todo) | It reports what the React Compiler port has not implemented yet, not a mistake; its docs call it an off-by-default hint, and an agent would rewrite working code to dodge it. |
