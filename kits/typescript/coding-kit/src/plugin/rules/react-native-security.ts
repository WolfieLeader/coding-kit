import {
  bindingOf,
  closest,
  findVariable,
  FUNCTION_TYPES,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  importedName,
  isAstNode,
  isNullishOrEmpty,
  isUndefinedNode,
  nameOf,
  resolveAllStaticStringValues,
  resolveConstExpr,
  resolveStaticBoolean,
  resolveStaticString,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { attributeOf, attributeValue, createComponentTracker, hasSpreadProps, isPropOn } from "../jsx-components.ts";
import { isGuarded, isInside, matchedBy, originOf, textOf } from "../origin.ts";
import { pinsSchemeOf } from "../scheme-pattern.ts";
import { namesToken, storedToken } from "../stored-token.ts";

// Facts below are checked against react-native 0.89.1, react-native-webview 17.2.0, react-native-mmkv 4.3.2 and
// @react-native-async-storage/async-storage 3.2.1; atlases/typescript/expo-react-native.md has the sources.

const ASYNC_STORAGE = "@react-native-async-storage/async-storage";
const MMKV = "react-native-mmkv";
const WEBVIEW = "react-native-webview";

/** They show what an app writes as it is: AsyncStorage on version 2 and 3, and MMKV without a key. */
const ENTRY_WRITES = new Set(["mergeItem", "setItem"]);
const LIST_WRITES = new Set(["multiMerge", "multiSet", "setMany"]);
/** They read and write one entry, by its key. */
const ENTRY_HOOKS = new Set(["useAsyncStorage", "useMMKVBuffer", "useMMKVObject", "useMMKVString"]);
/** A push token gets a phone notifications, and opens no account. */
const PUSH_TOKEN = /apns|device_?token|fcm|notification|push/i;

/** What a link into the app says. Every route of Expo Router has one. */
const LINK_READS = new Set([
  "getInitialURL",
  "useGlobalSearchParams",
  "useLinkingURL",
  "useLocalSearchParams",
  "useURL",
]);
/** Props whose callback gets what a web page or a printed code says. */
const OUTSIDE_CALLBACKS = new Set([
  "onBarcodeScanned",
  "onMessage",
  "onNavigationStateChange",
  "onOpenWindow",
  "onShouldStartLoadWithRequest",
]);
/** What goes in comes out. */
const PASSING_FUNCTIONS = new Set(["String", "decodeURI", "decodeURIComponent", "encodeURI"]);
const PASSING_METHODS = new Set([
  "replace",
  "replaceAll",
  "slice",
  "split",
  "substring",
  "toLowerCase",
  "toString",
  "toUpperCase",
  "trim",
  "trimEnd",
  "trimStart",
]);

/**
 * Whether a function gets what someone outside the app wrote: `onMessage={(event) => …}`,
 * `Linking.addEventListener("url", open)` and `Linking.getInitialURL().then((url) => …)`.
 */
function isOutsideCallback(fn: AstNode, context: RuleContext): boolean {
  const name = bindingOf(fn);
  const uses = name === undefined ? [] : (findVariable(name, context)?.references ?? []);
  return [fn, ...uses.map(({ identifier }) => identifier)].some((holder) => {
    const { parent } = holder;
    if (parent?.type === "JSXExpressionContainer") {
      const prop = parent.parent?.type === "JSXAttribute" ? parent.parent.name : undefined;
      return isAstNode(prop) && OUTSIDE_CALLBACKS.has(String(prop.name));
    }
    if (parent?.type !== "CallExpression" || parent.callee === holder) return false;
    const callee = unwrapExpression(parent.callee);
    const [first, second] = parent.arguments ?? [];
    if (nameOf(callee) === "then") return first === holder && outsideNames(callee?.object, context) !== undefined;
    return (
      second === holder &&
      resolveStaticString(first, context) === "url" &&
      isPhoneLink(callee, "addEventListener", context)
    );
  });
}

/** Whether a call is one of the phone's own `Linking`, also as `RN.Linking.openURL` or under another name. */
function isPhoneLink(callee: AstNode | undefined, method: string, context: RuleContext): boolean {
  const { from, name } = importedName(callee, context) ?? {};
  if (from !== undefined) {
    return (from === "react-native" && name === `Linking.${method}`) || (from === "expo-linking" && name === method);
  }
  const owner = getMemberPropertyName(callee) === method ? importedName(callee?.object, context) : undefined;
  return owner?.from === "react-native" && owner.name === "Linking";
}

/** What a call gives back much as it got it: `url` in `decodeURI(url)`, `url.trim()` and `JSON.parse(url)`. */
function passedThrough(call: AstNode): AstNode | null | undefined {
  const callee = unwrapExpression(call.callee);
  const name = nameOf(callee) ?? "";
  const [first] = call.arguments ?? [];
  if (callee?.type !== "MemberExpression") return PASSING_FUNCTIONS.has(name) ? first : undefined;
  if (name === "parse" && nameOf(callee.object) === "JSON") return first;
  return PASSING_METHODS.has(name) ? callee.object : undefined;
}

/** The names of a variable that is set once, from outside, or that a callback of `OUTSIDE_CALLBACKS` gets. */
function outsideVariable(
  name: AstNode,
  context: RuleContext,
  names: readonly AstNode[],
): readonly AstNode[] | undefined {
  const variable = findVariable(name, context);
  if (variable?.references.some((ref) => ref.init !== true && ref.isWrite?.() === true) === true) return undefined;
  const defined = variable?.defs?.[0]?.node;
  if (defined?.type === "VariableDeclarator") return outsideNames(defined.init, context, [...names, name]);
  const isOutside = defined !== undefined && FUNCTION_TYPES.has(defined.type) && isOutsideCallback(defined, context);
  return isOutside ? [...names, name] : undefined;
}

/**
 * The names under which a value from outside gets here, or `undefined` when nothing shows that it is one: a link into the
 * app, a message of a web page or a scanned code. A text that the code starts itself (`tel:${phone}`) is none: that
 * picks what opens.
 */
function outsideNames(
  node: AstNode | null | undefined,
  context: RuleContext,
  names: readonly AstNode[] = [],
): readonly AstNode[] | undefined {
  const value = unwrapExpression(node);
  // `const url = url ?? HOME` leads back to itself.
  if (value === undefined || names.length > 8) return undefined;
  const read = (part: AstNode | null | undefined, passed = names): readonly AstNode[] | undefined =>
    outsideNames(part, context, passed);
  switch (value.type) {
    case "Identifier":
      return outsideVariable(value, context, names);
    case "MemberExpression": {
      // A check of `params.id` says nothing about `params.url`, so `params` is no name of it.
      const found = read(value.object, []);
      if (found === undefined) return undefined;
      // `parsed.href` is the whole URL again, so a check of `parsed` or `url` is one of it.
      const isWhole = getMemberPropertyName(value) === "href" && isParsedUrl(value.object, context);
      return [...names, value, ...(isWhole ? found : [])];
    }
    case "AwaitExpression":
      return read(value.argument);
    case "TemplateLiteral":
      return value.quasis?.[0]?.value.raw === "" ? read(value.expressions?.[0]) : undefined;
    case "BinaryExpression":
      return value.operator === "+" ? read(value.left) : undefined;
    case "ConditionalExpression":
      return read(isAstNode(value.consequent) ? value.consequent : undefined) ?? read(value.alternate);
    case "LogicalExpression":
      return (value.operator === "&&" ? undefined : read(value.left)) ?? read(value.right);
    case "NewExpression":
      return isParsedUrl(value, context) ? read(value.arguments?.[0]) : undefined;
    case "CallExpression":
      return LINK_READS.has(nameOf(value.callee) ?? "") ? names : read(passedThrough(value));
    default:
      return undefined;
  }
}

/** `new URL(url)`, also in a const. */
function isParsedUrl(node: AstNode | null | undefined, context: RuleContext): boolean {
  const made = resolveConstExpr(node, context);
  return made?.type === "NewExpression" && getIdentifierName(made.callee) === "URL";
}

/** Whether a test is about a value: it has one of its names, or a const that was made from one. */
function isAbout(test: AstNode, texts: ReadonlySet<string>, context: RuleContext, depth = 0): boolean {
  let found = false;
  walkAst(test, (part) => {
    if (part.type !== "Identifier" && part.type !== "MemberExpression") return !found;
    found ||= texts.has(textOf(part, context));
    const declared = part.type === "Identifier" ? findVariable(part, context)?.defs?.[0]?.node : undefined;
    if (!found && depth < 3 && declared?.type === "VariableDeclarator" && isAstNode(declared.init)) {
      found = isAbout(declared.init, texts, context, depth + 1);
    }
    return !found;
  });
  return found;
}

/** `https://` and `tel:` name a scheme. `http` also starts `http-evil://`, and `/` starts no scheme at all. */
const STARTS_SCHEME = /^(?:[a-z][a-z\d+.-]*:|\/)/i;
/** They say that there is a value, or an app that opens it, and nothing about its scheme. */
const ASKS_NO_SCHEME = new Set([
  ...PASSING_FUNCTIONS,
  "Boolean",
  "canOpenURL",
  "canParse",
  "isArray",
  "isString",
  "parse",
]);
/** Parts of a URL, and of a text, that leave the scheme open. */
const NO_SCHEME_PARTS = new Set(["hash", "host", "hostname", "length", "pathname", "port", "search"]);

/** Whether a prefix pins the scheme. One that another file has is that file's to decide. */
const pinsScheme = (prefix: AstNode | undefined, context: RuleContext): boolean =>
  resolveAllStaticStringValues(prefix, context)?.every((text) => STARTS_SCHEME.test(text)) ?? true;

/** `url.startsWith("https://")`, `/^https?:/.test(url)`, `SCHEMES.has(parsed.protocol)` and `isSafeUrl(url)`. */
function callAsksScheme(call: AstNode, texts: ReadonlySet<string>, context: RuleContext): boolean {
  const callee = unwrapExpression(call.callee);
  const name = nameOf(callee) ?? "";
  const [first] = call.arguments ?? [];
  const { pattern } = matchedBy(call, context);
  if (pattern !== undefined) return isAbout(call, texts, context) && pinsSchemeOf(pattern);
  if (callee?.type === "MemberExpression" && isAstNode(callee.object) && isAbout(callee.object, texts, context)) {
    return name === "match" || (name === "startsWith" && pinsScheme(first, context));
  }
  return !ASKS_NO_SCHEME.has(name) && (call.arguments ?? []).some((argument) => isAbout(argument, texts, context));
}

/** `parsed.protocol === "https:"`, `url === HOME` and `url.indexOf("https://") === 0`. */
function comparisonAsksScheme(test: AstNode, texts: ReadonlySet<string>, context: RuleContext): boolean {
  const sides = [test.left, test.right].map((side) => resolveConstExpr(side, context));
  const start = sides.find((side) => side?.type === "CallExpression" && nameOf(side.callee) === "indexOf");
  if (start !== undefined) {
    return (
      sides.some((side) => side?.value === 0) &&
      isAbout(start, texts, context) &&
      pinsScheme(start.arguments?.[0], context)
    );
  }
  const saysNothing = sides.some(
    (side) =>
      side?.type === "UnaryExpression" ||
      isUndefinedNode(side) ||
      (side?.type === "Literal" && !side.value) ||
      NO_SCHEME_PARTS.has(getMemberPropertyName(side) ?? ""),
  );
  return !saysNothing && isAbout(test, texts, context);
}

/** Whether the code asks for the scheme of a value before it uses it. Which ones it lets through is the reader's to judge. */
function isAsked(use: AstNode, texts: ReadonlySet<string>, context: RuleContext): boolean {
  const inCase = closest(use.parent, ({ type }) => type === "SwitchCase" || FUNCTION_TYPES.has(type));
  const asked = inCase?.type === "SwitchCase" && inCase.test != null ? inCase.parent?.discriminant : undefined;
  if (isAstNode(asked) && getMemberPropertyName(asked) === "protocol" && isAbout(asked, texts, context)) return true;
  return isGuarded(use, context, (part, negated) => {
    if (part.type === "CallExpression") return !negated && callAsksScheme(part, texts, context);
    const isEqual = part.type === "BinaryExpression" && (negated ? /^!==?$/ : /^===?$/).test(part.operator ?? "");
    return isEqual && comparisonAsksScheme(part, texts, context);
  });
}

/** Whether the phone gets a URL whose scheme someone outside the app picks, and nothing asks for it. */
function opensAnything(url: AstNode, context: RuleContext): boolean {
  const names = outsideNames(url, context);
  if (names === undefined) return false;
  const texts = new Set(names.map((name) => textOf(name, context)));
  const uses = names.length === 0 ? [url] : names;
  return !uses.some((use) => isAsked(use, texts, context));
}

/** What the code puts into a script that it writes: `name` in `` `greet("${name}")` ``, in every branch. */
function scriptParts(
  node: AstNode | null | undefined,
  context: RuleContext,
  seen = new Set<AstNode>(),
): readonly AstNode[] {
  const script = resolveConstExpr(node, context);
  // `const script = script + "a"` leads back to itself.
  if (script === undefined || seen.has(script)) return [];
  seen.add(script);
  const read = (part: unknown): readonly AstNode[] => (isAstNode(part) ? scriptParts(part, context, seen) : []);
  if (script.type === "TemplateLiteral") return script.expressions ?? [];
  if (script.type === "ConditionalExpression") return [...read(script.consequent), ...read(script.alternate)];
  if (script.type === "LogicalExpression") return [...read(script.left), ...read(script.right)];
  if (script.type !== "BinaryExpression" || script.operator !== "+") return [];
  return [script.left, script.right].flatMap((side) => {
    const part = resolveConstExpr(side, context);
    if (part === undefined) return [];
    return /^(?:Binary|Conditional|Logical)Expression$|^TemplateLiteral$/.test(part.type) ? read(part) : [part];
  });
}

/** `name: string`, or what a link says. `JSON.stringify(name)` is a value of the script, and no code in it. */
function isInjected(part: AstNode, context: RuleContext): boolean {
  let value = resolveConstExpr(part, context);
  // `JSON.stringify(name).replace(/</g, "\\u003c")`.
  while (
    value?.type === "CallExpression" &&
    /^replace(?:All)?$/.test(getMemberPropertyName(unwrapExpression(value.callee)) ?? "")
  ) {
    value = resolveConstExpr(unwrapExpression(value.callee)?.object, context);
  }
  const callee = value?.type === "CallExpression" ? unwrapExpression(value.callee) : undefined;
  if (nameOf(callee) === "stringify") {
    if (nameOf(callee?.object) === "JSON") return false;
    // A query string keeps the `'` of its values.
    return (value?.arguments ?? [])
      .flatMap((given) =>
        given.type === "ObjectExpression" ? (given.properties ?? []).map((entry) => entry.value) : [given],
      )
      .some((given) => isAstNode(given) && isInjected(given, context));
  }
  const origin = originOf(part, context);
  return origin === "text" || origin === "request" || outsideNames(part, context) !== undefined;
}

/** What keeps an MMKV store from reading as text: no key at all, or one that everyone gets with the app. */
type WeakKey = "mmkv" | "mmkv-shipped-key";

/** How weak the key in the options of a store is, or `undefined` when another file can have a good one. */
function weakKey(options: AstNode | undefined, context: RuleContext): WeakKey | undefined {
  const given = resolveConstExpr(options, context);
  if (given === undefined) return "mmkv";
  if (given.type !== "ObjectExpression") return undefined;
  const key = getObjectProperty(given, "encryptionKey");
  const properties = given.properties ?? [];
  // `{ encryptionKey: "", ...options }`
  if (properties.slice(key === undefined ? 0 : properties.indexOf(key)).some(({ type }) => type === "SpreadElement")) {
    return undefined;
  }
  const value = isAstNode(key?.value) ? resolveConstExpr(key.value, context) : undefined;
  if (value === undefined || isNullishOrEmpty(value)) return "mmkv";
  return resolveAllStaticStringValues(value, context) === undefined ? undefined : "mmkv-shipped-key";
}

/** Whether `storage` in `storage.setItem(…)` is a store that this file shows to be readable, and which one. */
function plainStore(node: AstNode | null | undefined, context: RuleContext): "async-storage" | WeakKey | undefined {
  const store = resolveConstExpr(node, context);
  // `AsyncStorage`, and `AS.default` after `import * as AS`.
  if (store?.type === "Identifier" || store?.type === "MemberExpression") {
    const { from, name } = importedName(store, context) ?? {};
    return from === ASYNC_STORAGE && name === "default" ? "async-storage" : undefined;
  }
  if (store?.type !== "CallExpression" && store?.type !== "NewExpression") return undefined;
  const { from, name } = importedName(store.callee, context) ?? {};
  if (from === ASYNC_STORAGE && name === "createAsyncStorage") return "async-storage";
  const isMmkv = from === MMKV && (name === "createMMKV" || name === "MMKV");
  return isMmkv ? weakKey(store.arguments?.[0], context) : undefined;
}

type Entry = readonly [key: AstNode | undefined, value: AstNode | undefined];

/** Each key and value of `[[key, value]]` and of `{ key: value }`, also behind a `...`. */
function entriesIn(list: AstNode | null | undefined, context: RuleContext, depth = 0): readonly Entry[] {
  const made = resolveConstExpr(list, context);
  // `const entries = [...entries]` leads back to itself.
  if (depth > 4) return [];
  return [...(made?.properties ?? []), ...(made?.elements ?? [])].flatMap((entry): readonly Entry[] => {
    if (entry?.type === "SpreadElement") return entriesIn(entry.argument, context, depth + 1);
    if (entry?.type === "Property") return [[entry.key ?? undefined, isAstNode(entry.value) ? entry.value : undefined]];
    const [key, value] = resolveConstExpr(entry, context)?.elements ?? [];
    return [[key ?? undefined, value ?? undefined]];
  });
}

/** Each key and value that a call writes: `setItem(key, value)`, `multiSet([[key, value]])` and `setMany({ key: value })`. */
function writtenEntries(call: AstNode, method: string, context: RuleContext): readonly Entry[] {
  const [first, second] = call.arguments ?? [];
  return LIST_WRITES.has(method) ? entriesIn(first, context) : [[first, second]];
}

/** `"accessToken"`, `ACCESS_TOKEN` and the `accessToken` of `{ accessToken }`. */
function keyText(key: AstNode | undefined, context: RuleContext): string | undefined {
  return resolveStaticString(key, context) ?? getIdentifierName(key);
}

/** `isDev && { … }`, `isDev ? { … } : {}` and `if (isDev) { … }`: not for every build. */
function isConditional(node: AstNode): boolean {
  return (
    closest(node.parent, ({ type, operator }) => {
      return type === "ConditionalExpression" || type === "IfStatement" || operator === "&&";
    }) !== undefined
  );
}

const CLEARTEXT = new Set(["NSAllowsArbitraryLoads", "NSAllowsArbitraryLoadsInWebContent", "usesCleartextTraffic"]);
const FILE_PROPS = ["allowFileAccess", "allowFileAccessFromFileURLs", "allowUniversalAccessFromFileURLs"];
/** `*`, `*://*` and `**` stand for every scheme. The default is `["http://*", "https://*"]`. */
const OPEN_ORIGIN = /^\*+(?::(?:\/\/)?\**)?$|^(?:content|file|javascript):/i;
const SCRIPT_PROPS = ["injectedJavaScript", "injectedJavaScriptBeforeContentLoaded"];

export const reactNativeSecurity: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse React Native code that gives an attacker the phone's data: a sign-in token in AsyncStorage or in MMKV without a key, `Linking.openURL` on a URL from outside with no check of its scheme, a WebView that opens every scheme or local files or runs text as code, and cleartext HTTP for every host.",
    },
    messages: {
      tokenInStorage:
        "`{{name}}` goes to {{store}} as plain text, so a backup or anyone with access to the phone's files can read it. Use `setItemAsync` from `expo-secure-store`, which encrypts it with the Android Keystore or the iOS Keychain.",
      shippedKey:
        "`{{name}}` goes to an MMKV store whose `encryptionKey` is written in the code. The key ships with the app, so everyone who installs it can read the store. Make a random key on the phone and keep that in `expo-secure-store`, or keep the token there.",
      openedUrl:
        'Someone outside the app picks this URL, and the phone opens every scheme: a call (`tel:`), another app, or a file. Check it first, against the schemes that you want: `if (!url.startsWith("https://")) return`. `canOpenURL` only says that some app takes it.',
      openWhitelist:
        '`"{{origin}}"` in `originWhitelist` lets the page leave http and https inside the WebView, for a `file:` page too. Name the sites that it may open, such as `["https://example.com"]`, or leave the prop out for http and https.',
      mixedContent:
        '`mixedContentMode="always"` lets an https page load scripts over http on Android, where anyone on the same network can change them. Leave it out.',
      fileAccess:
        "`{{name}}` lets a page in this WebView read files of the app. Leave it out, and give local HTML to `source` as `html`.",
      injectedText:
        "`{{text}}` is put into the script as code, so a quote in it ends the string and the rest runs in the page. Pass data with `injectedJavaScriptObject`, or write `JSON.stringify({{text}})` without quotes around it.",
      cleartext:
        "`{{name}}: true` allows unencrypted HTTP to every host, so anyone on the same network can read and change it. Take it out. For a development server, set it only in that build, or allow that one host.",
    },
    schema: [],
  },
  create(context) {
    const components = createComponentTracker();
    let hasWebView = false;

    const reportToken = (node: AstNode, name: string, store: "async-storage" | WeakKey): void => {
      const label = store === "mmkv" ? "MMKV without an `encryptionKey`" : "AsyncStorage";
      const messageId = store === "mmkv-shipped-key" ? "shippedKey" : "tokenInStorage";
      context.report({ node, messageId, data: { name, store: label } });
    };

    const checkStore = (call: AstNode, method: string, object: AstNode | null | undefined): void => {
      const isEntry = method === "set" || ENTRY_WRITES.has(method);
      if (!isEntry && !LIST_WRITES.has(method)) return;
      const store = plainStore(object, context);
      if (store === undefined || (method === "set") === (store === "async-storage")) return;
      for (const [key, value] of writtenEntries(call, method, context)) {
        const keyName = keyText(key, context);
        if (PUSH_TOKEN.test(keyName ?? "")) continue;
        const name = storedToken(keyName, value, context);
        if (name === undefined || PUSH_TOKEN.test(name)) continue;
        reportToken(call, name, store);
        return;
      }
    };

    /** `useMMKVString("accessToken")`, which takes the default store when it gets no other. */
    const checkHook = (call: AstNode, hook: string): void => {
      const [key, storage] = call.arguments ?? [];
      const name = keyText(key, context);
      if (!namesToken(name) || name === undefined || PUSH_TOKEN.test(name)) return;
      const { from, name: imported } = importedName(call.callee, context) ?? {};
      if (imported !== hook) return;
      if (from === ASYNC_STORAGE) reportToken(call, name, "async-storage");
      const store = storage === undefined ? "mmkv" : plainStore(storage, context);
      if (from === MMKV && store !== undefined) reportToken(call, name, store);
    };

    const checkScript = (script: AstNode | undefined): void => {
      const part = scriptParts(script, context).find((value) => isInjected(value, context));
      if (part === undefined) return;
      const node = script !== undefined && isInside(part, script) ? part : (script ?? part);
      context.report({ node, messageId: "injectedText", data: { text: textOf(part, context) } });
    };

    const checkWebView = (element: AstNode): void => {
      const source = resolveConstExpr(attributeValue(attributeOf(element, "source")), context);
      const uri = getObjectProperty(source, "uri")?.value;
      // Android shows a page of the app itself only with the first of these props.
      const isLocal = /^file:/.test(resolveStaticString(isAstNode(uri) ? uri : undefined, context) ?? "");
      for (const name of FILE_PROPS) {
        if ((name === "allowFileAccess" && isLocal) || isPropOn(element, name, context) !== true) continue;
        context.report({ node: attributeOf(element, name) ?? element, messageId: "fileAccess", data: { name } });
      }

      const whitelist = attributeOf(element, "originWhitelist");
      const origins = resolveConstExpr(attributeValue(whitelist), context);
      const origin = (origins?.elements ?? [])
        .map((entry) => resolveStaticString(entry, context) ?? "")
        .find((entry) => OPEN_ORIGIN.test(entry));
      // The library's guide asks for `["*"]` with HTML that the app has itself.
      const isOwnPage =
        isLocal || nameOf(source?.callee) === "require" || getObjectProperty(source, "html") !== undefined;
      const isHidden = source === undefined && hasSpreadProps(element);
      if (whitelist !== undefined && origin !== undefined && !isOwnPage && !isHidden) {
        context.report({ node: whitelist, messageId: "openWhitelist", data: { origin } });
      }
      const mixed = attributeOf(element, "mixedContentMode");
      if (mixed !== undefined && resolveStaticString(attributeValue(mixed), context) === "always") {
        context.report({ node: mixed, messageId: "mixedContent" });
      }

      for (const name of SCRIPT_PROPS) checkScript(attributeValue(attributeOf(element, name)));
    };

    const checkCleartext = (node: AstNode, name: string | undefined, value: unknown): void => {
      if (name === undefined || !CLEARTEXT.has(name) || !isAstNode(value)) return;
      if (resolveStaticBoolean(value, context) !== true || isConditional(node)) return;
      context.report({ node, messageId: "cleartext", data: { name } });
    };

    return {
      ImportDeclaration(node) {
        components.onImportDeclaration(node);
        hasWebView ||= isAstNode(node.source) && node.source.value === WEBVIEW;
      },
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        const method = nameOf(callee);
        if (method === undefined) return;
        const [first] = node.arguments ?? [];
        if (first !== undefined && isPhoneLink(callee, "openURL", context)) {
          if (opensAnything(first, context)) context.report({ node, messageId: "openedUrl" });
        } else if (method === "injectJavaScript" && hasWebView) {
          checkScript(first);
        } else if (ENTRY_HOOKS.has(method)) {
          checkHook(node, method);
        } else if (getMemberPropertyName(callee) !== undefined) {
          checkStore(node, method, callee?.object);
        }
      },
      JSXElement(node) {
        if (components.of(node)?.from === WEBVIEW) checkWebView(node);
      },
      Property(node) {
        checkCleartext(node, getPropertyName(node.key, node.computed), node.value);
      },
      AssignmentExpression(node) {
        // `config.android.usesCleartextTraffic = true`
        if (node.operator === "=") checkCleartext(node, getMemberPropertyName(unwrapExpression(node.left)), node.right);
      },
    };
  },
};
