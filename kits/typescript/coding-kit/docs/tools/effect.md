<!-- Generated: pnpm --filter coding-kit exec vitest run test/docs.test.ts -u -->

# Effect (@effect/tsgo)

The kit has **48** of these rules on and **114** off. A rule's name opens its own docs, with examples.

## ✅ On

| Rule | Runs in | Why it is on |
| --- | --- | --- |
| [abortControllerInEffect](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/abort-controller-in-effect.md) | `effect` | A hand-made AbortController is not tied to fiber interruption, so an interrupted Effect leaves the request running; `Effect.abortSignal` is. |
| [anyUnknownInErrorContext](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/any-unknown-in-error-context.md) | `effect` | `any` in the requirements channel turns off `missingEffectContext`, and an `unknown` error cannot be handled by tag. |
| [apiStabilityLeak](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/api-stability-leak.md) | `library` | A library export whose type exposes an unstable or experimental Effect type breaks its importers when that type changes in a patch release. |
| [catchUnfailableEffect](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/catch-unfailable-effect.md) | `effect` | Error handling on an Effect that cannot fail is dead code, or the error type was widened away. |
| [classSelfMismatch](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/class-self-mismatch.md) | `effect` | A `Self` type parameter that names another class makes the service or schema resolve to the wrong type. |
| [duplicatePackage](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/duplicate-package.md) | `effect` | Two versions of an Effect package give two copies of each service tag and type, which do not match each other. |
| [effectFnImplicitAny](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/effect-fn-implicit-any.md) | `effect` | An unannotated `Effect.fn` parameter is `any`, which `noImplicitAny` does not see through the call. |
| [effectGenUsesAdapter](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/effect-gen-uses-adapter.md) | `effect` | The adapter parameter of `Effect.gen` is deprecated and goes away. |
| [effectInFailure](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/effect-in-failure.md) | `effect` | An Effect in the failure channel is a description of work that never runs when the failure is handled. |
| [effectInVoidSuccess](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/effect-in-void-success.md) | `effect` | An Effect returned where the success is void is dropped without running. |
| [effectTryWithoutCatch](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/effect-try-without-catch.md) | `effect` | `Effect.try` without `catch` fails with a generic error, so callers cannot tell its failures apart. |
| [emptySchemaStructInTool](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/empty-schema-struct-in-tool.md) | `effect` | `Schema.Struct({})` as AI tool parameters breaks structured-output schema generation for some providers. |
| [errorPayloadShadowsName](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/error-payload-shadows-name.md) | `effect` | A payload field called `name` replaces the error's own name, so logs and tag checks see the wrong one. |
| [floatingEffect](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/floating-effect.md) | `effect` | An Effect that is neither yielded nor assigned never runs, so the work it describes silently does not happen. |
| [floatingEffectInVitest](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/floating-effect-in-vitest.md) | `effect` | An Effect returned from a plain Vitest callback is never run, so the test passes without testing anything. |
| [genericEffectServices](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/generic-effect-services.md) | `effect` | A service with type parameters cannot be told apart at run time, so two instances share one tag. |
| [globalDateInEffect](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/global-date-in-effect.md) | `effect` | `Date.now()` inside Effect code reads the real clock, so `TestClock` cannot control the test; `Clock` and `DateTime` can. |
| [globalErrorInEffectCatch](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/global-error-in-effect-catch.md) | `effect` | A catch handler that returns the global `Error` erases the typed error, so callers can no longer handle it by tag. |
| [globalErrorInEffectFailure](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/global-error-in-effect-failure.md) | `effect` | The global `Error` in a failure channel cannot be handled by tag, which typed errors exist for. |
| [globalFetchInEffect](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/global-fetch-in-effect.md) | `effect` | Effect code should call outbound HTTP through `HttpClient` (`effect/http`) so requests automatically inherit fiber interruption, deadlines, tracing, and test layers. |
| [globalTimersInEffect](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/global-timers-in-effect.md) | `effect` | `setTimeout` inside Effect code escapes interruption and `TestClock`; `Effect.sleep` and `Schedule` do not. |
| [layerMergeAllWithDependencies](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/layer-merge-all-with-dependencies.md) | `effect` | `Layer.mergeAll` builds its layers side by side, so one that needs another's service fails to build. |
| [lazyPromiseInEffectSync](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/lazy-promise-in-effect-sync.md) | `effect` | `Effect.sync` returning a promise ends before the promise settles, and its rejection is lost. |
| [missingEffectContext](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/missing-effect-context.md) | `effect` | An Effect whose requirements are not provided fails at run time with a missing service. |
| [missingEffectError](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/missing-effect-error.md) | `effect` | An Effect whose error type is not handled where the code says it is lets a failure escape. |
| [missingEffectServiceDependency](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/missing-effect-service-dependency.md) | `effect` | Effect 3's `Effect.Service` fails when its layer is built and its `dependencies` do not cover what the layer needs. Effect 4 has `Context.Service` in its place, whose layers `missingLayerContext` checks, so this reports Effect 3 code only. |
| [missingLayerContext](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/missing-layer-context.md) | `effect` | A Layer whose requirements are not provided fails when the program builds it. |
| [missingReturnYieldStar](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/missing-return-yield-star.md) | `effect` | An Effect that never succeeds, yielded without `return`, leaves the code after it typed as reachable. |
| [missingStarInYieldEffectGen](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/missing-star-in-yield-effect-gen.md) | `effect` | A bare `yield` hands the Effect to the generator instead of running it. |
| [multipleEffectProvide](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/multiple-effect-provide.md) | `effect` | Chained `Effect.provide` calls build each layer separately, so a shared resource such as a pool is built twice. |
| [nonObjectEffectServiceType](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/non-object-effect-service-type.md) | `effect` | A service whose type is a primitive cannot be merged or tagged as a service. |
| [obsoleteMatchImport](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/obsolete-match-import.md) | `effect` | `@effect/match` is Effect 3; Effect 4 includes `Match`. |
| [outdatedApi](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/outdated-api.md) | `effect` | The API was removed or renamed in Effect 4. |
| [overriddenSchemaConstructor](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/overridden-schema-constructor.md) | `effect` | A constructor on a Schema class is skipped by decoding, so decoded values miss whatever it sets. |
| [processEnvInEffect](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/process-env-in-effect.md) | `effect` | `process.env` inside Effect code skips validation and test overrides; `Config` reads it once, typed. |
| [promiseAllInEffect](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/promise-all-in-effect.md) | `effect` | `Promise.all` inside Effect code leaves the other promises running when one fails, with no interruption. |
| [promiseInEffectSuccess](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/promise-in-effect-success.md) | `effect` | A promise in the success channel is never awaited, so its result and rejection are lost. |
| [promiseRaceInEffect](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/promise-race-in-effect.md) | `effect` | `Promise.race` inside Effect code leaves the losing promises running. |
| [returnEffectInGen](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/return-effect-in-gen.md) | `effect` | Returning an Effect from a generator nests it (`Effect<Effect<A>>`), so the inner one never runs. |
| [runEffectInsideEffect](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/run-effect-inside-effect.md) | `effect` | `Effect.run*` inside Effect code starts a new runtime, losing the caller's services, interruption and tracing. |
| [schemaClassObjectLiteral](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/schema-class-object-literal.md) | `effect` | An object literal checked as a Schema class instance lacks the class prototype, so its methods are missing at run time. |
| [schemaLiteralNonFinite](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/schema-literal-non-finite.md) | `effect` | A non-finite number as a schema literal can never be encoded to JSON. |
| [schemaOpaqueInstanceMember](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/schema-opaque-instance-member.md) | `effect` | An instance member on a `Schema.Opaque` class does not exist on decoded values. |
| [schemaSyncInEffect](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/schema-sync-in-effect.md) | `effect` | A synchronous Schema decode inside Effect code throws, which becomes a defect instead of a typed failure. |
| [scopeInLayerEffect](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/scope-in-layer-effect.md) | `effect` | Effect 3's `Layer.effect` leaves the Scope to whoever builds the layer, so its resources don't close with the layer. Effect 4's closes them itself and has no `Layer.scoped`, so this reports Effect 3 code only. |
| [tryCatchInEffectGen](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/try-catch-in-effect-gen.md) | `effect` | `try`/`catch` in an Effect generator does not catch Effect failures, only thrown exceptions, so it reads as handling errors it does not. |
| [unknownInEffectCatch](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/unknown-in-effect-catch.md) | `effect` | A catch handler that returns `unknown` erases the typed error. |
| [unstableApiUsage](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/unstable-api-usage.md) | `effect` | Flags `@stability unstable` Effect 4 modules a project did not approve (such as `effect/sql` or `effect/cluster`); approve one through `allowedUnstableApis`. `effect/ui` is marked experimental, not unstable, so the `effect-ui` frontend's import bans keep it out of React packages. |

## Off

| Rule | Why it is off |
| --- | --- |
| [acquireReleaseDisposable](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/acquire-release-disposable.md) | Taste: another spelling of the same program, with no bug behind it. |
| [allOfMapToForEach](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/all-of-map-to-for-each.md) | Taste: another spelling of the same program, with no bug behind it. |
| [asyncFunction](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/async-function.md) | An async function at the program's edge, such as a framework handler, is how Effect meets non-Effect code. |
| [catchAllTagDispatchToCatchTag](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/catch-all-tag-dispatch-to-catch-tag.md) | Taste: another spelling of the same program, with no bug behind it. |
| [catchAllToMapError](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/catch-all-to-map-error.md) | Taste: another spelling of the same program, with no bug behind it. |
| [catchChainToFirstSuccessOf](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/catch-chain-to-first-success-of.md) | Taste: another spelling of the same program, with no bug behind it. |
| [catchConditionalRefailToCatchIf](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/catch-conditional-refail-to-catch-if.md) | Taste: another spelling of the same program, with no bug behind it. |
| [catchDieToOrDie](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/catch-die-to-or-die.md) | Taste: another spelling of the same program, with no bug behind it. |
| [catchIfTagToCatchTag](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/catch-if-tag-to-catch-tag.md) | Taste: another spelling of the same program, with no bug behind it. |
| [catchRefailToTapError](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/catch-refail-to-tap-error.md) | Taste: another spelling of the same program, with no bug behind it. |
| [catchTagToCatchReason](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/catch-tag-to-catch-reason.md) | Taste: another spelling of the same program, with no bug behind it. |
| [catchToIgnore](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/catch-to-ignore.md) | Taste: another spelling of the same program, with no bug behind it. |
| [catchToOrElseSucceed](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/catch-to-or-else-succeed.md) | Taste: another spelling of the same program, with no bug behind it. |
| [cryptoRandomUUID](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/crypto-random-uuid.md) | Code outside Effect, such as the entry point or a framework handler, runs before or without the Effect runtime; the `InEffect` variant covers Effect code. |
| [cryptoRandomUUIDInEffect](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/crypto-random-uuid-in-effect.md) | The base layer names `crypto.randomUUID` as the way to make an id, and a test rarely needs a fixed one. |
| [deterministicKeys](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/deterministic-keys.md) | Taste: another spelling of the same program, with no bug behind it. |
| [effectDoNotation](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/effect-do-notation.md) | Taste: another spelling of the same program, with no bug behind it. |
| [effectFnIife](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/effect-fn-iife.md) | Taste: another spelling of the same program, with no bug behind it. |
| [effectFnOpportunity](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/effect-fn-opportunity.md) | Taste: another spelling of the same program, with no bug behind it. |
| [effectMapFlatten](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/effect-map-flatten.md) | Taste: another spelling of the same program, with no bug behind it. |
| [effectMapVoid](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/effect-map-void.md) | Taste: another spelling of the same program, with no bug behind it. |
| [effectSleepZeroToYieldNow](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/effect-sleep-zero-to-yield-now.md) | Taste: another spelling of the same program, with no bug behind it. |
| [effectSucceedWithUndefined](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/effect-succeed-with-undefined.md) | Taste: another spelling of the same program, with no bug behind it. |
| [effectSucceedWithVoid](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/effect-succeed-with-void.md) | Taste: another spelling of the same program, with no bug behind it. |
| [experimentalApiUsage](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/experimental-api-usage.md) | `effect` is pinned exactly, so an experimental API changes only on a reviewed bump. |
| [extendsNativeError](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/extends-native-error.md) | Taste: another spelling of the same program, with no bug behind it. |
| [failCauseToConstructor](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/fail-cause-to-constructor.md) | Taste: another spelling of the same program, with no bug behind it. |
| [flatMapConditionalToFilterOrFail](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/flat-map-conditional-to-filter-or-fail.md) | Taste: another spelling of the same program, with no bug behind it. |
| [flatMapIdentityToFlatten](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/flat-map-identity-to-flatten.md) | Taste: another spelling of the same program, with no bug behind it. |
| [flatMapIgnoredParamToAndThen](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/flat-map-ignored-param-to-and-then.md) | Taste: another spelling of the same program, with no bug behind it. |
| [flatMapMapToZipWith](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/flat-map-map-to-zip-with.md) | Taste: another spelling of the same program, with no bug behind it. |
| [flatMapProvideServiceToProvideServiceEffect](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/flat-map-provide-service-to-provide-service-effect.md) | Taste: another spelling of the same program, with no bug behind it. |
| [flatMapToMap](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/flat-map-to-map.md) | Taste: another spelling of the same program, with no bug behind it. |
| [flatMapToTap](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/flat-map-to-tap.md) | Taste: another spelling of the same program, with no bug behind it. |
| [forLoopPushToForEach](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/for-loop-push-to-for-each.md) | Taste: another spelling of the same program, with no bug behind it. |
| [globalConsole](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/global-console.md) | Code outside Effect, such as the entry point or a framework handler, runs before or without the Effect runtime; the `InEffect` variant covers Effect code. |
| [globalConsoleInEffect](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/global-console-in-effect.md) | `no-console` is on in the effect layer and reports the same calls. |
| [globalDate](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/global-date.md) | Code outside Effect, such as the entry point or a framework handler, runs before or without the Effect runtime; the `InEffect` variant covers Effect code. |
| [globalFetch](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/global-fetch.md) | Code outside Effect, such as the entry point or a framework handler, runs before or without the Effect runtime; the `InEffect` variant covers Effect code. |
| [globalJson](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/global-json.md) | Code outside Effect, such as the entry point or a framework handler, runs before or without the Effect runtime; the `InEffect` variant covers Effect code. |
| [globalJsonInEffect](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/global-json-in-effect.md) | `JSON.parse` returns `any`, which the type-aware `no-unsafe-*` rules already refuse to let through unchecked. |
| [globalRandom](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/global-random.md) | Code outside Effect, such as the entry point or a framework handler, runs before or without the Effect runtime; the `InEffect` variant covers Effect code. |
| [globalRandomInEffect](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/global-random-in-effect.md) | The base layer bans `Math.random` everywhere. |
| [globalTimers](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/global-timers.md) | Code outside Effect, such as the entry point or a framework handler, runs before or without the Effect runtime; the `InEffect` variant covers Effect code. |
| [instanceOfSchema](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/instance-of-schema.md) | Taste: another spelling of the same program, with no bug behind it. |
| [lazyEffect](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/lazy-effect.md) | Taste: another spelling of the same program, with no bug behind it. |
| [leakingRequirements](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/leaking-requirements.md) | Which services a method exposes is a design choice, not a defect. |
| [manualMetricTapToTrack](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/manual-metric-tap-to-track.md) | Taste: another spelling of the same program, with no bug behind it. |
| [mapConstToAs](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/map-const-to-as.md) | Taste: another spelling of the same program, with no bug behind it. |
| [mapMapErrorToMapBoth](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/map-map-error-to-map-both.md) | Taste: another spelling of the same program, with no bug behind it. |
| [mapSomeCatchNoSuchElement](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/map-some-catch-no-such-element.md) | Taste: another spelling of the same program, with no bug behind it. |
| [mapSomeToAsSome](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/map-some-to-as-some.md) | Taste: another spelling of the same program, with no bug behind it. |
| [matchBooleanToIsSuccess](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/match-boolean-to-is-success.md) | Taste: another spelling of the same program, with no bug behind it. |
| [matchEffectToMapBoth](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/match-effect-to-map-both.md) | Taste: another spelling of the same program, with no bug behind it. |
| [matchEffectToMatch](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/match-effect-to-match.md) | Taste: another spelling of the same program, with no bug behind it. |
| [matchToResultOrOption](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/match-to-result-or-option.md) | Taste: another spelling of the same program, with no bug behind it. |
| [missedPipeableOpportunity](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/missed-pipeable-opportunity.md) | Taste: another spelling of the same program, with no bug behind it. |
| [missingConcurrencyOption](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/missing-concurrency-option.md) | Sequential is often what the code needs, and adding a `concurrency` option to satisfy the rule changes behaviour. |
| [missingPipeableSignature](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/missing-pipeable-signature.md) | Taste: another spelling of the same program, with no bug behind it. |
| [multipleCatchTag](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/multiple-catch-tag.md) | Taste: another spelling of the same program, with no bug behind it. |
| [nestedEffectGenYield](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/nested-effect-gen-yield.md) | Taste: another spelling of the same program, with no bug behind it. |
| [newPromise](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/new-promise.md) | `Effect.callback` wraps a callback API inside Effect code, and code at the program's edge that must return a promise still needs `new Promise`. |
| [newSchemaClass](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/new-schema-class.md) | Taste: another spelling of the same program, with no bug behind it. |
| [noStaticLayerOnService](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/no-static-layer-on-service.md) | Taste: another spelling of the same program, with no bug behind it. |
| [nodeBuiltinImport](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/node-builtin-import.md) | Node's modules are the runtime's API; the Node layer uses them directly. |
| [obsoleteSchemaImport](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/obsolete-schema-import.md) | The effect layer bans `@effect/schema`, with the same advice. |
| [onExitFailureToOnError](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/on-exit-failure-to-on-error.md) | Taste: another spelling of the same program, with no bug behind it. |
| [optionMatchBooleanToPredicate](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/option-match-boolean-to-predicate.md) | Taste: another spelling of the same program, with no bug behind it. |
| [optionMatchToCombinator](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/option-match-to-combinator.md) | Taste: another spelling of the same program, with no bug behind it. |
| [optionMatchToFromOption](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/option-match-to-from-option.md) | Taste: another spelling of the same program, with no bug behind it. |
| [preferBarrelImport](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/prefer-barrel-import.md) | It needs a list of packages the kit does not set. |
| [preferEffectArray](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/prefer-effect-array.md) | Taste: another spelling of the same program, with no bug behind it. |
| [preferEffectNumber](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/prefer-effect-number.md) | Taste: another spelling of the same program, with no bug behind it. |
| [preferEffectRecord](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/prefer-effect-record.md) | Taste: another spelling of the same program, with no bug behind it. |
| [preferEffectString](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/prefer-effect-string.md) | Taste: another spelling of the same program, with no bug behind it. |
| [preferNamespaceImport](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/prefer-namespace-import.md) | It needs a list of packages the kit does not set. |
| [preferSchemaOverJson](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/prefer-schema-over-json.md) | Deprecated upstream in favour of `globalJson` and `globalJsonInEffect`, which the kit decides. |
| [preferSchemaTaggedError](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/prefer-schema-tagged-error.md) | Taste: another spelling of the same program, with no bug behind it. |
| [preferSchemaTypeProperty](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/prefer-schema-type-property.md) | Taste: another spelling of the same program, with no bug behind it. |
| [preferSucceedSomeOrNone](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/prefer-succeed-some-or-none.md) | Taste: another spelling of the same program, with no bug behind it. |
| [preferTypedSchemaDecoder](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/prefer-typed-schema-decoder.md) | Taste: another spelling of the same program, with no bug behind it. |
| [preferUnsafeConstructor](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/prefer-unsafe-constructor.md) | Taste: another spelling of the same program, with no bug behind it. |
| [processEnv](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/process-env.md) | Code outside Effect, such as the entry point or a framework handler, runs before or without the Effect runtime; the `InEffect` variant covers Effect code. |
| [provideLayerSucceedToProvideService](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/provide-layer-succeed-to-provide-service.md) | Taste: another spelling of the same program, with no bug behind it. |
| [provideMergeAllToArray](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/provide-merge-all-to-array.md) | Taste: another spelling of the same program, with no bug behind it. |
| [raceFirstWithSleepToTimeout](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/race-first-with-sleep-to-timeout.md) | Taste: another spelling of the same program, with no bug behind it. |
| [redundantMapError](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/redundant-map-error.md) | Taste: another spelling of the same program, with no bug behind it. |
| [redundantOrDie](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/redundant-or-die.md) | Taste: another spelling of the same program, with no bug behind it. |
| [redundantSchemaTagIdentifier](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/redundant-schema-tag-identifier.md) | Taste: another spelling of the same program, with no bug behind it. |
| [reexportBarrelImport](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/reexport-barrel-import.md) | It needs a list of packages the kit does not set. |
| [reexportNamespaceImport](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/reexport-namespace-import.md) | It needs a list of packages the kit does not set. |
| [resultMatchToFromResult](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/result-match-to-from-result.md) | Taste: another spelling of the same program, with no bug behind it. |
| [runOfExitToRunExit](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/run-of-exit-to-run-exit.md) | Taste: another spelling of the same program, with no bug behind it. |
| [schemaClassMissingBrand](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/schema-class-missing-brand.md) | Taste: another spelling of the same program, with no bug behind it. |
| [schemaNumber](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/schema-number.md) | Taste: another spelling of the same program, with no bug behind it. |
| [schemaStructWithTag](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/schema-struct-with-tag.md) | Taste: another spelling of the same program, with no bug behind it. |
| [schemaSync](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/schema-sync.md) | Code outside Effect, such as a framework handler, decodes synchronously on purpose. |
| [schemaUnionOfLiterals](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/schema-union-of-literals.md) | Taste: another spelling of the same program, with no bug behind it. |
| [serviceNotAsClass](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/service-not-as-class.md) | Taste: another spelling of the same program, with no bug behind it. |
| [sqlTaggedRowTypeToSqlSchema](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/sql-tagged-row-type-to-sql-schema.md) | The kit's SQL pick is Drizzle, not Effect's `sql` template. |
| [strictBooleanExpressions](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/strict-boolean-expressions.md) | Its easiest fix is `=== true` on every condition, and the code reads worse. |
| [strictEffectProvide](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/strict-effect-provide.md) | Tests and per-request scopes provide layers away from the entry point on purpose. |
| [suspendFailToFailSync](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/suspend-fail-to-fail-sync.md) | Taste: another spelling of the same program, with no bug behind it. |
| [syncToSucceed](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/sync-to-succeed.md) | Taste: another spelling of the same program, with no bug behind it. |
| [timeoutCatchTagToTimeoutOrElse](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/timeout-catch-tag-to-timeout-or-else.md) | Taste: another spelling of the same program, with no bug behind it. |
| [typeUnionToSchemaUnion](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/type-union-to-schema-union.md) | Taste: another spelling of the same program, with no bug behind it. |
| [unnecessaryArrowBlock](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/unnecessary-arrow-block.md) | Taste: another spelling of the same program, with no bug behind it. |
| [unnecessaryEffectGen](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/unnecessary-effect-gen.md) | Taste: another spelling of the same program, with no bug behind it. |
| [unnecessaryFailYieldableError](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/unnecessary-fail-yieldable-error.md) | Taste: another spelling of the same program, with no bug behind it. |
| [unnecessaryPipe](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/unnecessary-pipe.md) | Taste: another spelling of the same program, with no bug behind it. |
| [unnecessaryPipeChain](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/unnecessary-pipe-chain.md) | Taste: another spelling of the same program, with no bug behind it. |
| [unnecessaryTypeofType](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/unnecessary-typeof-type.md) | Taste: another spelling of the same program, with no bug behind it. |
| [unsafeEffectTypeAssertion](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/unsafe-effect-type-assertion.md) | `typescript/no-unsafe-type-assertion` reports every narrowing assertion, these included. |
| [yieldInCallArgument](https://github.com/Effect-TS/tsgo/blob/main/docs/rules/yield-in-call-argument.md) | Taste: another spelling of the same program, with no bug behind it. |
