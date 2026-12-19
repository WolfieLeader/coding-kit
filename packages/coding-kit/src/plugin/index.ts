import type { CodingKitPlugin, RuleModule } from "./ast.ts";
import { boundedDecompress } from "./rules/bounded-decompress.ts";
import { disableNeedsReason } from "./rules/disable-needs-reason.ts";
import { drizzleNoOuterDbInTx } from "./rules/drizzle-no-outer-db-in-tx.ts";
import { drizzleWriteNeedsWhere } from "./rules/drizzle-write-needs-where.ts";
import { effectErrorChannel } from "./rules/effect-error-channel.ts";
import { effectPipe } from "./rules/effect-pipe.ts";
import { envOnlyInConfig } from "./rules/env-only-in-config.ts";
import { noCaseMismatchedCompare } from "./rules/no-case-mismatched-compare.ts";
import { noConstantLookup } from "./rules/no-constant-lookup.ts";
import { noDecimalFileMode } from "./rules/no-decimal-file-mode.ts";
import { noDynamicRegexp } from "./rules/no-dynamic-regexp.ts";
import { noInvisibleCharacters } from "./rules/no-invisible-characters.ts";
import { noJsonParseCast } from "./rules/no-json-parse-cast.ts";
import { noJunkDrawerFolders } from "./rules/no-junk-drawer-folders.ts";
import { noLeakedInterval } from "./rules/no-leaked-interval.ts";
import { noLeakyTestGlobals } from "./rules/no-leaky-test-globals.ts";
import { noLocalDateString } from "./rules/no-local-date-string.ts";
import { noModuleState } from "./rules/no-module-state.ts";
import { noPlainSecretCompare } from "./rules/no-plain-secret-compare.ts";
import { noRawSqlSinks } from "./rules/no-raw-sql-sinks.ts";
import { noRealTimeWaitInTests } from "./rules/no-real-time-wait-in-tests.ts";
import { noShellExec } from "./rules/no-shell-exec.ts";
import { noTlsVerifyOff } from "./rules/no-tls-verify-off.ts";
import { noUnfailableTest } from "./rules/no-unfailable-test.ts";
import { noWriteOnlyCollection } from "./rules/no-write-only-collection.ts";
import { noZoomLock } from "./rules/no-zoom-lock.ts";
import { reactEffectDiscipline } from "./rules/react-effect-discipline.ts";
import { requireCatchBinding } from "./rules/require-catch-binding.ts";
import { requireFetchDeadline } from "./rules/require-fetch-deadline.ts";
import { safeRedirect } from "./rules/safe-redirect.ts";
import { safeTelemetryKeys } from "./rules/safe-telemetry-keys.ts";
import { shutdownHandlesSigterm } from "./rules/shutdown-handles-sigterm.ts";
import { structuredLogs } from "./rules/structured-logs.ts";

export type {
  AstNode,
  AstPosition,
  AstSourceLocation,
  AstTemplateElement,
  CodingKitPlugin,
  RuleContext,
  RuleDocs,
  RuleMeta,
  RuleModule,
  RuleReportDescriptor,
  RuleSourceCode,
  RuleVisitor,
} from "./ast.ts";

export const codingKitRules: Readonly<Record<string, RuleModule>> = {
  "no-local-date-string": noLocalDateString,
  "no-unfailable-test": noUnfailableTest,
  "require-fetch-deadline": requireFetchDeadline,
  "no-plain-secret-compare": noPlainSecretCompare,
  "no-dynamic-regexp": noDynamicRegexp,
  "safe-redirect": safeRedirect,
  "no-real-time-wait-in-tests": noRealTimeWaitInTests,
  "no-module-state": noModuleState,
  "env-only-in-config": envOnlyInConfig,
  "drizzle-no-outer-db-in-tx": drizzleNoOuterDbInTx,
  "drizzle-write-needs-where": drizzleWriteNeedsWhere,
  "no-raw-sql-sinks": noRawSqlSinks,
  "effect-pipe": effectPipe,
  "effect-error-channel": effectErrorChannel,
  "structured-logs": structuredLogs,
  "require-catch-binding": requireCatchBinding,
  "no-junk-drawer-folders": noJunkDrawerFolders,
  "no-json-parse-cast": noJsonParseCast,
  "react-effect-discipline": reactEffectDiscipline,
  "no-zoom-lock": noZoomLock,
  "disable-needs-reason": disableNeedsReason,
  "no-invisible-characters": noInvisibleCharacters,
  "no-case-mismatched-compare": noCaseMismatchedCompare,
  "no-decimal-file-mode": noDecimalFileMode,
  "no-leaked-interval": noLeakedInterval,
  "no-leaky-test-globals": noLeakyTestGlobals,
  "no-tls-verify-off": noTlsVerifyOff,
  "no-shell-exec": noShellExec,
  "bounded-decompress": boundedDecompress,
  "shutdown-handles-sigterm": shutdownHandlesSigterm,
  "safe-telemetry-keys": safeTelemetryKeys,
  "no-write-only-collection": noWriteOnlyCollection,
  "no-constant-lookup": noConstantLookup,
};

export const codingKitPlugin: CodingKitPlugin = {
  meta: {
    name: "coding-kit",
  },
  rules: codingKitRules,
};

export default codingKitPlugin;
