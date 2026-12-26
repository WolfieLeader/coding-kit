import {
  bindingOf,
  configRelativePaths,
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  getRootIdentifierName,
  getStringValue,
  findVariable,
  isGlobalOrBareIdentifier,
  isShadowedIdentifier,
  isTransparentWrapper,
  resolveConstExpr,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
  nameOf,
} from "../ast.ts";
import { isGuarded, isInside, isSigned, originOf } from "../origin.ts";

const THROWING_GLOBALS = new Set(["atob", "BigInt", "decodeURIComponent"]);
/** What takes a function for each message, or for the next one. */
const LISTENS = new Set(["addEventListener", "on", "once"]);
const EFFECT_TRY_METHODS = new Set(["try", "tryPromise"]);

const IN_PLACE_ARRAY_METHODS = new Set([
  "every",
  "filter",
  "find",
  "findIndex",
  "findLast",
  "findLastIndex",
  "flatMap",
  "from",
  "map",
  "reduce",
  "replace",
  "replaceAll",
  "some",
  "sort",
  "toSorted",
]);

function isFunctionNode(node: AstNode): boolean {
  return (
    node.type === "FunctionDeclaration" || node.type === "FunctionExpression" || node.type === "ArrowFunctionExpression"
  );
}

/** `JSON.parse(JSON.stringify(row))`, also with one call around the inner one: the text was written a moment ago. */
function isOwnJson(node: AstNode | undefined, context: RuleContext): boolean {
  const text = resolveConstExpr(node, context);
  const call = text?.type === "CallExpression" && text.arguments?.length === 1 ? text : undefined;
  // `getItem(JSON.stringify(key))` reads another text, under that key.
  if (/^(?:find|get|load|read)/.test(nameOf(call?.callee) ?? "")) return false;
  return [call, call?.arguments?.[0]].some(
    (made) =>
      made !== undefined && /^JSON\.stringify\(/.test(context.sourceCode.getText(resolveConstExpr(made, context))),
  );
}

/** `JSON.parse(decodeURIComponent(text))` is one place to put a `try` around, and one report. */
function isInsideThrowing(node: AstNode, context: RuleContext): boolean {
  const outer = node.parent;
  return outer?.type === "CallExpression" && getThrowingBuiltinName(context, outer.callee) !== undefined;
}

/** The place of a function, or of its name, that gets each message: `socket.onmessage = handle`. */
function isMessageHandler(node: AstNode): boolean {
  const holder = node.parent;
  if (holder?.type === "AssignmentExpression") return holder.right === node && nameOf(holder.left) === "onmessage";
  if (holder?.type !== "CallExpression" || !LISTENS.has(nameOf(holder.callee) ?? "")) return false;
  return holder.callee !== node && getStringValue(holder.arguments?.[0]) === "message";
}

/** Whether a function gets each message of a socket, a window or a worker, in place or by its name. */
function handlesMessages(fn: AstNode, context: RuleContext): boolean {
  const name = bindingOf(fn);
  const uses = name === undefined ? [] : (findVariable(name, context)?.references ?? []);
  return [fn, ...uses.map(({ identifier }) => identifier)].some(isMessageHandler);
}

/**
 * `event.data` of such a message, `data` in `({ data }) => …` and in `const { data } = event`, and the text of a
 * parameter typed `MessageEvent`.
 */
function isFromMessage(text: AstNode | null | undefined, context: RuleContext, depth = 3): boolean {
  let isSent = false;
  walkAst(text, (part) => {
    const isKey = part.parent?.type === "MemberExpression" && part.parent.property === part && !part.parent.computed;
    const from = part.type === "Identifier" && !isKey ? findVariable(part, context)?.defs?.[0] : undefined;
    const { name, node: holder } = from ?? {};
    if (isSent || name === undefined || holder === undefined) return;
    if (holder.type === "VariableDeclarator") {
      // A call around it, such as `parse(event.data)`, may have checked it.
      const isPart = depth > 0 && getRootIdentifierName(holder.init) !== undefined;
      isSent = isPart && isFromMessage(holder.init, context, depth - 1);
      return;
    }
    const position = holder.params?.findIndex((param) => isInside(name, param)) ?? -1;
    const type = holder.params?.[position]?.typeAnnotation?.typeAnnotation;
    isSent =
      getIdentifierName(type?.typeName) === "MessageEvent" || (position === 0 && handlesMessages(holder, context));
  });
  return isSent;
}

/** Text the program didn't write: from a request or a message, or kept by an older release in the browser. */
function isOutsideText(node: AstNode | undefined, context: RuleContext): boolean {
  if (originOf(node, context) === "request") return true;
  const target = resolveConstExpr(node, context);
  if (target === undefined) return false;
  return /\b(?:local|session)Storage\./.test(context.sourceCode.getText(target)) || isFromMessage(target, context);
}

function getThrowingBuiltinName(context: RuleContext, rawNode: AstNode | null | undefined): string | undefined {
  const node = unwrapExpression(rawNode);
  if (node === undefined) return undefined;

  if (node.type === "MemberExpression" && getMemberPropertyName(node) === "parse") {
    const obj = unwrapExpression(node.object);
    if (isGlobalOrBareIdentifier(obj, "JSON")) {
      if (obj?.type === "Identifier" && isShadowedIdentifier(context, obj, "JSON")) {
        return undefined;
      }
      return "JSON.parse";
    }
    return undefined;
  }

  for (const name of THROWING_GLOBALS) {
    if (isGlobalOrBareIdentifier(node, name)) {
      if (node.type === "Identifier" && isShadowedIdentifier(context, node, name)) {
        return undefined;
      }
      return name;
    }
  }

  return undefined;
}

function isEffectTryCall(callee: AstNode | null | undefined): boolean {
  const target = unwrapExpression(callee);
  if (target?.type !== "MemberExpression") return false;
  const method = getMemberPropertyName(target);
  return (
    getIdentifierName(unwrapExpression(target.object)) === "Effect" &&
    method !== undefined &&
    EFFECT_TRY_METHODS.has(method)
  );
}

function isEffectTryCallback(fn: AstNode): boolean {
  const parent = fn.parent;
  if (parent === null || parent === undefined) return false;

  if (parent.type === "Property" && getPropertyName(parent.key, Boolean(parent.computed)) === "try") {
    const obj = parent.parent;
    const call = obj?.parent;
    return call?.type === "CallExpression" && call.arguments?.[0] === obj && isEffectTryCall(call.callee);
  }

  return parent.type === "CallExpression" && parent.arguments?.[0] === fn && isEffectTryCall(parent.callee);
}

function runsInPlace(fn: AstNode): boolean {
  if (fn.async === true || fn.generator === true) return false;
  const call = fn.parent;
  if (call?.type !== "CallExpression") return false;
  if (call.callee === fn) return true;
  if (!(call.arguments ?? []).includes(fn)) return false;

  const callee = unwrapExpression(call.callee);
  if (callee?.type !== "MemberExpression") return false;
  const method = getMemberPropertyName(callee);
  return method !== undefined && IN_PLACE_ARRAY_METHODS.has(method) && getRootIdentifierName(callee) !== "Effect";
}

/** The calls of a function that no other file can call, or undefined when anyone else may. */
function ownCalls(fn: AstNode, context: RuleContext): readonly AstNode[] | undefined {
  const declared = fn.parent?.type === "VariableDeclarator" ? fn.parent : fn;
  const declaration = declared === fn ? fn : declared.parent;
  if (declared.id?.type !== "Identifier" || declaration?.parent?.type.startsWith("Export") === true) return undefined;
  const uses = (findVariable(declared.id, context)?.references ?? []).filter(({ init }) => init !== true);
  const calls = uses.flatMap(({ identifier: { parent }, identifier }) =>
    parent?.type === "CallExpression" && parent.callee === identifier ? [parent] : [],
  );
  return calls.length > 0 && calls.length === uses.length ? calls : undefined;
}

/** A failed promise reaches the `catch` around it only when something awaits it there. */
function isAwaited(call: AstNode): boolean {
  let whole = call.parent;
  while (whole != null && isTransparentWrapper(whole)) whole = whole.parent;
  return whole?.type === "AwaitExpression";
}

/** Whether a `try` catches what this throws, in this function or around every call of it. */
function isInsideGuardedTry(node: AstNode, context: RuleContext, seen = new Set<AstNode>()): boolean {
  let child: AstNode = node;
  for (
    let current = node.parent;
    current !== null && current !== undefined;
    child = current, current = current.parent
  ) {
    if (current.type === "TryStatement") {
      const tryBlock = (current as AstNode & { readonly block?: AstNode | null; readonly handler?: AstNode | null })
        .block;
      const handler = (current as AstNode & { readonly handler?: AstNode | null }).handler;
      if (tryBlock === child && handler !== null && handler !== undefined) {
        return true;
      }
    }
    if (isFunctionNode(current) && !runsInPlace(current)) {
      if (isEffectTryCallback(current)) return true;
      if (current.generator === true || seen.has(current)) return false;
      seen.add(current);
      const calls = ownCalls(current, context);
      const isAsync = current.async === true;
      return calls?.every((call) => (!isAsync || isAwaited(call)) && isInsideGuardedTry(call, context, seen)) === true;
    }
  }
  return false;
}

/** `/^\d+$/`, `/^[0-9]{1,19}$/`: text that `BigInt` always reads. */
const ONLY_DIGITS = /^\^(?:\\d|\[0-9\]|\[\\d\])(?:[+*]|\{\d+(?:,\d*)?\})?\$$/;

/** `BigInt(id)` past `if (!/^\d+$/.test(id)) return`, or after `!/^\d+$/.test(id) ||`. */
function isChecked(text: AstNode, name: string, context: RuleContext): boolean {
  if (isSigned(text, context)) return true;
  const written = context.sourceCode.getText(text);
  return (
    name === "BigInt" &&
    isGuarded(text, context, (part, negated) => {
      const callee = part.type === "CallExpression" && !negated ? unwrapExpression(part.callee) : undefined;
      const pattern = resolveConstExpr(callee?.object, context)?.value;
      return (
        getMemberPropertyName(callee) === "test" &&
        pattern instanceof RegExp &&
        !pattern.multiline &&
        ONLY_DIGITS.test(pattern.source) &&
        part.arguments?.[0] !== undefined &&
        context.sourceCode.getText(part.arguments[0]) === written
      );
    })
  );
}

/**
 * A script that a person runs, such as a development server, fails in front of them. Astro keeps browser code in
 * `src/scripts`, and `app/scripts/page.tsx` is a page.
 */
const SCRIPT_PATH = /^(?!(?:.*\/)?(?:app|src)\/)(?:.*\/)?scripts?\//;

function isScript(context: RuleContext): boolean {
  const paths = configRelativePaths(context);
  return paths.length > 0 && paths.every((path) => SCRIPT_PATH.test(path));
}

export const noUnguardedThrowingBuiltin: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Require `JSON.parse`, `decodeURIComponent`, `atob`, and `BigInt` on text from outside (a request, a message, browser storage) to run inside a `try/catch` block or `Effect.try` / `Effect.tryPromise`.",
    },
    messages: {
      unguarded:
        "`{{name}}` throws on malformed input and nothing here catches it. Wrap the call in `Effect.try({ try, catch })` with a tagged error or a `try/catch` block, then validate the output with a schema.",
    },
    schema: [],
  },
  create(context) {
    const report = (node: AstNode, name: string): void => {
      if (!isScript(context)) context.report({ node, messageId: "unguarded", data: { name } });
    };

    return {
      CallExpression(node) {
        const name = getThrowingBuiltinName(context, node.callee);
        const args = node.arguments ?? [];
        const text = args[0];
        if (
          name !== undefined &&
          text !== undefined &&
          isOutsideText(text, context) &&
          !isInsideThrowing(node, context) &&
          !(name === "JSON.parse" && isOwnJson(text, context)) &&
          !isInsideGuardedTry(node, context) &&
          !isChecked(text, name, context)
        ) {
          report(node, name);
        }

        for (const arg of args) {
          const passed = getThrowingBuiltinName(context, arg);
          if (passed !== undefined && !isInsideGuardedTry(arg, context)) {
            report(arg, passed);
          }
        }
      },
    };
  },
};
