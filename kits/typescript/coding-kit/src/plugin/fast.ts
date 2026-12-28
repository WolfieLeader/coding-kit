import type { AstNode, RuleContext, RuleModule, RuleVisitor, RuleVisitorWithHooks } from "./ast.ts";
import { RTL } from "./rules/isolate-names.ts";
import { DECLARES_TEST } from "./rules/no-leaky-test-globals.ts";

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

/** An escape of a string or a name: `\u{6f}`, `\u006f`, `\x6f`, the octal `\157`, or one of a single character, `\o`. */
const ESCAPE = /\\(?:u\{([\da-fA-F]+)\}|u([\da-fA-F]{4})|x([\da-fA-F]{2})|([0-3][0-7]{0,2}|[4-7][0-7]?)|(\r\n|[^]))/g;
/** A line that goes on, and `\n` and the like: neither is part of a needle. */
const LINE_END = /[\r\n\u2028\u2029]/;
const CONTROL = /[bfnrtv]/;
/** Where two strings become one: `"a" + "b"`, and both ends of `${"b"}` in a template. */
const JOINT = /["'`]\s*\+\s*["'`]|\$\{\s*["'`]|["'`]\s*\}/g;

function decodeEscape(
  _escape: string,
  braced?: string,
  unicode?: string,
  byte?: string,
  octal?: string,
  char = "",
): string {
  const hex = braced ?? unicode ?? byte;
  if (hex === undefined && octal === undefined) return LINE_END.test(char) ? "" : CONTROL.test(char) ? " " : char;
  const code = hex === undefined ? Number.parseInt(octal ?? "", 8) : Number.parseInt(hex, 16);
  return code <= 0x10_ff_ff ? String.fromCodePoint(code) : "";
}

let latest = { text: "", decoded: "" };

/** The text with its strings and names as the program sees them. Every rule asks about the same file, one after another. */
function decode(text: string): string {
  if (latest.text !== text) latest = { text, decoded: text.replace(ESCAPE, decodeEscape).replace(JOINT, "") };
  return latest.decoded;
}

/** Whether a file has one of these in its text, or in a string or a name: `node:crypto` is in `from "node:crypt\x6f"`. */
function mentions(text: string, needles: readonly string[]): boolean {
  return hasAny(text, needles) || hasAny(decode(text), needles);
}

function matches(text: string, pattern: RegExp): boolean {
  return pattern.test(text) || pattern.test(decode(text));
}

const LOCATION = /location/i;
const ALLOW_ORIGIN = /access-control-allow-origin/i;
const DEFINE = /\bdefine\b/;
const SHA2 = /sha_?(?:256|384|512)/i;
const TX_NAME = /\b(?:tx|trx)\b/;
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
  "no-local-date-string": (text) => mentions(text, ["Date"]),
  "require-fetch-deadline": (text) => mentions(text, ["fetch", "upstash", "connectrpc"]),
  "fetch-body-consumed": (text) => mentions(text, ["fetch"]),
  "no-dynamic-regexp": (text) => mentions(text, ["RegExp", "match", "search"]),
  // React Router's `replace(next)`, and a header in any case: `LOCATION`.
  "safe-redirect": (text) => mentions(text, ["redirect", "Redirect", "replace", "href"]) || matches(text, LOCATION),
  "drizzle-no-outer-db-in-tx": (text, _filename, [given]) => {
    const { openers = [] } = (given ?? {}) as { readonly openers?: readonly string[] };
    return mentions(text, ["transaction", ...openers]) || matches(text, TX_NAME);
  },
  "drizzle-write-needs-where": (text) => mentions(text, ["update", "delete"]),
  // Drizzle's and Kysely's `selectFrom`, Prisma's `findMany` and `groupBy`, and TypeORM's `findBy`.
  "no-query-in-loop": (text) => mentions(text, ["select", "find", "count", "aggregate", "groupBy"]),
  "drizzle-sql-traps": (text) => mentions(text, ["drizzle-orm"]),
  "drizzle-no-legacy-v0-api": (text) => mentions(text, ["relations", "enableRLS"]),
  "drizzle-column-types": (text) => mentions(text, ["pg-core"]),
  "require-select-columns": (text) => mentions(text, ["select", "findMany", "findFirst", "returning"]),
  "effect-pipe": (text) => mentions(text, ["pipe", "Effect", "effect", "Option", "Exit"]),
  "effect-error-channel": (text) => mentions(text, ["effect", "Effect"]),
  "effect-no-legacy-v3": (text) => mentions(text, ["effect", "Effect"]),
  "try-holds-only-io": (text, _filename, [given]) => {
    const { importedWrappers = {} } = (given ?? {}) as { readonly importedWrappers?: Readonly<Record<string, number>> };
    return mentions(text, ["effect", "Effect", ...Object.keys(importedWrappers)]);
  },
  "no-redacted-value": (text) => mentions(text, ["Redacted", "effect"]),
  "require-catch-binding": (text) => mentions(text, ["catch"]),
  "no-json-parse-cast": (text) => mentions(text, ["parse"]),
  "no-unguarded-throwing-builtin": (text) => mentions(text, ["JSON", "decodeURI", "atob", "BigInt"]),
  "react-effect-discipline": (text) => mentions(text, ["useEffect", "useLayoutEffect"]),
  // JSX names have no escapes, and a space or a comment can stand on either side: `< img`, `disabled = {…}`.
  "react-no-leaked-render": (text) => text.includes("&&") && text.includes("<"),
  "no-static-element-id": (text) => text.includes("<"),
  "no-pending-disabled": (text) => text.includes("disabled") && text.includes("<"),
  "require-image-dimensions": (text) => text.includes("img"),
  "no-inline-styles": (text) => text.includes("style") && text.includes("<"),
  "no-zoom-lock": (text) => matches(text, ZOOM_LOCK),
  "no-case-mismatched-compare": (text) =>
    mentions(text, ["toLowerCase", "toUpperCase", "toLocaleLowerCase", "toLocaleUpperCase"]),
  "safe-file-mode": (text) => mentions(text, ["chmod", "mkdir", "open", "writeFile", "appendFile", "mkdtemp", "mode"]),
  "no-leaked-interval": (text) => mentions(text, ["setInterval"]),
  "shutdown-handles-sigterm": (text) => mentions(text, ["SIGINT", "launch"]),
  "no-blocking-kdf": (text) =>
    mentions(text, ["pbkdf2Sync", "scryptSync", "argon2Sync", "hashSync", "verifySync", "compareSync"]),
  "no-cwd-relative-read": (text) => mentions(text, ["fs", "Bun", "bun"]),
  "no-tls-verify-off": (text) =>
    mentions(text, [
      "rejectUnauthorized",
      "NODE_TLS_REJECT_UNAUTHORIZED",
      "checkServerIdentity",
      "drizzle-orm/postgres",
    ]),
  "no-shell-exec": (text) =>
    mentions(text, ["child_process", "exec", "spawn", "shell"]) ||
    // Bun Shell: a `$` tag imported from "bun" or read from `Bun`.
    (mentions(text, ["$"]) && mentions(text, ["bun", "Bun"])),
  "bounded-decompress": (text) =>
    mentions(text, [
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
  // `argon2.hash(password, { salt })` and `sha256(text)` come from packages. `CryptoHasher`, `MD5` and `SHA1` are Bun's.
  // A version of TLS goes by its option: `TLSv${v}` can be any. The rest is on `crypto`, by import or as a global.
  "no-weak-crypto": (text) =>
    mentions(text, ["minVersion", "DEFAULT_MIN_VERSION", "crypto", "CryptoHasher", "MD5", "SHA1", "argon2"]) ||
    matches(text, SHA2),
  "require-secure-cookie-flags": (text) => mentions(text, ["cookie", "Cookie", "COOKIE"]),
  "throw-route-answers": (text, _filename, [given]) => {
    const { functions = [] } = (given ?? {}) as { readonly functions?: readonly string[] };
    return mentions(text, ["redirect", "Redirect", "notFound", "forbidden", "unauthorized", ...functions]);
  },
  "use-tanstack-query-stable-client": (text) => mentions(text, ["QueryClient"]),
  "no-tanstack-query-void-query-fn": (text) =>
    mentions(text, [
      "useQuery",
      "useSuspenseQuery",
      "useInfiniteQuery",
      "useSuspenseInfiniteQuery",
      "queryOptions",
      "infiniteQueryOptions",
    ]),
  "create-route-property-order": (text) =>
    mentions(text, ["createFileRoute", "createRootRoute", "createRoute", "createLazyFileRoute"]),
  "require-server-input-validation": (text) =>
    mentions(text, ["createServerFn", "defineAction", "use server", "connectrpc", "json"]),
  "nextjs-security": (text) =>
    mentions(text, [
      "use cache",
      "NextResponse",
      "runtime",
      "allowedOrigins",
      "exposeTestingApiInProductionBuild",
      "dangerouslyAllowSVG",
    ]),
  "no-public-env-secret": (text) =>
    mentions(text, ["PUBLIC_", "VITE_", "REACT_APP_", "GATSBY_"]) ||
    // Vite's `define: { … }`, with `process.env` or `loadEnv` in it.
    (mentions(text, ["env", "Env"]) && matches(text, DEFINE)),
  "no-raw-html-sinks": (text) =>
    mentions(text, [
      "innerHTML",
      "outerHTML",
      "srcdoc",
      "insertAdjacentHTML",
      "createContextualFragment",
      "HTMLUnsafe",
    ]) ||
    (mentions(text, ["write"]) && mentions(text, ["document", "Document"])),
  "hono-security-and-rpc": (text) => mentions(text, ["hono", "cors", "onError"]) || matches(text, ALLOW_ORIGIN),
  "effect-server-security": (text) => mentions(text, ["cors", "toWebHandler", "BunHttpServer"]),
  "astro-security": (text) => mentions(text, ["pathname", "checkOrigin", "allowedDomains"]),
  "websocket-server-security": (text) =>
    mentions(text, ["upgrade", "Upgrade", "WebSocket"]) ||
    // `new ws.Server()` from `import ws from "ws"`.
    (mentions(text, ["Server"]) && mentions(text, ['"ws"', "'ws'", "`ws`"])),
  "effect-ui-security": (text) => mentions(text, ["effect/ui"]),
  "prefer-zod-validate": (text) => mentions(text, ["zod"]),
  "import-boundaries": (text) => mentions(text, ["import", "export", "require"]),
  "no-restricted-import-names": (text) => mentions(text, ["import", "export", "require"]),
  "zod-schema-name": (text) => mentions(text, ["zod"]),
  "no-boolean-sort-comparator": (text) => mentions(text, ["sort", "toSorted"]),
  "require-readable-spacing": (_text, filename) => !filename.endsWith(".d.ts"),
  "no-leaky-test-globals": (text) => matches(text, DECLARES_TEST),
  "reuse-intl": (text) => mentions(text, ["Intl", "toLocale"]),
  // JSX text may write a letter as `&#1488;`.
  "isolate-names": (text) => matches(text, RTL) || text.includes("&#"),
  "no-pooled-session-state": (text) => mentions(text, ["sql", "query", "Raw", "exec", "prepare", "raw", "unsafe"]),
  "slow-test-reason": (text) => mentions(text, ["slow", "setTimeout"]),
  "no-real-time-wait-in-tests": (text) =>
    mentions(text, [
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
  "isolate-names": [{ names: ["x"] }],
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
