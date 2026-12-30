<!-- Generated: pnpm --filter coding-kit exec vitest run test/docs.test.ts -u -->

# Oxlint: Vue

The kit has **28** of these rules on and **18** off. A rule's name opens its own docs, with examples.

## ✅ On

| Rule | Runs in | Why it is on |
| --- | --- | --- |
| [no-arrow-functions-in-watch](https://oxc.rs/docs/guide/usage/linter/rules/vue/no-arrow-functions-in-watch) | `vue` | An arrow function has no `this` of its own, so a watcher written as one reads and writes nothing of its component. |
| [no-async-in-computed-properties](https://oxc.rs/docs/guide/usage/linter/rules/vue/no-async-in-computed-properties) | `vue` | A computed property that waits holds a promise, not the value, and what it reads after the first `await` is not tracked. |
| [no-computed-properties-in-data](https://oxc.rs/docs/guide/usage/linter/rules/vue/no-computed-properties-in-data) | `vue` | `data()` runs before the computed properties exist, so the value it copies from one is undefined. |
| [no-deprecated-delete-set](https://oxc.rs/docs/guide/usage/linter/rules/vue/no-deprecated-delete-set) | `vue` | Vue 3 has no `$set`, `$delete`, `Vue.set` or `Vue.delete`, so the call throws when it runs. |
| [no-deprecated-destroyed-lifecycle](https://oxc.rs/docs/guide/usage/linter/rules/vue/no-deprecated-destroyed-lifecycle) | `vue` | Vue 3 never calls `destroyed` or `beforeDestroy`, so the cleanup in them silently stops running; they are `unmounted` and `beforeUnmount` now. |
| [no-deprecated-events-api](https://oxc.rs/docs/guide/usage/linter/rules/vue/no-deprecated-events-api) | `vue` | Vue 3 components have no `$on`, `$off` or `$once`, so an event bus built on them throws when it runs. |
| [no-deprecated-model-definition](https://oxc.rs/docs/guide/usage/linter/rules/vue/no-deprecated-model-definition) | `vue` | Vue 3 ignores the `model` option, so `v-model` on the component looks for `modelValue` and never updates. |
| [no-deprecated-props-default-this](https://oxc.rs/docs/guide/usage/linter/rules/vue/no-deprecated-props-default-this) | `vue` | Vue 3 calls a prop's default function without the component, so `this` in it is undefined. |
| [no-deprecated-vue-config-keycodes](https://oxc.rs/docs/guide/usage/linter/rules/vue/no-deprecated-vue-config-keycodes) | `vue` | Vue 3 ignores `config.keyCodes`, so the key names set there match no key. |
| [no-dupe-keys](https://oxc.rs/docs/guide/usage/linter/rules/vue/no-dupe-keys) | `vue` | A prop, a data field and a method of one name share one key on the component, so one of them hides the others. |
| [no-expose-after-await](https://oxc.rs/docs/guide/usage/linter/rules/vue/no-expose-after-await) | `vue` | What is exposed after an `await` comes too late: a parent's ref already got the component without it. |
| [no-lifecycle-after-await](https://oxc.rs/docs/guide/usage/linter/rules/vue/no-lifecycle-after-await) | `vue` | After an `await` in `setup()` Vue no longer knows which component is being set up, so the hook is never registered. |
| [no-multiple-slot-args](https://oxc.rs/docs/guide/usage/linter/rules/vue/no-multiple-slot-args) | `vue` | A slot that a template compiled takes one object of props, so every argument after the first is dropped. |
| [no-reserved-keys](https://oxc.rs/docs/guide/usage/linter/rules/vue/no-reserved-keys) | `vue` | A `$`-name in `data`, `computed` or `methods` replaces Vue's own, and a `_`-name in `data` is not on `this` at all. |
| [no-reserved-props](https://oxc.rs/docs/guide/usage/linter/rules/vue/no-reserved-props) | `vue` | Vue takes `key` and `ref` for itself, so a prop of that name never receives a value. |
| [no-shared-component-data](https://oxc.rs/docs/guide/usage/linter/rules/vue/no-shared-component-data) | `vue` | `data` as an object is one object for every instance, and Vue 3 no longer accepts it. |
| [no-side-effects-in-computed-properties](https://oxc.rs/docs/guide/usage/linter/rules/vue/no-side-effects-in-computed-properties) | `vue` | A computed property runs when it is read, any number of times or never, so `list.value.sort()` in one reorders the source on every read and can loop. |
| [no-this-in-before-route-enter](https://oxc.rs/docs/guide/usage/linter/rules/vue/no-this-in-before-route-enter) | `vue` | `beforeRouteEnter` runs before the component is made, so `this` in it is undefined. |
| [no-watch-after-await](https://oxc.rs/docs/guide/usage/linter/rules/vue/no-watch-after-await) | `vue` | A watcher made after an `await` in `setup()` belongs to no component, so it keeps running after the component is gone. |
| [prefer-import-from-vue](https://oxc.rs/docs/guide/usage/linter/rules/vue/prefer-import-from-vue) | `vue` | `@vue/reactivity` and the other parts can resolve to a second copy, whose refs the app's own Vue doesn't track. |
| [require-default-export](https://oxc.rs/docs/guide/usage/linter/rules/vue/require-default-export) | `vue` | A component file whose plain `<script>` has no default export renders without any of the script's options, and nothing says so. |
| [require-prop-type-constructor](https://oxc.rs/docs/guide/usage/linter/rules/vue/require-prop-type-constructor) | `vue` | Vue checks a prop against a constructor, so `type: "String"` checks nothing. |
| [require-render-return](https://oxc.rs/docs/guide/usage/linter/rules/vue/require-render-return) | `vue` | A `render` function that returns nothing renders nothing, without an error. |
| [require-slots-as-functions](https://oxc.rs/docs/guide/usage/linter/rules/vue/require-slots-as-functions) | `vue` | In Vue 3 `$slots.default` is a function, so using it as a list of nodes throws. |
| [require-typed-ref](https://oxc.rs/docs/guide/usage/linter/rules/vue/require-typed-ref) | `vue` | `ref()` with no value and no type is a `Ref<any>`, which turns off type checking for all that reads it; no other check here sees that `any`. |
| [return-in-computed-property](https://oxc.rs/docs/guide/usage/linter/rules/vue/return-in-computed-property) | `vue` | A computed property that can end without `return` is undefined there, and the template shows nothing. |
| [return-in-emits-validator](https://oxc.rs/docs/guide/usage/linter/rules/vue/return-in-emits-validator) | `vue` | A validator in `emits` that returns nothing reads as a refusal, so Vue warns about every event. |
| [valid-next-tick](https://oxc.rs/docs/guide/usage/linter/rules/vue/valid-next-tick) | `vue` | `nextTick` that is neither called nor awaited waits for nothing, so the code after it reads the DOM from before the update. |

## Off

| Rule | Why it is off |
| --- | --- |
| [component-definition-name-casing](https://oxc.rs/docs/guide/usage/linter/rules/vue/component-definition-name-casing) | Taste: Vue finds a component registered in either casing, so a finding is a rename with no bug behind it. |
| [define-emits-declaration](https://oxc.rs/docs/guide/usage/linter/rules/vue/define-emits-declaration) | Taste: `defineEmits` with types and with a list or an object declare the same events. |
| [define-props-declaration](https://oxc.rs/docs/guide/usage/linter/rules/vue/define-props-declaration) | Taste: `defineProps` with types and with an object declare the same props. |
| [define-props-destructuring](https://oxc.rs/docs/guide/usage/linter/rules/vue/define-props-destructuring) | Taste: since Vue 3.5 destructured props stay reactive, so both forms work. |
| [max-props](https://oxc.rs/docs/guide/usage/linter/rules/vue/max-props) | It counts props, not problems: a table or a form field has many on purpose, and the default limit is one. |
| [next-tick-style](https://oxc.rs/docs/guide/usage/linter/rules/vue/next-tick-style) | Taste: awaiting `nextTick()` and passing it a callback both run after the update. |
| [no-deprecated-data-object-declaration](https://oxc.rs/docs/guide/usage/linter/rules/vue/no-deprecated-data-object-declaration) | `vue/no-shared-component-data` reports the same object, also in `defineComponent()` and `createApp()`. |
| [no-export-in-script-setup](https://oxc.rs/docs/guide/usage/linter/rules/vue/no-export-in-script-setup) | Vue's compiler refuses it: "&lt;script setup> cannot contain ES module exports". |
| [no-import-compiler-macros](https://oxc.rs/docs/guide/usage/linter/rules/vue/no-import-compiler-macros) | The import does nothing: the compiler removes it and says so while it builds. |
| [no-required-prop-with-default](https://oxc.rs/docs/guide/usage/linter/rules/vue/no-required-prop-with-default) | The type checker makes the parent pass the prop, so its default is only never used. |
| [no-reserved-component-names](https://oxc.rs/docs/guide/usage/linter/rules/vue/no-reserved-component-names) | It also reports a component named `Button` or `Table`, which Vue tells apart from `<button>` by its capital; Vue itself warns about a real clash. |
| [prop-name-casing](https://oxc.rs/docs/guide/usage/linter/rules/vue/prop-name-casing) | Taste: a template may write a prop in either casing, and Vue matches both. |
| [require-default-prop](https://oxc.rs/docs/guide/usage/linter/rules/vue/require-default-prop) | A prop without a default is undefined when it is left out, its type says so, and the type checker makes the code handle that. |
| [require-direct-export](https://oxc.rs/docs/guide/usage/linter/rules/vue/require-direct-export) | Taste: a component exported through a constant is the same component. |
| [require-prop-types](https://oxc.rs/docs/guide/usage/linter/rules/vue/require-prop-types) | The kit's compiler options refuse an untyped value where it is used; `defineProps` with types has them already. |
| [valid-define-emits](https://oxc.rs/docs/guide/usage/linter/rules/vue/valid-define-emits) | Vue's compiler refuses the same mistakes: a local variable in it, types together with an argument, and a second call. |
| [valid-define-options](https://oxc.rs/docs/guide/usage/linter/rules/vue/valid-define-options) | Vue's compiler refuses the same mistakes: a local variable in it, and props or events that have macros of their own. |
| [valid-define-props](https://oxc.rs/docs/guide/usage/linter/rules/vue/valid-define-props) | Vue's compiler refuses the same mistakes: a local variable in it, types together with an argument, and a second call. |
