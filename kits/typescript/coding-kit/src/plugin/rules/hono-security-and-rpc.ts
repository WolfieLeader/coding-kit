import {
  allowsAnyOrigin,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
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

/** `password` in the route's schema or handler, or a check on `header`, which holds `authorization`. */
function checksSecret(call: AstNode, context: RuleContext): boolean {
  const [target, schema] = call.arguments ?? [];
  const kind = getStringValue(target);
  if (kind === "header") return true;
  // A URL is in every access log already.
  if (kind === "param" || kind === "query") return false;
  let found = false;
  const visit = (node: AstNode): void => {
    found ||= namesSecret(getIdentifierName(node) ?? "");
  };
  walkAst(call.parent?.type === "CallExpression" ? call.parent : call, visit);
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
  if (/\b(?:HTTPException|getResponse)\b/.test(text)) return false;
  const params = (handler.params ?? []).map((param) => getIdentifierName(param));
  // With no `c`, only a handler that makes a Response is Hono's: `stream.onError((err) => report(err))` is not.
  if (params.length < 2) return /\bnew Response\(|\bResponse\.json\(/.test(text);
  return ![handler.body, ...returnedValues(handler)].some((value) => {
    const answer = isAstNode(value) ? unwrapExpression(value) : undefined;
    const args = answer?.type === "CallExpression" ? (answer.arguments ?? []).map((arg) => getIdentifierName(arg)) : [];
    return params.every((param) => param !== undefined && args.includes(param));
  });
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
        if (replacement !== undefined) {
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
