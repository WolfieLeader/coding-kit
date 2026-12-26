import type { AstNode, RuleContext, RuleModule, RuleVisitor, RuleVisitorWithHooks } from "./ast.ts";

export type RulePrecheck = (text: string, filename: string, options: readonly unknown[]) => boolean;

function hasNonAscii(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) > 0x7f) return true;
  }
  return false;
}

function hasAny(text: string, needles: readonly string[]): boolean {
  for (const needle of needles) {
    if (text.includes(needle)) return true;
  }
  return false;
}

function hasAnyOrUnicodeEscape(text: string, needles: readonly string[]): boolean {
  return text.includes("\\u") || hasAny(text, needles);
}

const LOCATION = /location/i;
const ZOOM_LOCK = /maximum-?scale|user-?scalable/i;

/**
 * Sound per-rule `before()` fast-skip predicates for Oxlint's `createOnce` API.
 *
 * Every predicate MUST be a strict necessary condition for the rule to report:
 * returning `false` tells Oxlint to skip calling `create()` and exclude the rule's
 * handlers from the compiled AST visitor for that file (avoiding AST work altogether
 * when all active rules skip).
 */
export const RULE_PRECHECKS: Readonly<Record<string, RulePrecheck>> = {
  "no-invisible-characters": (text) => hasNonAscii(text) || text.includes("\\u"),
  "no-confusable-identifiers": (text) => hasNonAscii(text) || text.includes("\\u"),
  "no-local-date-string": (text) => hasAnyOrUnicodeEscape(text, ["Date"]),
  "require-fetch-deadline": (text) => hasAnyOrUnicodeEscape(text, ["fetch", "upstash", "connectrpc"]),
  "fetch-body-consumed": (text) => hasAnyOrUnicodeEscape(text, ["fetch"]),
  "no-dynamic-regexp": (text) => hasAnyOrUnicodeEscape(text, ["RegExp", "match", "search"]),
  // React Router's `replace(next)`, and a header in any case: `LOCATION`.
  "safe-redirect": (text) =>
    hasAnyOrUnicodeEscape(text, ["redirect", "Redirect", "replace", "href"]) || LOCATION.test(text),
  "drizzle-no-outer-db-in-tx": (text, _filename, [given]) => {
    const { openers = [] } = (given ?? {}) as { readonly openers?: readonly string[] };
    return hasAnyOrUnicodeEscape(text, ["transaction", "tx", "trx", ...openers]);
  },
  "drizzle-write-needs-where": (text) => hasAnyOrUnicodeEscape(text, ["update", "delete"]),
  "drizzle-sql-traps": (text) => hasAnyOrUnicodeEscape(text, ["drizzle-orm"]),
  "drizzle-no-legacy-v0-api": (text) => hasAnyOrUnicodeEscape(text, ["relations", "enableRLS"]),
  "drizzle-column-types": (text) => hasAnyOrUnicodeEscape(text, ["pg-core"]),
  "require-select-columns": (text) => hasAnyOrUnicodeEscape(text, ["select", "findMany", "findFirst", "returning"]),
  "effect-pipe": (text) => hasAnyOrUnicodeEscape(text, ["pipe", "Effect", "effect", "Option", "Exit"]),
  "effect-error-channel": (text) => hasAnyOrUnicodeEscape(text, ["effect", "Effect"]),
  "effect-no-legacy-v3": (text) => hasAnyOrUnicodeEscape(text, ["effect", "Effect"]),
  "try-holds-only-io": (text) => hasAnyOrUnicodeEscape(text, ["effect", "Effect"]),
  "no-redacted-value": (text) => hasAnyOrUnicodeEscape(text, ["Redacted", "effect"]),
  "require-catch-binding": (text) => hasAnyOrUnicodeEscape(text, ["catch"]),
  "no-json-parse-cast": (text) => hasAnyOrUnicodeEscape(text, ["parse"]),
  "no-unguarded-throwing-builtin": (text) => hasAnyOrUnicodeEscape(text, ["JSON", "decodeURI", "atob", "BigInt"]),
  "react-effect-discipline": (text) => hasAnyOrUnicodeEscape(text, ["useEffect", "useLayoutEffect"]),
  "react-no-leaked-render": (text) => text.includes("<"),
  "no-static-element-id": (text) => text.includes("<"),
  "no-pending-disabled": (text) => text.includes("<"),
  "require-image-dimensions": (text) => text.includes("<"),
  "no-inline-styles": (text) => text.includes("<"),
  "no-zoom-lock": (text) => text.includes("\\u") || ZOOM_LOCK.test(text),
  "no-case-mismatched-compare": (text) =>
    hasAnyOrUnicodeEscape(text, ["toLowerCase", "toUpperCase", "toLocaleLowerCase", "toLocaleUpperCase"]),
  "safe-file-mode": (text) =>
    hasAnyOrUnicodeEscape(text, ["chmod", "mkdir", "open", "writeFile", "appendFile", "mkdtemp", "mode"]),
  "no-leaked-interval": (text) => hasAnyOrUnicodeEscape(text, ["setInterval"]),
  "shutdown-handles-sigterm": (text) => hasAnyOrUnicodeEscape(text, ["SIGINT", "launch"]),
  "no-blocking-kdf": (text) =>
    hasAnyOrUnicodeEscape(text, ["pbkdf2Sync", "scryptSync", "argon2Sync", "hashSync", "verifySync", "compareSync"]),
  "no-cwd-relative-read": (text) => hasAnyOrUnicodeEscape(text, ["fs", "Bun", "bun"]),
  "no-tls-verify-off": (text) =>
    hasAnyOrUnicodeEscape(text, [
      "rejectUnauthorized",
      "NODE_TLS_REJECT_UNAUTHORIZED",
      "checkServerIdentity",
      "drizzle-orm/postgres",
    ]),
  "no-shell-exec": (text) =>
    hasAnyOrUnicodeEscape(text, ["child_process", "exec", "spawn", "shell"]) ||
    // Bun Shell: a `$` tag imported from "bun" or read from `Bun`.
    (text.includes("$") && (text.includes("bun") || text.includes("Bun"))),
  "bounded-decompress": (text) =>
    hasAnyOrUnicodeEscape(text, [
      "zlib",
      "fflate",
      "DecompressionStream",
      "gunzip",
      "Gunzip",
      "inflate",
      "Inflate",
      "brotli",
      "Brotli",
      "unzip",
      "Unzip",
      "unzlib",
      "Unzlib",
      "connectrpc",
    ]),
  "no-weak-crypto": (text) =>
    hasAnyOrUnicodeEscape(text, [
      "TLSv1",
      "crypto",
      "Crypto",
      "subtle",
      "createHash",
      "createHmac",
      "createSign",
      "createCipher",
      "digest",
      "md5",
      "MD5",
      "sha1",
      "SHA1",
      "SHA-1",
      "des",
      "DES",
      "rc4",
      "RC4",
      "ecb",
      "ECB",
      "pbkdf2",
      "encrypt",
    ]),
  "require-secure-cookie-flags": (text) => hasAnyOrUnicodeEscape(text, ["cookie", "Cookie", "COOKIE"]),
  "throw-route-answers": (text, _filename, [given]) => {
    const { functions = [] } = (given ?? {}) as { readonly functions?: readonly string[] };
    return hasAnyOrUnicodeEscape(text, ["redirect", "Redirect", "notFound", "forbidden", "unauthorized", ...functions]);
  },
  "use-tanstack-query-stable-client": (text) => hasAnyOrUnicodeEscape(text, ["QueryClient"]),
  "no-tanstack-query-void-query-fn": (text) =>
    hasAnyOrUnicodeEscape(text, [
      "useQuery",
      "useSuspenseQuery",
      "useInfiniteQuery",
      "useSuspenseInfiniteQuery",
      "queryOptions",
      "infiniteQueryOptions",
    ]),
  "create-route-property-order": (text) =>
    hasAnyOrUnicodeEscape(text, ["createFileRoute", "createRootRoute", "createRoute", "createLazyFileRoute"]),
  "require-server-input-validation": (text) =>
    hasAnyOrUnicodeEscape(text, ["createServerFn", "defineAction", "use server", "connectrpc", "json"]),
  "nextjs-security": (text) =>
    hasAnyOrUnicodeEscape(text, [
      "use cache",
      "NextResponse",
      "runtime",
      "allowedOrigins",
      "exposeTestingApiInProductionBuild",
      "dangerouslyAllowSVG",
    ]),
  "no-public-env-secret": (text) => hasAnyOrUnicodeEscape(text, ["PUBLIC_", "VITE_", "REACT_APP_", "GATSBY_"]),
  "no-raw-html-sinks": (text) =>
    // `\x` too: a computed key such as `el["inner\x48TML"]` names the sink with a hex escape.
    text.includes("\\x") ||
    hasAnyOrUnicodeEscape(text, [
      "innerHTML",
      "outerHTML",
      "srcdoc",
      "insertAdjacentHTML",
      "createContextualFragment",
      "HTMLUnsafe",
    ]) ||
    (text.includes("write") && hasAny(text, ["document", "Document"])),
  "hono-security-and-rpc": (text) => hasAnyOrUnicodeEscape(text, ["hono", "cors", "onError"]),
  "effect-server-security": (text) => hasAnyOrUnicodeEscape(text, ["cors", "toWebHandler", "BunHttpServer"]),
  "astro-security": (text) => hasAnyOrUnicodeEscape(text, ["pathname", "checkOrigin", "allowedDomains"]),
  "websocket-server-security": (text) =>
    hasAnyOrUnicodeEscape(text, ["upgrade", "Upgrade", "WebSocket"]) ||
    // `new ws.Server()` from `import ws from "ws"`.
    (text.includes("Server") && hasAny(text, ['"ws"', "'ws'", "`ws`"])),
  "effect-ui-security": (text) => hasAnyOrUnicodeEscape(text, ["effect/ui"]),
  "prefer-zod-validate": (text) => hasAnyOrUnicodeEscape(text, ["zod"]),
  "import-boundaries": (text) => hasAnyOrUnicodeEscape(text, ["import", "export", "require"]),
  "no-restricted-import-names": (text) => hasAnyOrUnicodeEscape(text, ["import", "export", "require"]),
  "zod-schema-name": (text) => hasAnyOrUnicodeEscape(text, ["zod"]),
  "no-boolean-sort-comparator": (text) => hasAnyOrUnicodeEscape(text, ["sort", "toSorted"]),
  "require-readable-spacing": (_text, filename) => !filename.endsWith(".d.ts"),
  "slow-test-reason": (text) => hasAnyOrUnicodeEscape(text, ["slow", "setTimeout"]),
  "no-real-time-wait-in-tests": (text) =>
    hasAnyOrUnicodeEscape(text, [
      "setTimeout",
      "setInterval",
      "waitForTimeout",
      "networkidle",
      "timers/promises",
      "scheduler",
      "sleep",
      "isVisible",
      "isHidden",
      "isEnabled",
      "isDisabled",
      "isChecked",
      "isEditable",
    ]),
};

/**
 * Options that make a rule with an empty default visitor show its handlers to discovery. Each covers
 * `src/app.tsx`, the stub's file, so the rule builds its full visitor.
 */
const DISCOVERY_OPTIONS: Readonly<Record<string, readonly unknown[]>> = {
  "import-boundaries": [{ policies: [{ files: ["**"], patterns: [{ regex: "^x$", message: "x" }] }] }],
  "no-restricted-import-names": [{ paths: [{ name: "x", importNames: ["x"], message: "x" }] }],
};

const DISCOVERY_STUB_CONTEXT: RuleContext = {
  filename: "src/app.tsx",
  cwd: "/tmp",
  options: [],
  sourceCode: {
    text: "",
    getText: () => "",
    getAllComments: () => [],
    getLocFromIndex: () => ({ line: 1, column: 0 }),
    getDeclaredVariables: () => [],
    getScope: () => undefined,
  },
  report: () => {},
};

/**
 * Wrap a `RuleModule` with Oxlint's native `createOnce` + `before()`/`after()` hooks.
 *
 * - Keeps `create` intact for ESLint or direct callers.
 * - Discovers the rule's visitor node keys once at load time.
 * - On each file, evaluates the optional `precheck(text, filename)` before constructing
 *   the per-file visitor; returning `false` lets Oxlint skip AST traversal for this rule.
 */
export function optimizeRule(name: string, rule: RuleModule): RuleModule {
  if (rule.createOnce !== undefined) return rule;
  const precheck = RULE_PRECHECKS[name];
  const discoveryOptions = DISCOVERY_OPTIONS[name];
  const sample = rule.create(
    discoveryOptions === undefined ? DISCOVERY_STUB_CONTEXT : { ...DISCOVERY_STUB_CONTEXT, options: discoveryOptions },
  );
  const keys = Object.keys(sample);
  if (keys.length === 0) return rule;

  return {
    meta: rule.meta,
    create: rule.create,
    createOnce(context): RuleVisitorWithHooks {
      let active: RuleVisitor | undefined;
      const handlers: Record<string, (node: AstNode) => void> = {};
      for (const key of keys) {
        handlers[key] = (node: AstNode): void => {
          active?.[key]?.(node);
        };
      }
      return {
        ...handlers,
        before(): boolean | undefined {
          if (precheck !== undefined) {
            const text = context.sourceCode.text;
            const filename = context.filename;
            if (!precheck(text, filename, context.options ?? [])) {
              active = undefined;
              return false;
            }
          }
          active = rule.create(context);
          // A rule with nothing to check in this file returns no handlers, so skip its AST walk.
          if (Object.keys(active).length === 0) {
            active = undefined;
            return false;
          }
          return undefined;
        },
        after(): void {
          active = undefined;
        },
      };
    },
  };
}
