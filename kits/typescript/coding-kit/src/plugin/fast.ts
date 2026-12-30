import {
  isTypeChecked,
  type AstNode,
  type RuleContext,
  type RuleModule,
  type RuleVisitor,
  type RuleVisitorWithHooks,
} from "./ast.ts";
import { classFunctionNames } from "./class-lists.ts";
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

/**
 * Whether a file has one of these in its text, or in a string or a name: `node:crypto` is in `from "node:crypt\x6f"`. The
 * decoded text keeps every word of the text, so one search finds both.
 */
function mentions(text: string, needles: readonly string[]): boolean {
  return hasAny(decode(text), needles);
}

/** The same for `"effect`, with the quote that decoding can take away. */
function mentionsQuoted(text: string, needles: readonly string[]): boolean {
  return hasAny(text, needles) || mentions(text, needles);
}

function matches(text: string, pattern: RegExp): boolean {
  const decoded = decode(text);
  return pattern.test(text) || (decoded !== text && pattern.test(decoded));
}

/** `from "effect"` and `import("effect/Effect")`. A `useEffect` is no part of Effect. */
const FROM_EFFECT = ['"effect', "'effect", "`effect"];
const LOCATION = /location/i;
const SHORT_CLIENTS = ["got", "http", "ky"].flatMap((name) => [`"${name}"`, `'${name}'`, `\`${name}\``]);
const HOST_HEADER = /host|authority/i;
const CACHE_HEADER = /cache-control|surrogate-control/i;
const JUNK_NAME = /utils?|helpers?|common|shared|misc|experiments/i;
const FINDS_OR_COUNTS = /\b(?:includes|indexOf|lastIndexOf|findIndex|search|length|size)\b/;
const FILLS = /\b(?:push|unshift|add|set|delete|clear|splice|sort|reverse|fill)\b/;
/** `import("./a.ts")`, and not `import { a } from "./a.ts"`. */
const LOADS_CODE =
  /\b(?:require|createRequire|Function|constructor|vm|worker_threads|v8|noent|replaceEntities|insecureHTTPParser)\b|node-serialize|\bimport\s*(?![\s\w{*"'$])/;
const LISTS_KEYS = /\b(?:for|keys|entries|ownKeys)\b/;
const SENDS_TEXT = /Response|html|\b(?:raw|end|send|write|body|newResponse)\b/;
const TAKES_SQL =
  /\b(?:raw|identifier|unsafe|concat|join|query|queryTyped|execute|exec|prepare|copyFrom|copyTo|cursor|stream|all|get|run)\b|RawUnsafe|drizzle|postgres|pg/;
const TOKEN_CODE = /jwt|jose|jsonwebtoken|grant_type/i;
const METRIC = /metric|counter|gauge|histogram|summary|meter/i;
const LOGGER = /\b(?:console|consola|pino|log|logger|Effect)\b|Log(?:ger)?\b/;
const LOGS_OR_ANSWERS =
  /Response|\b(?:[cC]onsole|logger|log|pino|Sentry|Effect|std(?:out|err)|development|json|text|html|body|send|unsafeJson|raw|end|write)\b/;
/** The words of a name that `no-plain-secret-compare` takes for a secret, before it splits the name. */
const SECRET_NAME =
  /pass[\W_]*(?:word|wd|phrase|code)|secret|token|bearer|authorization|jwt|cookie|cvv|ssn|hmac|signature|otp|pin|auth[\W_]*header|(?:access|api|private|signing|encryption)[\W_]*key|credit[\W_]*card|card[\W_]*number|(?:auth|backup|email|login|mfa|time|recovery|reset|security|sms|tfa|factor|verification)[\W_]*code/i;
const TESTS = /\b(?:expect|it|test)\b/;
const DISABLES = /(?:eslint|oxlint)-disable/;
/** `className=` in JSX, and not `class List {`. */
const CLASS_ATTRIBUTE = /ClassName|className|\bclass\s*(?![\s\w{$])/;
const CLOCK = /\bdate\b|now|timestamp|temporal/i;
const PREDICATE = /\b(?:is|asserts)\b/;
const IS_HELPER = /is[A-Z]/;
const BRANCHES = /\b(?:switch|if)\b/;
const SRCDOC = /srcdoc/i;
const ALLOW_ORIGIN = /access-control-allow-origin/i;
const DEFINE_OR_EXTRA = /\b(?:define|extra)\b/;
const SHA2 = /sha_?(?:256|384|512)/i;
const TX_NAME = /\b(?:tx|trx)\b|(?:with|in|run)_?(?:tx|trx|transaction)\b/i;
const ZOOM_LOCK = /maximum-?scale|user-?scalable/i;

/** Whether a file has a class list: a `className`, or a call such as `cn(…)`. */
function listsClasses(text: string, [given]: readonly unknown[]): boolean {
  const { classFunctions } = (given ?? {}) as { readonly classFunctions?: readonly string[] };
  return (text.includes("<") && CLASS_ATTRIBUTE.test(text)) || mentions(text, [...classFunctionNames(classFunctions)]);
}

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
  "safe-redirect": (text) =>
    mentions(text, ["redirect", "Redirect", "replace", "href", "navigateTo"]) || matches(text, LOCATION),
  "drizzle-no-outer-db-in-tx": (text, _filename, [given]) => {
    const { openers = [] } = (given ?? {}) as { readonly openers?: readonly string[] };
    return mentions(text, ["transaction", ...openers]) || matches(text, TX_NAME);
  },
  "drizzle-write-needs-where": (text) => mentions(text, ["update", "delete"]),
  // Drizzle's and Kysely's `selectFrom`, Prisma's `findMany` and `groupBy`, and TypeORM's `findBy`.
  "no-query-in-loop": (text) => mentions(text, ["select", "find", "count", "aggregate", "groupBy"]),
  "drizzle-sql-traps": (text) => mentions(text, ["drizzle-orm"]),
  "drizzle-column-types": (text) => mentions(text, ["pg-core"]),
  "require-select-columns": (text) => mentions(text, ["select", "findMany", "findFirst", "returning"]),
  "effect-error-channel": (text) => mentionsQuoted(text, FROM_EFFECT),
  "try-holds-only-io": (text, _filename, [given]) => {
    const { importedWrappers = {} } = (given ?? {}) as { readonly importedWrappers?: Readonly<Record<string, number>> };
    return mentionsQuoted(text, [...FROM_EFFECT, ...Object.keys(importedWrappers)]);
  },
  "no-redacted-value": (text) => mentionsQuoted(text, FROM_EFFECT),
  "require-catch-binding": (text) => mentions(text, ["catch"]),
  "no-json-parse-cast": (text) => mentions(text, ["parse"]),
  "no-unguarded-throwing-builtin": (text) => mentions(text, ["JSON", "decodeURI", "atob", "BigInt"]),
  "react-effect-discipline": (text) => mentions(text, ["useEffect", "useLayoutEffect"]),
  // JSX names have no escapes, and a space or a comment can stand on either side: `< img`, `disabled = {…}`.
  "react-no-leaked-render": (text) => text.includes("&&") && text.includes("<"),
  "no-static-element-id": (text) => text.includes("<") && text.includes("id"),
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
    (text.includes("$") && mentions(text, ["bun", "Bun"])),
  "bounded-decompress": (text) =>
    mentions(text, [
      "zlib",
      "fflate",
      "DecompressionStream",
      "gunzip",
      "Gunzip",
      "inflate",
      "Inflate",
      "zstd",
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
    return mentions(text, [
      "redirect",
      "Redirect",
      "notFound",
      "forbidden",
      "unauthorized",
      "navigateTo",
      "abortNavigation",
      "createError",
      "sveltejs/kit",
      ...functions,
    ]);
  },
  "use-tanstack-query-stable-client": (text) => mentions(text, ["QueryClient"]),
  "no-tanstack-query-void-query-fn": (text) => mentions(text, ["queryFn"]),
  "create-route-property-order": (text) => mentions(text, ["createFileRoute", "createRootRoute", "createRoute"]),
  "require-server-input-validation": (text) =>
    mentions(text, [
      "createServerFn",
      "createMiddleware",
      "defineAction",
      "use server",
      "connectrpc",
      "json",
      "parseBody",
      "readBody",
      "getQuery",
      "getRouterParams",
      "app/server",
    ]),
  "nextjs-security": (text) =>
    mentions(text, [
      "use cache",
      "NextResponse",
      "runtime",
      "allowedOrigins",
      "exposeTestingApiInProductionBuild",
      "dangerouslyAllowSVG",
      "dangerouslyAllowLocalIP",
    ]),
  "no-public-env-secret": (text, filename) =>
    mentions(text, ["PUBLIC_", "VITE_", "REACT_APP_", "GATSBY_", "runtimeConfig", "defineEnvVars", "envField"]) ||
    // Vite's `define: { … }`, Next's `env: { … }` and Expo's `extra: { … }`, with `process.env` or `loadEnv` in it.
    (mentions(text, ["env", "Env"]) && (matches(text, DEFINE_OR_EXTRA) || filename.includes("next.config."))),
  "no-token-in-web-storage": (text) => mentions(text, ["localStorage", "sessionStorage"]),
  "no-raw-html-sinks": (text) =>
    matches(text, SRCDOC) ||
    mentions(text, [
      "innerHTML",
      "outerHTML",
      "insertAdjacentHTML",
      "createContextualFragment",
      "HTMLUnsafe",
      "createRawSnippet",
    ]) ||
    (mentions(text, ["write"]) && mentions(text, ["document", "Document"])),
  "hono-security-and-rpc": (text) => mentions(text, ["hono", "cors", "onError"]) || matches(text, ALLOW_ORIGIN),
  "effect-server-security": (text) =>
    mentions(text, ["cors", "toWebHandler", "BunHttpServer", "MaxBodySize", "HttpClient"]),
  "astro-security": (text) => mentions(text, ["pathname", "checkOrigin", "allowedDomains"]),
  "nuxt-security": (text) =>
    mentions(text, [
      "EventHandler",
      "eventHandler",
      "defineNuxtRouteMiddleware",
      "ref",
      "shallowRef",
      "reactive",
      "shallowReactive",
    ]),
  "sveltekit-security": (text) => mentions(text, ["pathname", "load", "trustedOrigins", "checkOrigin"]),
  "svelte-runes": (text, filename) => filename.includes(".svelte") && mentions(text, ["$", "export"]),
  "react-native-footguns": (text) => mentions(text, ["react-native"]),
  "react-native-security": (text) =>
    mentions(text, [
      "openURL",
      "async-storage",
      "react-native-mmkv",
      "react-native-webview",
      "usesCleartextTraffic",
      "NSAllowsArbitraryLoads",
    ]),
  "websocket-server-security": (text) =>
    mentions(text, ["upgrade", "Upgrade", "WebSocket"]) ||
    // `new ws.Server()` from `import ws from "ws"`.
    (mentions(text, ["Server"]) && mentionsQuoted(text, ['"ws"', "'ws'", "`ws`"])),
  "effect-ui-security": (text) => mentions(text, ["effect/ui"]),
  "prefer-zod-validate": (text) => mentions(text, ["zod"]),
  "import-boundaries": (text) => mentions(text, ["import", "export", "require", "Date"]),
  "no-restricted-import-names": (text) => mentions(text, ["import", "export", "require"]),
  "no-boolean-sort-comparator": (text, filename) => !isTypeChecked(filename) && mentions(text, ["sort", "toSorted"]),
  "no-leaky-test-globals": (text) => matches(text, DECLARES_TEST),
  "reuse-intl": (text) => mentions(text, ["Intl", "toLocale"]),
  // JSX text may write a letter as `&#1488;`.
  "isolate-names": (text) => matches(text, RTL) || text.includes("&#"),
  "no-pooled-session-state": (text) => mentions(text, ["sql", "query", "Raw", "exec", "prepare", "raw", "unsafe"]),
  "slow-test-reason": (text) => mentions(text, ["slow", "setTimeout"]),
  // The names of the clients in `opensAddress()`.
  "no-plain-http": (text) =>
    mentions(text, ["fetch", "axios", "undici", "node:http", "WebSocket", "EventSource"]) ||
    mentionsQuoted(text, SHORT_CLIENTS),
  "no-host-header-link": (text) => matches(text, HOST_HEADER) || (mentions(text, ["URL"]) && mentions(text, ["url"])),
  "no-public-cache-with-cookie": (text) => matches(text, CACHE_HEADER),
  "no-constant-lookup": (text) => matches(text, FINDS_OR_COUNTS),
  "no-junk-drawer-folders": (_text, filename) => JUNK_NAME.test(filename),
  "no-write-only-collection": (text) => matches(text, FILLS),
  "no-identical-branches": (text) => text.includes("else") || text.includes("?"),
  "no-code-from-input": (text) => matches(text, LOADS_CODE),
  "no-dropped-check": (text) =>
    mentions(text, ["Response", "hono", "safeParse", "verify", "compare", "timingSafeEqual", "createDecipheriv"]),
  "no-proto-merge": (text) => text.includes("[") && matches(text, LISTS_KEYS),
  "no-raw-html-answer": (text) => matches(text, SENDS_TEXT),
  // `${id}` in any template can be a part of a query. The rest stands in a call that takes one, or that builds one.
  "no-raw-sql-sinks": (text) => text.includes("${") || text.includes("+") || matches(text, TAKES_SQL),
  "no-stale-write": (text) => mentions(text, ["update", "onConflictDoUpdate"]),
  "require-origin-check": (text) =>
    mentions(text, ["endsWith", "includes", "indexOf", "startsWith", "addEventListener", "postMessage", "onmessage"]),
  "require-token-checks": (text) => matches(text, TOKEN_CODE),
  "safe-telemetry-keys": (text) =>
    mentions(text, [
      "setAttribute",
      "annotate",
      "tagged",
      "withAttributes",
      "addEvent",
      "startActiveSpan",
      "startSpan",
      "withSpan",
    ]) || matches(text, METRIC),
  "env-only-in-config": (text) => mentions(text, ["env"]),
  "structured-logs": (text) => matches(text, LOGGER),
  "no-dynamic-member-write": (text) => text.includes("["),
  "no-sensitive-output": (text, _filename, [given]) => {
    const { extraLogCallees = [] } = (given ?? {}) as { readonly extraLogCallees?: readonly string[] };
    return (
      matches(text, LOGS_OR_ANSWERS) ||
      mentions(
        text,
        extraLogCallees.map((path) => path.split(".").at(-1) ?? ""),
      )
    );
  },
  "no-plain-secret-compare": (text, _filename, [given]) => {
    const { extraSecretNames = [] } = (given ?? {}) as { readonly extraSecretNames?: readonly string[] };
    return extraSecretNames.length > 0 || matches(text, SECRET_NAME);
  },
  "no-unfailable-test": (text) => matches(text, TESTS),
  // Nothing escapes a comment.
  "disable-needs-reason": (text, _filename, [given]) => {
    const { disallowNonDirectiveComments } = (given ?? {}) as { readonly disallowNonDirectiveComments?: boolean };
    return disallowNonDirectiveComments === true || DISABLES.test(text);
  },
  "design-system-footguns": (text, _filename, options) => listsClasses(text, options),
  "no-raw-colors": (text, _filename, options) => listsClasses(text, options),
  "no-arbitrary-values": (text, _filename, options) => mentions(text, ["["]) && listsClasses(text, options),
  "database-clock": (text) => matches(text, CLOCK),
  "no-append-only-writes": (text, _filename, [given]) => {
    const { sqlTags = ["sql"] } = (given ?? {}) as { readonly sqlTags?: readonly string[] };
    return mentions(text, ["update", "delete", "insert", "raw", "execute", "query", "Unsafe", ...sqlTags]);
  },
  "no-type-predicates": (text, _filename, [given]) => {
    const { disallowIsHelpers } = (given ?? {}) as { readonly disallowIsHelpers?: boolean };
    return PREDICATE.test(text) || (disallowIsHelpers === true && matches(text, IS_HELPER));
  },
  "prefer-lookup-object": (text) => BRANCHES.test(text),
  "require-openapi-routes": (text) => mentions(text, ["hono"]),
  "schema-table-exports": (text) => text.includes("export"),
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
  "import-boundaries": [{ policies: [{ files: ["**"], patterns: [{ regex: "^x$", message: "x" }], banNow: true }] }],
  "isolate-names": [{ names: ["x"] }],
  "no-append-only-writes": [{ tables: ["x"] }],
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
