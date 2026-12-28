import type { CodingKitPlugin, RuleModule } from "./ast.ts";
import { optimizeRule } from "./fast.ts";
import { astroSecurity } from "./rules/astro-security.ts";
import { boundedDecompress } from "./rules/bounded-decompress.ts";
import { createRoutePropertyOrder } from "./rules/create-route-property-order.ts";
import { databaseClock } from "./rules/database-clock.ts";
import { deepModuleBoundaries } from "./rules/deep-module-boundaries.ts";
import { designSystemFootguns } from "./rules/design-system-footguns.ts";
import { disableNeedsReason } from "./rules/disable-needs-reason.ts";
import { drizzleColumnTypes } from "./rules/drizzle-column-types.ts";
import { drizzleNoLegacyV0Api } from "./rules/drizzle-no-legacy-v0-api.ts";
import { drizzleNoOuterDbInTx } from "./rules/drizzle-no-outer-db-in-tx.ts";
import { drizzleSqlTraps } from "./rules/drizzle-sql-traps.ts";
import { drizzleWriteNeedsWhere } from "./rules/drizzle-write-needs-where.ts";
import { effectErrorChannel } from "./rules/effect-error-channel.ts";
import { effectNoLegacyV3 } from "./rules/effect-no-legacy-v3.ts";
import { effectPipe } from "./rules/effect-pipe.ts";
import { effectServerSecurity } from "./rules/effect-server-security.ts";
import { effectUiSecurity } from "./rules/effect-ui-security.ts";
import { envOnlyInConfig } from "./rules/env-only-in-config.ts";
import { fetchBodyConsumed } from "./rules/fetch-body-consumed.ts";
import { honoSecurityAndRpc } from "./rules/hono-security-and-rpc.ts";
import { importBoundaries } from "./rules/import-boundaries.ts";
import { isolateNames } from "./rules/isolate-names.ts";
import { nextjsSecurity } from "./rules/nextjs-security.ts";
import { noAppendOnlyWrites } from "./rules/no-append-only-writes.ts";
import { noArbitraryValues } from "./rules/no-arbitrary-values.ts";
import { noBlockingKdf } from "./rules/no-blocking-kdf.ts";
import { noBooleanSortComparator } from "./rules/no-boolean-sort-comparator.ts";
import { noCaseMismatchedCompare } from "./rules/no-case-mismatched-compare.ts";
import { noCodeFromInput } from "./rules/no-code-from-input.ts";
import { noConfusableIdentifiers } from "./rules/no-confusable-identifiers.ts";
import { noConstantLookup } from "./rules/no-constant-lookup.ts";
import { noCwdRelativeRead } from "./rules/no-cwd-relative-read.ts";
import { noDroppedCheck } from "./rules/no-dropped-check.ts";
import { noDynamicMemberWrite } from "./rules/no-dynamic-member-write.ts";
import { noDynamicRegexp } from "./rules/no-dynamic-regexp.ts";
import { noHostHeaderLink } from "./rules/no-host-header-link.ts";
import { noIdenticalBranches } from "./rules/no-identical-branches.ts";
import { noInlineStyles } from "./rules/no-inline-styles.ts";
import { noInvisibleCharacters } from "./rules/no-invisible-characters.ts";
import { noJsonParseCast } from "./rules/no-json-parse-cast.ts";
import { noJunkDrawerFolders } from "./rules/no-junk-drawer-folders.ts";
import { noLeakedInterval } from "./rules/no-leaked-interval.ts";
import { noLeakyTestGlobals } from "./rules/no-leaky-test-globals.ts";
import { noLocalDateString } from "./rules/no-local-date-string.ts";
import { noMockedApiInJourneys } from "./rules/no-mocked-api-in-journeys.ts";
import { noModuleState } from "./rules/no-module-state.ts";
import { noPendingDisabled } from "./rules/no-pending-disabled.ts";
import { noPlainHttp } from "./rules/no-plain-http.ts";
import { noPlainSecretCompare } from "./rules/no-plain-secret-compare.ts";
import { noPooledSessionState } from "./rules/no-pooled-session-state.ts";
import { noProtoMerge } from "./rules/no-proto-merge.ts";
import { noPublicCacheWithCookie } from "./rules/no-public-cache-with-cookie.ts";
import { noPublicEnvSecret } from "./rules/no-public-env-secret.ts";
import { noQueryInLoop } from "./rules/no-query-in-loop.ts";
import { noRawColors } from "./rules/no-raw-colors.ts";
import { noRawHtmlAnswer } from "./rules/no-raw-html-answer.ts";
import { noRawHtmlSinks } from "./rules/no-raw-html-sinks.ts";
import { noRawSqlSinks } from "./rules/no-raw-sql-sinks.ts";
import { noRealTimeWaitInTests } from "./rules/no-real-time-wait-in-tests.ts";
import { noRedactedValue } from "./rules/no-redacted-value.ts";
import { noRestrictedImportNames } from "./rules/no-restricted-import-names.ts";
import { noSensitiveOutput } from "./rules/no-sensitive-output.ts";
import { noShellExec } from "./rules/no-shell-exec.ts";
import { noStaleWrite } from "./rules/no-stale-write.ts";
import { noStaticElementId } from "./rules/no-static-element-id.ts";
import { noStyleAssertions } from "./rules/no-style-assertions.ts";
import { noTanstackQueryVoidQueryFn } from "./rules/no-tanstack-query-void-query-fn.ts";
import { noTlsVerifyOff } from "./rules/no-tls-verify-off.ts";
import { noTokenInWebStorage } from "./rules/no-token-in-web-storage.ts";
import { noTypePredicates } from "./rules/no-type-predicates.ts";
import { noUnconditionalSelfRecursion } from "./rules/no-unconditional-self-recursion.ts";
import { noUnfailableTest } from "./rules/no-unfailable-test.ts";
import { noUnguardedThrowingBuiltin } from "./rules/no-unguarded-throwing-builtin.ts";
import { noWeakCrypto } from "./rules/no-weak-crypto.ts";
import { noWriteOnlyCollection } from "./rules/no-write-only-collection.ts";
import { noZoomLock } from "./rules/no-zoom-lock.ts";
import { preferLookupObject } from "./rules/prefer-lookup-object.ts";
import { preferZodValidate } from "./rules/prefer-zod-validate.ts";
import { reactEffectDiscipline } from "./rules/react-effect-discipline.ts";
import { reactNoLeakedRender } from "./rules/react-no-leaked-render.ts";
import { requireCatchBinding } from "./rules/require-catch-binding.ts";
import { requireFetchDeadline } from "./rules/require-fetch-deadline.ts";
import { requireImageDimensions } from "./rules/require-image-dimensions.ts";
import { requireOpenapiRoutes } from "./rules/require-openapi-routes.ts";
import { requireOriginCheck } from "./rules/require-origin-check.ts";
import { requireReadableSpacing } from "./rules/require-readable-spacing.ts";
import { requireRouteSecurityTest } from "./rules/require-route-security-test.ts";
import { requireSecureCookieFlags } from "./rules/require-secure-cookie-flags.ts";
import { requireSelectColumns } from "./rules/require-select-columns.ts";
import { requireServerInputValidation } from "./rules/require-server-input-validation.ts";
import { requireTokenChecks } from "./rules/require-token-checks.ts";
import { reuseIntl } from "./rules/reuse-intl.ts";
import { safeFileMode } from "./rules/safe-file-mode.ts";
import { safeRedirect } from "./rules/safe-redirect.ts";
import { safeTelemetryKeys } from "./rules/safe-telemetry-keys.ts";
import { schemaTableExports } from "./rules/schema-table-exports.ts";
import { shutdownHandlesSigterm } from "./rules/shutdown-handles-sigterm.ts";
import { slowTestReason } from "./rules/slow-test-reason.ts";
import { structuredLogs } from "./rules/structured-logs.ts";
import { throwRouteAnswers } from "./rules/throw-route-answers.ts";
import { tryHoldsOnlyIo } from "./rules/try-holds-only-io.ts";
import { useTanstackQueryStableClient } from "./rules/use-tanstack-query-stable-client.ts";
import { websocketServerSecurity } from "./rules/websocket-server-security.ts";
import { zodSchemaName } from "./rules/zod-schema-name.ts";

export type {
  AstNode,
  AstPosition,
  AstSourceLocation,
  AstTemplateElement,
  CodingKitPlugin,
  RuleContext,
  RuleDocs,
  RuleFixer,
  RuleMeta,
  RuleModule,
  RuleReportDescriptor,
  RuleSourceCode,
  RuleVisitor,
} from "./ast.ts";

const rawCodingKitRules: Readonly<Record<string, RuleModule>> = {
  "no-code-from-input": noCodeFromInput,
  "no-dropped-check": noDroppedCheck,
  "no-host-header-link": noHostHeaderLink,
  "no-local-date-string": noLocalDateString,
  "no-plain-http": noPlainHttp,
  "no-proto-merge": noProtoMerge,
  "no-public-cache-with-cookie": noPublicCacheWithCookie,
  "no-stale-write": noStaleWrite,
  "no-token-in-web-storage": noTokenInWebStorage,
  "no-unfailable-test": noUnfailableTest,
  "require-fetch-deadline": requireFetchDeadline,
  "no-plain-secret-compare": noPlainSecretCompare,
  "no-dynamic-regexp": noDynamicRegexp,
  "require-origin-check": requireOriginCheck,
  "require-token-checks": requireTokenChecks,
  "safe-redirect": safeRedirect,
  "no-real-time-wait-in-tests": noRealTimeWaitInTests,
  "no-module-state": noModuleState,
  "env-only-in-config": envOnlyInConfig,
  "drizzle-no-outer-db-in-tx": drizzleNoOuterDbInTx,
  "drizzle-write-needs-where": drizzleWriteNeedsWhere,
  "drizzle-sql-traps": drizzleSqlTraps,
  "require-select-columns": requireSelectColumns,
  "no-raw-sql-sinks": noRawSqlSinks,
  "effect-pipe": effectPipe,
  "effect-error-channel": effectErrorChannel,
  "try-holds-only-io": tryHoldsOnlyIo,
  "structured-logs": structuredLogs,
  "require-catch-binding": requireCatchBinding,
  "no-junk-drawer-folders": noJunkDrawerFolders,
  "no-json-parse-cast": noJsonParseCast,
  "no-type-predicates": noTypePredicates,
  "no-unguarded-throwing-builtin": noUnguardedThrowingBuiltin,
  "react-effect-discipline": reactEffectDiscipline,
  "no-zoom-lock": noZoomLock,
  "no-static-element-id": noStaticElementId,
  "no-pending-disabled": noPendingDisabled,
  "no-dynamic-member-write": noDynamicMemberWrite,
  "no-raw-html-answer": noRawHtmlAnswer,
  "no-raw-html-sinks": noRawHtmlSinks,
  "disable-needs-reason": disableNeedsReason,
  "no-invisible-characters": noInvisibleCharacters,
  "no-case-mismatched-compare": noCaseMismatchedCompare,
  "safe-file-mode": safeFileMode,
  "no-leaked-interval": noLeakedInterval,
  "no-leaky-test-globals": noLeakyTestGlobals,
  "slow-test-reason": slowTestReason,
  "no-tls-verify-off": noTlsVerifyOff,
  "no-shell-exec": noShellExec,
  "no-blocking-kdf": noBlockingKdf,
  "no-cwd-relative-read": noCwdRelativeRead,
  "bounded-decompress": boundedDecompress,
  "fetch-body-consumed": fetchBodyConsumed,
  "shutdown-handles-sigterm": shutdownHandlesSigterm,
  "safe-telemetry-keys": safeTelemetryKeys,
  "no-write-only-collection": noWriteOnlyCollection,
  "no-constant-lookup": noConstantLookup,
  "throw-route-answers": throwRouteAnswers,
  "no-weak-crypto": noWeakCrypto,
  "require-secure-cookie-flags": requireSecureCookieFlags,
  "no-confusable-identifiers": noConfusableIdentifiers,
  "no-unconditional-self-recursion": noUnconditionalSelfRecursion,
  "no-sensitive-output": noSensitiveOutput,
  "use-tanstack-query-stable-client": useTanstackQueryStableClient,
  "no-tanstack-query-void-query-fn": noTanstackQueryVoidQueryFn,
  "design-system-footguns": designSystemFootguns,
  "no-redacted-value": noRedactedValue,
  "no-append-only-writes": noAppendOnlyWrites,
  "database-clock": databaseClock,
  "no-query-in-loop": noQueryInLoop,
  "schema-table-exports": schemaTableExports,
  "deep-module-boundaries": deepModuleBoundaries,
  "no-style-assertions": noStyleAssertions,
  "no-inline-styles": noInlineStyles,
  "no-raw-colors": noRawColors,
  "no-arbitrary-values": noArbitraryValues,
  "require-openapi-routes": requireOpenapiRoutes,
  "require-readable-spacing": requireReadableSpacing,
  "prefer-zod-validate": preferZodValidate,
  "zod-schema-name": zodSchemaName,
  "create-route-property-order": createRoutePropertyOrder,
  "require-server-input-validation": requireServerInputValidation,
  "nextjs-security": nextjsSecurity,
  "no-mocked-api-in-journeys": noMockedApiInJourneys,
  "no-boolean-sort-comparator": noBooleanSortComparator,
  "no-identical-branches": noIdenticalBranches,
  "react-no-leaked-render": reactNoLeakedRender,
  "hono-security-and-rpc": honoSecurityAndRpc,
  "effect-server-security": effectServerSecurity,
  "websocket-server-security": websocketServerSecurity,
  "astro-security": astroSecurity,
  "effect-ui-security": effectUiSecurity,
  "effect-no-legacy-v3": effectNoLegacyV3,
  "drizzle-no-legacy-v0-api": drizzleNoLegacyV0Api,
  "drizzle-column-types": drizzleColumnTypes,
  "require-image-dimensions": requireImageDimensions,
  "prefer-lookup-object": preferLookupObject,
  "require-route-security-test": requireRouteSecurityTest,
  "import-boundaries": importBoundaries,
  "no-public-env-secret": noPublicEnvSecret,
  "no-restricted-import-names": noRestrictedImportNames,
  "reuse-intl": reuseIntl,
  "isolate-names": isolateNames,
  "no-pooled-session-state": noPooledSessionState,
};

export const codingKitRules: Readonly<Record<string, RuleModule>> = Object.fromEntries(
  Object.entries(rawCodingKitRules).map(([name, rule]) => [name, optimizeRule(name, rule)]),
);

export const codingKitPlugin: CodingKitPlugin = {
  meta: {
    name: "coding-kit",
  },
  rules: codingKitRules,
};

export default codingKitPlugin;
