import {
  allowsAnyOrigin,
  collectPatternIdentifiers,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getRootIdentifierName,
  getStringValue,
  hasSpreadElement,
  isAstNode,
  resolveConstExpr,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { namesSecret } from "../sensitive-names.ts";
import { isOlderThan } from "../versions.ts";

const LEGACY_HONO_ADAPTERS: Readonly<Record<string, string>> = {
  "hono/cloudflare-pages": "@hono/cloudflare-workers",
  "hono/cloudflare-workers": "@hono/cloudflare-workers",
  "hono/bun": "@hono/bun",
  "hono/deno": "@hono/deno",
  "hono/vercel": "@hono/vercel",
};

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

/** `z.string().trim().optional()`: only a value that is no text at all fails. */
function takesEveryText(schema: AstNode | null | undefined): boolean {
  const call = unwrapExpression(schema);
  const callee = call?.type === "CallExpression" ? unwrapExpression(call.callee) : undefined;
  const name = getMemberPropertyName(callee) ?? "";
  if (getIdentifierName(unwrapExpression(callee?.object)) === "z") return name === "string";
  return REFUSES_NO_TEXT.has(name) && takesEveryText(callee?.object);
}

/**
 * `z.object({ code: z.string() })`: a password that is text always passes, so no failed check can hold it. One field
 * that can refuse text, such as an email, fails with the whole body.
 */
function refusesNoText(schema: AstNode | undefined, context: RuleContext): boolean {
  const call = resolveConstExpr(schema, context);
  const callee = call?.type === "CallExpression" ? unwrapExpression(call.callee) : undefined;
  if (getMemberPropertyName(callee) !== "object" || getIdentifierName(unwrapExpression(callee?.object)) !== "z") {
    return false;
  }
  const shape = resolveConstExpr(call?.arguments?.[0], context);
  return (
    shape?.type === "ObjectExpression" &&
    (shape.properties ?? []).every(({ value }) => isAstNode(value) && takesEveryText(value))
  );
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
  if (refusesNoText(schema, context)) return false;
  // Not the callee: in `app.post("/in", …).post("/forgot", …)` it holds every route before this one.
  const route = call.parent?.type === "CallExpression" ? (call.parent.arguments ?? []) : [call];
  const isElsewhere = resolveConstExpr(schema, context)?.type === "Identifier";
  // The schema is in another file, and the handler says which fields it has.
  const fields = isElsewhere ? readFields(route, kind) : [];
  if (fields.length > 0 && !fields.includes(undefined)) return fields.some((field = "") => namesSecret(field));
  let found = false;
  const visit = (node: AstNode): void => {
    found ||= namesSecret(getIdentifierName(node) ?? "");
  };
  for (const part of route) walkAst(part, visit);
  walkAst(resolveConstExpr(schema, context), visit);
  return found;
}

function isBooleanTrue(raw: AstNode | null | undefined): boolean {
  const node = unwrapExpression(raw);
  return node?.type === "Literal" && node.value === true;
}

/**
 * Whether an `onError` handler builds the answer without reading `HTTPException`'s own. `"getResponse" in err` is how
 * Hono's default handler reads it, and a handler that returns `toResponse(err, c)` leaves that to the function it calls.
 */
function answersEveryErrorItself(handler: AstNode, context: RuleContext): boolean {
  const text = context.sourceCode.getText(handler);
  if (/\b(?:HTTPException|getResponse)\b/.test(text) || takesStatusFromError(handler)) return false;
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

export const honoSecurityAndRpc: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Enforce Hono v5 security and adapter hygiene: block `cors()` with credentials whose `origin` names no site (left out, `*`, or a function that echoes it), require `HTTPException` handling in `onError`, require a hook on validators whose default 400 echoes the request, and flag removed Hono v4 runtime adapter imports.",
    },
    messages: {
      wildcardCorsCredentials:
        'This `cors()` sends credentials but names no site. An `origin` function that returns its argument lets any site read a signed-in user\'s responses, and with `*` (the default), `["*"]` or `true` browsers refuse every response. List the allowed origins.',
      onErrorMissingHttpException:
        "Hono `onError` handler must check `err instanceof HTTPException` and return `err.getResponse()` so framework HTTP errors are not overwritten with 500s.",
      legacyAdapterImport:
        "Hono v5 moved `{{old}}` to `{{replacement}}`. Update the import to the standalone v5 adapter package.",
      validatorEchoesInput:
        "Without a hook, `{{name}}` answers a failed check with a 400 that carries the request back: the body as sent, or every header but `cookie`, `authorization` included. Pass a hook as the third argument that returns your own error, or wrap the validator once with one.",
    },
    schema: [],
  },
  create(context) {
    let importsHono = false;
    // Local name -> validator export, for the validators that echo input.
    const echoingValidators = new Map<string, string>();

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
        const replacement = LEGACY_HONO_ADAPTERS[src];
        if (replacement !== undefined && !isOlderThan(context.filename, "hono", [5, 0])) {
          context.report({
            node: node.source ?? node,
            messageId: "legacyAdapterImport",
            data: { old: src, replacement },
          });
        }
      },
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        if (callee === undefined) return;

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
        if (directName === "cors") {
          const opt = unwrapExpression(node.arguments?.[0]);
          if (opt?.type === "ObjectExpression") {
            const originProp = getObjectProperty(opt, "origin");
            const credsProp = getObjectProperty(opt, "credentials");
            const credsVal =
              credsProp !== undefined && isAstNode(credsProp.value) ? isBooleanTrue(credsProp.value) : false;
            const namesNoSite = isAstNode(originProp?.value)
              ? allowsAnyOrigin(originProp.value, context)
              : !hasSpreadElement(opt);
            if (namesNoSite && credsVal) {
              context.report({ node: opt, messageId: "wildcardCorsCredentials" });
            }
          }
          return;
        }

        // 3. Hono `app.onError((err, c) => ...)` without `HTTPException` (never match `Effect.onError` or non-Hono files).
        if (importsHono && callee.type === "MemberExpression" && getMemberPropertyName(callee) === "onError") {
          const receiverName = getIdentifierName(unwrapExpression(callee.object));
          if (receiverName === "Effect") return;
          const handler = unwrapExpression(node.arguments?.[0]);
          if (
            handler !== undefined &&
            (handler.type === "ArrowFunctionExpression" || handler.type === "FunctionExpression") &&
            answersEveryErrorItself(handler, context)
          ) {
            context.report({ node: handler, messageId: "onErrorMissingHttpException" });
          }
        }
      },
    };
  },
};
