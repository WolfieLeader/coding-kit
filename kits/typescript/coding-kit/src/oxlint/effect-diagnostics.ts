import { resolveStack } from "./stack.ts";
import type { CodingKitStack } from "./stack.ts";
import type {
  EffectDiagnosticDecision,
  EffectLanguageServicePluginConfig,
  EffectPluginConfigOptions,
} from "./types.ts";

/**
 * Unstable Effect 4 modules the kit uses. The platform packages hold `runMain` and the HTTP servers, so without
 * them every Effect service on Node or Bun fails `unstableApiUsage`. `FileSystem` to `process` are the services that
 * they provide (`NodeServices`) and the error these fail with. `effect/cli` is where the kit's ban of `@effect/cli`
 * sends a CLI. A module entry covers its descendants.
 */
export const DEFAULT_ALLOWED_EFFECT_UNSTABLE_APIS: readonly string[] = [
  "effect/http",
  "effect/observability",
  "effect/http-api",
  "effect/FileSystem",
  "effect/Path",
  "effect/PlatformError",
  "effect/Stdio",
  "effect/Terminal",
  "effect/process",
  "effect/cli",
  "@effect/vitest",
  "@effect/platform-node",
  "@effect/platform-bun",
  "@effect/platform-browser",
];

export const effectDiagnostics: Readonly<Record<string, EffectDiagnosticDecision>> = {
  abortControllerInEffect: {
    on: ["effect"],
    why: "A hand-made AbortController is not tied to fiber interruption, so an interrupted Effect leaves the request running; `Effect.abortSignal` is.",
  },
  acquireReleaseDisposable: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  allOfMapToForEach: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  anyUnknownInErrorContext: {
    on: ["effect"],
    why: "`any` in the requirements channel turns off `missingEffectContext`, and an `unknown` error cannot be handled by tag.",
  },
  apiStabilityLeak: {
    on: ["library"],
    why: "A library export whose type exposes an unstable or experimental Effect type breaks its importers when that type changes in a patch release.",
  },
  asyncFunction: {
    off: "An async function at the program's edge, such as a framework handler, is how Effect meets non-Effect code.",
  },
  catchAllTagDispatchToCatchTag: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  catchAllToMapError: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  catchChainToFirstSuccessOf: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  catchConditionalRefailToCatchIf: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  catchDieToOrDie: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  catchIfTagToCatchTag: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  catchRefailToTapError: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  catchTagToCatchReason: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  catchToIgnore: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  catchToOrElseSucceed: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  catchUnfailableEffect: {
    on: ["effect"],
    why: "Error handling on an Effect that cannot fail is dead code, or the error type was widened away.",
  },
  classSelfMismatch: {
    on: ["effect"],
    why: "A `Self` type parameter that names another class makes the service or schema resolve to the wrong type.",
  },
  cryptoRandomUUID: {
    off: "Code outside Effect, such as the entry point or a framework handler, runs before or without the Effect runtime; the `InEffect` variant covers Effect code.",
  },
  cryptoRandomUUIDInEffect: {
    off: "The base layer names `crypto.randomUUID` as the way to make an id, and a test rarely needs a fixed one.",
  },
  deterministicKeys: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  duplicatePackage: {
    on: ["effect"],
    why: "Two versions of an Effect package give two copies of each service tag and type, which do not match each other.",
  },
  effectDoNotation: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  effectFnIife: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  effectFnImplicitAny: {
    on: ["effect"],
    why: "An unannotated `Effect.fn` parameter is `any`, which `noImplicitAny` does not see through the call.",
  },
  effectFnOpportunity: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  effectGenUsesAdapter: {
    on: ["effect"],
    why: "The adapter parameter of `Effect.gen` is deprecated and goes away.",
  },
  effectInFailure: {
    on: ["effect"],
    why: "An Effect in the failure channel is a description of work that never runs when the failure is handled.",
  },
  effectInVoidSuccess: {
    on: ["effect"],
    why: "An Effect returned where the success is void is dropped without running.",
  },
  effectMapFlatten: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  effectMapVoid: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  effectSleepZeroToYieldNow: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  effectSucceedWithUndefined: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  effectSucceedWithVoid: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  effectTryWithoutCatch: {
    on: ["effect"],
    why: "`Effect.try` without `catch` fails with a generic error, so callers cannot tell its failures apart.",
  },
  emptySchemaStructInTool: {
    on: ["effect"],
    why: "`Schema.Struct({})` as AI tool parameters breaks structured-output schema generation for some providers.",
  },
  errorPayloadShadowsName: {
    on: ["effect"],
    why: "A payload field called `name` replaces the error's own name, so logs and tag checks see the wrong one.",
  },
  experimentalApiUsage: {
    off: "`effect` is pinned exactly, so an experimental API changes only on a reviewed bump.",
  },
  extendsNativeError: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  failCauseToConstructor: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  flatMapConditionalToFilterOrFail: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  flatMapIdentityToFlatten: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  flatMapIgnoredParamToAndThen: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  flatMapMapToZipWith: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  flatMapProvideServiceToProvideServiceEffect: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  flatMapToMap: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  flatMapToTap: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  floatingEffect: {
    on: ["effect"],
    why: "An Effect that is neither yielded nor assigned never runs, so the work it describes silently does not happen.",
  },
  floatingEffectInVitest: {
    on: ["effect"],
    why: "An Effect returned from a plain Vitest callback is never run, so the test passes without testing anything.",
  },
  forLoopPushToForEach: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  genericEffectServices: {
    on: ["effect"],
    why: "A service with type parameters cannot be told apart at run time, so two instances share one tag.",
  },
  globalConsole: {
    off: "Code outside Effect, such as the entry point or a framework handler, runs before or without the Effect runtime; the `InEffect` variant covers Effect code.",
  },
  globalConsoleInEffect: {
    off: "`no-console` is on in the effect layer and reports the same calls.",
  },
  globalDate: {
    off: "Code outside Effect, such as the entry point or a framework handler, runs before or without the Effect runtime; the `InEffect` variant covers Effect code.",
  },
  globalDateInEffect: {
    on: ["effect"],
    why: "`Date.now()` inside Effect code reads the real clock, so `TestClock` cannot control the test; `Clock` and `DateTime` can.",
  },
  globalErrorInEffectCatch: {
    on: ["effect"],
    why: "A catch handler that returns the global `Error` erases the typed error, so callers can no longer handle it by tag.",
  },
  globalErrorInEffectFailure: {
    on: ["effect"],
    why: "The global `Error` in a failure channel cannot be handled by tag, which typed errors exist for.",
  },
  globalFetch: {
    off: "Code outside Effect, such as the entry point or a framework handler, runs before or without the Effect runtime; the `InEffect` variant covers Effect code.",
  },
  globalFetchInEffect: {
    on: ["effect"],
    why: "Effect code should call outbound HTTP through `HttpClient` (`effect/http`) so requests automatically inherit fiber interruption, deadlines, tracing, and test layers.",
  },
  globalJson: {
    off: "Code outside Effect, such as the entry point or a framework handler, runs before or without the Effect runtime; the `InEffect` variant covers Effect code.",
  },
  globalJsonInEffect: {
    off: "`JSON.parse` returns `any`, which the type-aware `no-unsafe-*` rules already refuse to let through unchecked.",
  },
  globalRandom: {
    off: "Code outside Effect, such as the entry point or a framework handler, runs before or without the Effect runtime; the `InEffect` variant covers Effect code.",
  },
  globalRandomInEffect: {
    off: "The base layer bans `Math.random` everywhere.",
  },
  globalTimers: {
    off: "Code outside Effect, such as the entry point or a framework handler, runs before or without the Effect runtime; the `InEffect` variant covers Effect code.",
  },
  globalTimersInEffect: {
    on: ["effect"],
    why: "`setTimeout` inside Effect code escapes interruption and `TestClock`; `Effect.sleep` and `Schedule` do not.",
  },
  instanceOfSchema: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  layerMergeAllWithDependencies: {
    on: ["effect"],
    why: "`Layer.mergeAll` builds its layers side by side, so one that needs another's service fails to build.",
  },
  lazyEffect: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  lazyPromiseInEffectSync: {
    on: ["effect"],
    why: "`Effect.sync` returning a promise ends before the promise settles, and its rejection is lost.",
  },
  leakingRequirements: {
    off: "Which services a method exposes is a design choice, not a defect.",
  },
  manualMetricTapToTrack: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  mapConstToAs: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  mapMapErrorToMapBoth: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  mapSomeCatchNoSuchElement: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  mapSomeToAsSome: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  matchBooleanToIsSuccess: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  matchEffectToMapBoth: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  matchEffectToMatch: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  matchToResultOrOption: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  missedPipeableOpportunity: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  missingConcurrencyOption: {
    off: "Sequential is often what the code needs, and adding a `concurrency` option to satisfy the rule changes behaviour.",
  },
  missingEffectContext: {
    on: ["effect"],
    why: "An Effect whose requirements are not provided fails at run time with a missing service.",
  },
  missingEffectError: {
    on: ["effect"],
    why: "An Effect whose error type is not handled where the code says it is lets a failure escape.",
  },
  missingEffectServiceDependency: {
    on: ["effect"],
    why: "Effect 3's `Effect.Service` fails when its layer is built and its `dependencies` do not cover what the layer needs. Effect 4 has `Context.Service` in its place, whose layers `missingLayerContext` checks, so this reports Effect 3 code only.",
  },
  missingLayerContext: {
    on: ["effect"],
    why: "A Layer whose requirements are not provided fails when the program builds it.",
  },
  missingPipeableSignature: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  missingReturnYieldStar: {
    on: ["effect"],
    why: "An Effect that never succeeds, yielded without `return`, leaves the code after it typed as reachable.",
  },
  missingStarInYieldEffectGen: {
    on: ["effect"],
    why: "A bare `yield` hands the Effect to the generator instead of running it.",
  },
  multipleCatchTag: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  multipleEffectProvide: {
    on: ["effect"],
    why: "Chained `Effect.provide` calls build each layer separately, so a shared resource such as a pool is built twice.",
  },
  nestedEffectGenYield: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  newPromise: {
    off: "`Effect.callback` wraps a callback API inside Effect code, and code at the program's edge that must return a promise still needs `new Promise`.",
  },
  newSchemaClass: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  noStaticLayerOnService: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  nodeBuiltinImport: {
    off: "Node's modules are the runtime's API; the Node layer uses them directly.",
  },
  nonObjectEffectServiceType: {
    on: ["effect"],
    why: "A service whose type is a primitive cannot be merged or tagged as a service.",
  },
  obsoleteMatchImport: {
    on: ["effect"],
    why: "`@effect/match` is Effect 3; Effect 4 includes `Match`.",
  },
  obsoleteSchemaImport: {
    off: "The effect layer bans `@effect/schema`, with the same advice.",
  },
  onExitFailureToOnError: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  optionMatchBooleanToPredicate: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  optionMatchToCombinator: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  optionMatchToFromOption: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  outdatedApi: {
    on: ["effect"],
    why: "The API was removed or renamed in Effect 4.",
  },
  overriddenSchemaConstructor: {
    on: ["effect"],
    why: "A constructor on a Schema class is skipped by decoding, so decoded values miss whatever it sets.",
  },
  preferBarrelImport: {
    off: "It needs a list of packages the kit does not set.",
  },
  preferEffectArray: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  preferEffectNumber: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  preferEffectRecord: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  preferEffectString: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  preferNamespaceImport: {
    off: "It needs a list of packages the kit does not set.",
  },
  preferSchemaOverJson: {
    off: "Deprecated upstream in favour of `globalJson` and `globalJsonInEffect`, which the kit decides.",
    deprecated: true,
  },
  preferSchemaTaggedError: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  preferSchemaTypeProperty: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  preferSucceedSomeOrNone: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  preferTypedSchemaDecoder: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  preferUnsafeConstructor: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  processEnv: {
    off: "Code outside Effect, such as the entry point or a framework handler, runs before or without the Effect runtime; the `InEffect` variant covers Effect code.",
  },
  processEnvInEffect: {
    on: ["effect"],
    why: "`process.env` inside Effect code skips validation and test overrides; `Config` reads it once, typed.",
  },
  promiseAllInEffect: {
    on: ["effect"],
    why: "`Promise.all` inside Effect code leaves the other promises running when one fails, with no interruption.",
  },
  promiseInEffectSuccess: {
    on: ["effect"],
    why: "A promise in the success channel is never awaited, so its result and rejection are lost.",
  },
  promiseRaceInEffect: {
    on: ["effect"],
    why: "`Promise.race` inside Effect code leaves the losing promises running.",
  },
  provideLayerSucceedToProvideService: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  provideMergeAllToArray: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  raceFirstWithSleepToTimeout: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  redundantMapError: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  redundantOrDie: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  redundantSchemaTagIdentifier: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  reexportBarrelImport: {
    off: "It needs a list of packages the kit does not set.",
  },
  reexportNamespaceImport: {
    off: "It needs a list of packages the kit does not set.",
  },
  resultMatchToFromResult: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  returnEffectInGen: {
    on: ["effect"],
    why: "Returning an Effect from a generator nests it (`Effect<Effect<A>>`), so the inner one never runs.",
  },
  runEffectInsideEffect: {
    on: ["effect"],
    why: "`Effect.run*` inside Effect code starts a new runtime, losing the caller's services, interruption and tracing.",
  },
  runOfExitToRunExit: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  schemaClassMissingBrand: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  schemaClassObjectLiteral: {
    on: ["effect"],
    why: "An object literal checked as a Schema class instance lacks the class prototype, so its methods are missing at run time.",
  },
  schemaLiteralNonFinite: {
    on: ["effect"],
    why: "A non-finite number as a schema literal can never be encoded to JSON.",
  },
  schemaNumber: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  schemaOpaqueInstanceMember: {
    on: ["effect"],
    why: "An instance member on a `Schema.Opaque` class does not exist on decoded values.",
  },
  schemaStructWithTag: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  schemaSync: {
    off: "Code outside Effect, such as a framework handler, decodes synchronously on purpose.",
  },
  schemaSyncInEffect: {
    on: ["effect"],
    why: "A synchronous Schema decode inside Effect code throws, which becomes a defect instead of a typed failure.",
  },
  schemaUnionOfLiterals: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  scopeInLayerEffect: {
    on: ["effect"],
    why: "Effect 3's `Layer.effect` leaves the Scope to whoever builds the layer, so its resources don't close with the layer. Effect 4's closes them itself and has no `Layer.scoped`, so this reports Effect 3 code only.",
  },
  serviceNotAsClass: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  sqlTaggedRowTypeToSqlSchema: {
    off: "The kit's SQL pick is Drizzle, not Effect's `sql` template.",
  },
  strictBooleanExpressions: {
    off: "Its easiest fix is `=== true` on every condition, and the code reads worse.",
  },
  strictEffectProvide: {
    off: "Tests and per-request scopes provide layers away from the entry point on purpose.",
  },
  suspendFailToFailSync: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  syncToSucceed: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  timeoutCatchTagToTimeoutOrElse: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  tryCatchInEffectGen: {
    on: ["effect"],
    why: "`try`/`catch` in an Effect generator does not catch Effect failures, only thrown exceptions, so it reads as handling errors it does not.",
  },
  typeUnionToSchemaUnion: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  unknownInEffectCatch: {
    on: ["effect"],
    why: "A catch handler that returns `unknown` erases the typed error.",
  },
  unnecessaryArrowBlock: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  unnecessaryEffectGen: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  unnecessaryFailYieldableError: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  unnecessaryPipe: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  unnecessaryPipeChain: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  unnecessaryTypeofType: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
  unsafeEffectTypeAssertion: {
    off: "`typescript/no-unsafe-type-assertion` reports every narrowing assertion, these included.",
  },
  unstableApiUsage: {
    on: ["effect"],
    why: "Flags `@stability unstable` Effect 4 modules a project did not approve (such as `effect/sql` or `effect/cluster`); approve one through `allowedUnstableApis`. `effect/ui` is marked experimental, not unstable, so the `effect-ui` frontend's import bans keep it out of React packages.",
  },
  yieldInCallArgument: {
    off: "Taste: another spelling of the same program, with no bug behind it.",
  },
};

/** The `@effect/language-service` plugin entry for a tsconfig, from the same keys as `defineCodingKitConfig()`. */
export function effectPluginConfig(
  stack: CodingKitStack,
  options: EffectPluginConfigOptions = {},
): EffectLanguageServicePluginConfig {
  const resolved = resolveStack(stack, {}, "effectPluginConfig()");
  if (resolved.style !== "effect") {
    throw new Error('coding-kit: effectPluginConfig(): the Effect diagnostics are for style "effect" code.');
  }
  const active = new Set<string>(resolved.layers);

  const diagnosticSeverity: Record<string, "error" | "off"> = {};
  for (const [name, decision] of Object.entries(effectDiagnostics)) {
    if (decision.deprecated) continue;
    if ("on" in decision && decision.on.some((l) => active.has(l))) {
      diagnosticSeverity[name] = "error";
    } else {
      diagnosticSeverity[name] = "off";
    }
  }

  return {
    name: "@effect/language-service",
    diagnosticSeverity,
    allowedUnstableApis: [...(options.allowedUnstableApis ?? DEFAULT_ALLOWED_EFFECT_UNSTABLE_APIS)],
    ignoreEffectErrorsInTscExitCode: false,
    ignoreEffectWarningsInTscExitCode: false,
    ignoreEffectSuggestionsInTscExitCode: false,
    includeSuggestionsInTsc: false,
    skipDisabledOptimization: false,
  };
}
