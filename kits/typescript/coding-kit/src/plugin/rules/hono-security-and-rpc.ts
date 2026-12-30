import {
  allowsAnyOrigin,
  asksOriginLoosely,
  asNodeList,
  closest,
  collectPatternIdentifiers,
  enclosingFunction,
  findVariable,
  functionOf,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getRootIdentifierName,
  getStringValue,
  hasSpreadElement,
  importedName,
  isAstNode,
  isConstantLiteral,
  isPartName,
  nameOf,
  onlyReturnedValue,
  originBehind,
  pickedFrom,
  resolveConstExpr,
  resolveStaticBoolean,
  resolveStaticString,
  someNode,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { isGuarded, leaves } from "../origin.ts";
import { namesSecret } from "../sensitive-names.ts";
import { isOlderThan } from "../versions.ts";

const LEGACY_HONO_ADAPTERS: Readonly<Record<string, string>> = {
  "hono/cloudflare-workers": "@hono/cloudflare-workers",
  "hono/bun": "@hono/bun",
  "hono/deno": "@hono/deno",
  "hono/vercel": "@hono/vercel",
};

/** Hono 5 dropped it, and no package has it. */
const REMOVED_ADAPTER = "hono/cloudflare-pages";

/**
 * Validators that answer a failed check, when no hook is passed, with a 400 carrying the request input back
 * (`sValidator` sends `data: value`; valibot issues hold `input`; arktype errors hold `data`). Each strips only
 * the `cookie` header. `hono-openapi`'s `validator` wraps `sValidator`.
 */
const ECHOING_VALIDATORS: ReadonlyMap<string, string> = new Map([
  ["@hono/standard-validator", "sValidator"],
  ["@hono/valibot-validator", "vValidator"],
  ["@hono/arktype-validator", "arktypeValidator"],
  ["hono-openapi", "validator"],
]);

/** They change text that passed, and refuse none. */
const REFUSES_NO_TEXT = new Set(["default", "describe", "nullable", "nullish", "optional", "toLowerCase", "trim"]);

/** `z.string().trim().min(1).optional()`: only a value that is no text at all, or an empty one, fails. */
function takesEveryText(schema: AstNode | null | undefined): boolean {
  const call = unwrapExpression(schema);
  const callee = call?.type === "CallExpression" ? unwrapExpression(call.callee) : undefined;
  const name = getMemberPropertyName(callee) ?? "";
  if (getIdentifierName(unwrapExpression(callee?.object)) === "z") return name === "string";
  const isFilled = name === "nonempty" || (name === "min" && unwrapExpression(call?.arguments?.[0])?.value === 1);
  return (isFilled || REFUSES_NO_TEXT.has(name)) && takesEveryText(callee?.object);
}

/**
 * `z.object({ code: z.string() })`: a password that is text always passes, so no failed check can hold it. One field
 * that can refuse text, such as an email, fails with the whole body.
 */
function refusesNoText(shape: AstNode): boolean {
  return (shape.properties ?? []).every(({ value }) => isAstNode(value) && takesEveryText(value));
}

/** The fields of a `z.object({ … })` in this file, when it writes all of them there. */
function shapeOf(schema: AstNode | undefined, context: RuleContext): AstNode | undefined {
  const call = resolveConstExpr(schema, context);
  const callee = call?.type === "CallExpression" ? unwrapExpression(call.callee) : undefined;
  if (getMemberPropertyName(callee) !== "object" || getIdentifierName(unwrapExpression(callee?.object)) !== "z") {
    return undefined;
  }
  const shape = resolveConstExpr(call?.arguments?.[0], context);
  return shape?.type === "ObjectExpression" && !hasSpreadElement(shape) ? shape : undefined;
}

function namesAnySecret(parts: readonly (AstNode | undefined)[]): boolean {
  return someNode(parts, (node) => namesSecret(getIdentifierName(node) ?? ""));
}

/** The fields in `const { email } = c.req.valid("json")`; undefined stands for a way of reading that names none. */
function readFields(route: readonly AstNode[], kind: string | undefined): readonly (string | undefined)[] {
  const fields: (string | undefined)[] = [];
  const visit = (node: AstNode): void => {
    if (node.type !== "CallExpression" || getMemberPropertyName(unwrapExpression(node.callee)) !== "valid") return;
    if (getStringValue(node.arguments?.[0]) !== kind) return;
    const pattern = node.parent?.type === "VariableDeclarator" ? node.parent.id : undefined;
    const names = pattern?.type === "ObjectPattern" ? (pattern.properties ?? []) : [];
    if (names.length === 0) fields.push(undefined);
    for (const { type, key, computed } of names) {
      fields.push(type === "Property" ? getPropertyName(key, computed) : undefined);
    }
  };
  for (const part of route) walkAst(part, visit);
  return fields;
}

/** `password` in the route's schema or handler, or a check on `header`, which holds `authorization`. */
function checksSecret(call: AstNode, context: RuleContext): boolean {
  const [target, schema] = call.arguments ?? [];
  const kind = getStringValue(target);
  if (kind === "header") return true;
  // A URL is in every access log already.
  if (kind === "param" || kind === "query") return false;
  const shape = shapeOf(schema, context);
  // The handler may read a `sessionToken` from elsewhere, which no answer of the validator holds.
  if (shape !== undefined) return !refusesNoText(shape) && namesAnySecret([shape]);
  // Not the callee: in `app.post("/in", …).post("/forgot", …)` it holds every route before this one.
  const given = call.parent?.type === "CallExpression" ? (call.parent.arguments ?? []) : [call];
  // `app.post("/login", validate, loginHandler)`.
  const route = given.map((part) => functionOf(part, context) ?? part);
  const isElsewhere = resolveConstExpr(schema, context)?.type === "Identifier";
  // The schema is in another file, and the handler says which fields it has.
  const fields = isElsewhere ? readFields(route, kind) : [];
  if (fields.length > 0 && !fields.includes(undefined)) return fields.some((field = "") => namesSecret(field));
  return namesAnySecret([...route, resolveConstExpr(schema, context)]);
}

/**
 * Whether an `onError` handler builds the answer without reading `HTTPException`'s own. `"getResponse" in err` is how
 * Hono's default handler reads it, and a handler that returns `toResponse(err, c)` leaves that to the function it calls.
 */
function answersEveryErrorItself(handler: AstNode, context: RuleContext): boolean {
  const text = context.sourceCode.getText(handler);
  if (/\b(?:HTTPException|getResponse)\b/.test(text) || takesStatusFromError(handler)) return false;
  const answers = returnedValues(handler).map((value) => unwrapExpression(value));
  // `return c.redirect(url)`: an OAuth server sends the visitor back with the error, and no status is lost.
  const isSentOn = answers.every((answer) => /^(?:forward|redirect)$/.test(nameOf(answer?.callee) ?? ""));
  if (answers.length > 0 && isSentOn) return false;
  const params = (handler.params ?? []).map((param) => getIdentifierName(param));
  // With no `c`, only a handler that makes a Response is Hono's: `stream.onError((err) => report(err))` is not.
  if (params.length < 2) return /\bnew Response\(|\bResponse\.json\(/.test(text);
  return ![handler.body, ...returnedValues(handler)].some((value) => {
    // `const answer = toResponse(err, c); answer.headers.set(…); return answer;`
    const answer = isAstNode(value) ? resolveConstExpr(value, context) : undefined;
    const args = answer?.type === "CallExpression" ? (answer.arguments ?? []).map((arg) => getIdentifierName(arg)) : [];
    return params.every((param) => param !== undefined && args.includes(param));
  });
}

/**
 * `const failure = describe(err); return c.json(failure.body, failure.status)`: a function in another place reads the
 * error, and its status goes out. With `c.json(…, 500)` every framework error would still end as a 500.
 */
function takesStatusFromError(handler: AstNode): boolean {
  const error = getIdentifierName(handler.params?.[0]);
  const described = new Set<string>();
  walkAst(isAstNode(handler.body) ? handler.body : undefined, (node) => {
    const init = node.type === "VariableDeclarator" ? unwrapExpression(node.init) : undefined;
    const call = init?.type === "AwaitExpression" ? unwrapExpression(init.argument) : init;
    const isGiven = call?.type === "CallExpression" && call.arguments?.some((arg) => getIdentifierName(arg) === error);
    if (error !== undefined && isGiven === true) collectPatternIdentifiers(node.id, described);
    // `let answer = described`.
    if (described.has(getIdentifierName(init) ?? "")) collectPatternIdentifiers(node.id, described);
  });
  const answers = returnedValues(handler).map((value) => unwrapExpression(value));
  return (
    answers.length > 0 &&
    answers.every((answer) => {
      const status = answer?.type === "CallExpression" ? unwrapExpression(answer.arguments?.[1]) : undefined;
      return getMemberPropertyName(status) === "status" && described.has(getRootIdentifierName(status) ?? "");
    })
  );
}

function returnedValues(fn: AstNode): (AstNode | null | undefined)[] {
  const values: (AstNode | null | undefined)[] = [];
  walkAst(isAstNode(fn.body) ? fn.body : undefined, (node) => {
    if (node.type === "ArrowFunctionExpression" || node.type === "FunctionExpression") return false;
    if (node.type === "ReturnStatement") values.push(node.argument);
    return undefined;
  });
  return values;
}

const HEADER_SETTERS = new Set(["append", "header", "set", "setHeader"]);
const ALLOW_ORIGIN = "access-control-allow-origin";
const ALLOW_CREDENTIALS = "access-control-allow-credentials";

/** The value that a header gets: `c.header(name, value)`, `headers.set(name, value)` or `{ [name]: value }`. */
function headerValue(node: AstNode, header: string): AstNode | undefined {
  if (node.type === "Property") {
    const isIt = getPropertyName(node.key, node.computed)?.toLowerCase() === header;
    return isIt && isAstNode(node.value) ? node.value : undefined;
  }
  if (node.type !== "CallExpression") return undefined;
  const [name, value] = node.arguments ?? [];
  const isSetter = HEADER_SETTERS.has(getMemberPropertyName(unwrapExpression(node.callee)) ?? "");
  return isSetter && getStringValue(name)?.toLowerCase() === header ? value : undefined;
}

/** `req.get("origin")`, `c.req.raw.headers.get("origin")` and Next.js's `(await headers()).get("origin")`. */
const HOLDS_HEADERS = /^(?:headers|req|request)$/;

/** `c.req.header("Origin") ?? ""` is the header, or a text that the code writes. */
function withoutDefault(value: AstNode | undefined, context: RuleContext): AstNode | undefined {
  const isFilled = value?.type === "LogicalExpression" && value.operator !== "&&" && isConstantLiteral(value.right);
  return isFilled ? resolveConstExpr(value.left, context) : value;
}

/** `c.req.header("Origin")`, `req.headers.origin`, and `origin` after `const { origin } = req.headers`. */
function isOwnOrigin(node: AstNode | null | undefined, context: RuleContext): boolean {
  const value = withoutDefault(resolveConstExpr(node, context), context);
  if (value?.type === "Identifier") {
    const { key, ownerName, owner } = pickedFrom(value, context) ?? {};
    // `const { origin } = c.req.header()` reads all of them.
    const isAll = owner?.type === "CallExpression" && nameOf(owner.callee) === "header" && !owner.arguments?.length;
    return key?.toLowerCase() === "origin" && (ownerName === "headers" || isAll);
  }
  if (getMemberPropertyName(value)?.toLowerCase() === "origin")
    return nameOf(resolveConstExpr(value?.object, context)) === "headers";
  const callee = value?.type === "CallExpression" ? unwrapExpression(value.callee) : undefined;
  if (!/^(?:get|header)$/.test(getMemberPropertyName(callee) ?? "")) return false;
  const made = resolveConstExpr(callee?.object, context);
  const holder = made?.type === "AwaitExpression" ? unwrapExpression(made.argument) : made;
  const holderName = nameOf(holder?.type === "CallExpression" ? holder.callee : holder) ?? "";
  return HOLDS_HEADERS.test(holderName) && getStringValue(value?.arguments?.[0])?.toLowerCase() === "origin";
}

/** Whether the code looks at the text of the origin: `LIST.some((site) => site === origin)`, `SITES[origin]`. */
function looksAtOrigin(node: AstNode, context: RuleContext): boolean {
  let found = false;
  walkAst(node, (part) => {
    // `typeof origin` and `origin.length` say only that there is one.
    if (part.operator === "typeof" || getMemberPropertyName(part) === "length" || isPartName(part)) return false;
    found ||= isOwnOrigin(part, context);
    return !found;
  });
  return found;
}

/** They give back the origin itself, or a part that every site can have. */
const SAYS_NOTHING = /^(?:at|charAt|protocol|slice|toLowerCase|toString|toUpperCase|trim|valueOf)$/;

/**
 * Whether a question about the origin also has a yes for a site of someone else: `origin.includes("example.com")`,
 * `origin.startsWith("https://")` and a pattern with an open end.
 */
function asksLoosely(part: AstNode, context: RuleContext): boolean {
  // `new URL(origin).protocol === "https:"`.
  const sides = part.type === "BinaryExpression" ? [part.left, part.right] : [part];
  const asked = sides
    .map((side) => unwrapExpression(side))
    .find((side) => side != null && looksAtOrigin(side, context));
  const callee = asked?.type === "CallExpression" ? unwrapExpression(asked.callee) : asked;
  const method = getMemberPropertyName(callee) ?? "";
  if (SAYS_NOTHING.test(method)) return true;
  return (
    asked !== undefined &&
    asksOriginLoosely(asked, (node) => isOwnOrigin(originBehind(node, context), context), context)
  );
}

/**
 * Whether a part of a test says that this origin is one of the project's own. That there is one says nothing about whose
 * it is, and to refuse one site leaves every other one.
 */
function listsOrigin(part: AstNode, negated: boolean, context: RuleContext): boolean {
  // Past `if (origin) return` there is nothing to send back.
  if (isOwnOrigin(part, context)) return negated;
  if (part.type === "CallExpression" && nameOf(part.callee) === "Boolean") return false;
  const sides = part.type === "BinaryExpression" ? [part.left, part.right] : [];
  if (/^[!=]==?$/.test(part.operator ?? "") && sides.some((side) => isOwnOrigin(side, context))) {
    return negated === (part.operator?.startsWith("!") === true);
  }
  // `implies` asks about each side, and about what a const holds.
  if (/^(?:Identifier|LogicalExpression)$/.test(part.type) || !looksAtOrigin(part, context)) return false;
  return !asksLoosely(part, context);
}

/** `switch (origin) { case "https://app.example.com": … }` around the code, or before it with a `default` that leaves. */
function isInSwitch(use: AstNode, context: RuleContext): boolean {
  const asks = ({ type, discriminant }: AstNode): boolean =>
    type === "SwitchStatement" && isAstNode(discriminant) && looksAtOrigin(discriminant, context);
  const refusesOthers = (at: AstNode): boolean =>
    asks(at) &&
    (at.cases ?? []).some(({ test, consequent }) => test == null && leaves(asNodeList(consequent).at(-1), context));
  const place = closest(use, (at) => {
    const { parent } = at;
    if (at.type === "SwitchCase") return at.test != null && parent != null && asks(parent);
    if (parent?.type !== "BlockStatement") return false;
    const before = asNodeList(parent.body);
    return before.slice(0, before.indexOf(at)).some(refusesOthers);
  });
  return place !== undefined;
}

/** Whether this code runs only for an origin that something has looked at. */
function isListed(use: AstNode, context: RuleContext): boolean {
  return isGuarded(use, context, (part, negated) => listsOrigin(part, negated, context)) || isInSwitch(use, context);
}

/** Whether a header gets the origin of whoever asks: by itself, in `origin ?? "*"` and in `origin ? origin : "*"`. */
function echoesOrigin(node: AstNode | null | undefined, context: RuleContext, depth = 0): boolean {
  const value = unwrapExpression(node);
  // `const a = a ?? b` leads back to itself.
  if (value === undefined || depth > 5 || isListed(value, context)) return false;
  const echoes = (part: unknown): boolean => isAstNode(part) && echoesOrigin(part, context, depth + 1);
  if (value.type === "ConditionalExpression") return echoes(value.consequent) || echoes(value.alternate);
  if (value.type === "LogicalExpression") return (value.operator !== "&&" && echoes(value.left)) || echoes(value.right);
  const made = value.type === "Identifier" ? resolveConstExpr(value, context, 1) : undefined;
  return made === undefined || made === value ? isOwnOrigin(value, context) : echoes(made);
}

/** Whether the function around a header sends credentials along, to a site that nothing has looked at. */
function sendsCredentials(node: AstNode, context: RuleContext): boolean {
  let found = false;
  walkAst(enclosingFunction(node) ?? closest(node, ({ type }) => type === "Program"), (part) => {
    const value = headerValue(part, ALLOW_CREDENTIALS);
    const isOn = resolveStaticString(value, context) === "true" || resolveStaticBoolean(value, context) === true;
    found ||= isOn && !isListed(part, context);
    return !found;
  });
  return found;
}

/** Those that read files of the project's own disk. Workers read what was uploaded for them. */
const STATIC_PACKAGES = /^(?:@hono\/(?:bun|deno|node-server(?:\/serve-static)?)|hono\/(?:bun|deno))$/;
/** `.`, `./` and `..`: the folder with the source, the `.git` and the `.env`. */
const PROJECT_FOLDER = /^(?:\.{0,2}\/?)*$/;
/** `/static/*` and `/favicon.ico` name what is served, and `*`, `/*` and `/:file` don't. */
const NAMED_ROUTE = /^\/?[^/*:]/;

/** `(path) => path.replace(/^\/static/, "")`: the folder that the route names is gone again. */
function dropsFolder(rewrite: AstNode, context: RuleContext): boolean {
  const fn = functionOf(rewrite, context);
  const made = fn === undefined ? undefined : onlyReturnedValue(fn);
  return nameOf(made?.callee) === "replace" && /^\/?$/.test(getStringValue(made?.arguments?.[1]) ?? "-");
}

/** Whether a route hands out the project's own folder. With Hono 5.0.6 a dot file is a file like any other. */
function servesProject(call: AstNode, context: RuleContext): boolean {
  const { from = "", name } = importedName(call.callee, context) ?? {};
  if (name !== "serveStatic" || !STATIC_PACKAGES.test(from)) return false;
  const [given] = call.arguments ?? [];
  const options = resolveConstExpr(given, context);
  if (given !== undefined && (options?.type !== "ObjectExpression" || hasSpreadElement(options))) return false;
  const valueOf = (name: string): AstNode | undefined => {
    const value = getObjectProperty(options, name)?.value;
    return isAstNode(value) ? value : undefined;
  };
  const root = valueOf("root");
  // With no `root` it is the folder that the server runs in.
  const isProject = root === undefined || PROJECT_FOLDER.test(resolveStaticString(root, context) ?? "?");
  if (!isProject || valueOf("path") !== undefined) return false;
  const rewrite = valueOf("rewriteRequestPath");
  if (rewrite !== undefined) return dropsFolder(rewrite, context);
  const holder = call.parent?.type === "VariableDeclarator" ? call.parent.id : undefined;
  const uses =
    holder == null ? [call] : (findVariable(holder, context)?.references ?? []).map(({ identifier }) => identifier);
  return uses.some(({ parent }) => {
    const isRoute = parent?.type === "CallExpression" && /^(?:all|get|use)$/.test(nameOf(parent.callee) ?? "");
    const path = isRoute ? parent.arguments?.[0] : undefined;
    // `app.use(serveStatic(…))` answers for each path.
    const isEach = path !== undefined && uses.includes(path);
    return isEach || (path !== undefined && !NAMED_ROUTE.test(resolveStaticString(path, context) ?? "/static"));
  });
}

/** `cors({ credentials: true })` with an `origin` that names no site, or with none. */
function letsEverySiteIn(options: AstNode, context: RuleContext): boolean {
  const credentials = getObjectProperty(options, "credentials")?.value;
  if (!isAstNode(credentials) || resolveStaticBoolean(credentials, context) !== true) return false;
  const origin = getObjectProperty(options, "origin")?.value;
  if (!isAstNode(origin)) return !hasSpreadElement(options);
  return allowsAnyOrigin(origin, context) || resolveStaticBoolean(origin, context) === true;
}

export const honoSecurityAndRpc: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Enforce Hono v5 security and adapter hygiene: block `cors()` with credentials whose `origin` names no site (left out, `*`, or a function that echoes it), the same headers written by hand, and `serveStatic` over the whole project, require `HTTPException` handling in `onError`, require a hook on validators whose default 400 echoes the request, and flag removed Hono v4 runtime adapter imports.",
    },
    messages: {
      wildcardCorsCredentials:
        'This `cors()` sends credentials but names no site. An `origin` function that returns its argument, and Express\'s `origin: true`, let any site read a signed-in user\'s responses. So does one that asks `endsWith("example.com")`, which `evil-example.com` passes: ask for `.example.com`. With `*` (the default), `["*"]` or a function that returns `true` browsers refuse every response. List the allowed origins.',
      echoedCorsOrigin:
        "This answers each site with its own `Origin`, and with credentials, so any site can read a signed-in user's responses. Send the header only to a site on your list: `if (ALLOWED.has(origin))`.",
      servesProject:
        'This serves the folder of the project, so anyone can download the source, the lockfile and `.env`. Name the folder that is public: `serveStatic({ root: "./public" })`.',
      onErrorMissingHttpException:
        "Hono `onError` handler must check `err instanceof HTTPException` and return `err.getResponse()` so framework HTTP errors are not overwritten with 500s.",
      legacyAdapterImport:
        "Hono v5 moved `{{old}}` to `{{replacement}}`. Update the import to the standalone v5 adapter package.",
      removedAdapterImport:
        "Hono v5 removed `hono/cloudflare-pages`, and no package replaces it. Deploy the app as a Worker with static assets, and export the `app` itself.",
      validatorEchoesInput:
        "Without a hook, `{{name}}` answers a failed check with a 400 that carries the request back: the body as sent, or every header but `cookie`, `authorization` included. Pass a hook as the third argument that returns your own error, or wrap the validator once with one.",
    },
    schema: [],
  },
  create(context) {
    let importsHono = false;
    // Local name -> validator export, for the validators that echo input.
    const echoingValidators = new Map<string, string>();
    const checkOrigin = (node: AstNode): void => {
      const origin = headerValue(node, ALLOW_ORIGIN);
      if (origin === undefined || !echoesOrigin(origin, context)) return;
      if (sendsCredentials(node, context)) context.report({ node, messageId: "echoedCorsOrigin" });
    };

    return {
      ImportDeclaration(node) {
        const src = getStringValue(node.source);
        if (src === undefined) return;
        if (src === "hono" || src.startsWith("hono/") || src.startsWith("@hono/")) {
          importsHono = true;
        }
        const validatorName = ECHOING_VALIDATORS.get(src);
        if (validatorName !== undefined) {
          for (const spec of node.specifiers ?? []) {
            const local = getIdentifierName(spec.local);
            if (
              spec.type === "ImportSpecifier" &&
              local !== undefined &&
              getPropertyName(spec.imported) === validatorName
            ) {
              echoingValidators.set(local, validatorName);
            }
          }
        }
        if (src === REMOVED_ADAPTER && !isOlderThan(context.filename, "hono", [5, 0])) {
          context.report({ node: node.source ?? node, messageId: "removedAdapterImport" });
        }
        const replacement = LEGACY_HONO_ADAPTERS[src];
        if (replacement !== undefined && !isOlderThan(context.filename, "hono", [5, 0])) {
          context.report({
            node: node.source ?? node,
            messageId: "legacyAdapterImport",
            data: { old: src, replacement },
          });
        }
      },
      Property: checkOrigin,
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        if (callee === undefined) return;
        checkOrigin(node);
        if (servesProject(node, context)) context.report({ node, messageId: "servesProject" });

        const directName = getIdentifierName(callee);

        // 1. A validator whose default 400 echoes the request, called without a hook.
        const validatorName = directName === undefined ? undefined : echoingValidators.get(directName);
        if (validatorName !== undefined) {
          const args = node.arguments ?? [];
          if (args.length < 3 && !args.some((arg) => arg.type === "SpreadElement") && checksSecret(node, context)) {
            context.report({ node, messageId: "validatorEchoesInput", data: { name: validatorName } });
          }
          return;
        }

        // 2. cors({ origin: "*", credentials: true })
        const { from, name: importedAs } = importedName(callee, context) ?? {};
        if (directName === "cors" || (from === "hono/cors" && importedAs === "cors")) {
          const opt = resolveConstExpr(node.arguments?.[0], context);
          if (opt?.type === "ObjectExpression" && letsEverySiteIn(opt, context)) {
            context.report({ node: opt, messageId: "wildcardCorsCredentials" });
          }
          return;
        }

        // 3. Hono `app.onError((err, c) => ...)` without `HTTPException` (never match `Effect.onError` or non-Hono files).
        if (importsHono && callee.type === "MemberExpression" && getMemberPropertyName(callee) === "onError") {
          const receiverName = getIdentifierName(unwrapExpression(callee.object));
          if (receiverName === "Effect") return;
          const [given] = node.arguments ?? [];
          const handler = functionOf(given, context);
          if (given !== undefined && handler !== undefined && answersEveryErrorItself(handler, context)) {
            context.report({ node: given, messageId: "onErrorMissingHttpException" });
          }
        }
      },
    };
  },
};
