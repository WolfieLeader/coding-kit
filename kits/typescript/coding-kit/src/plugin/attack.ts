import {
  asNodeList,
  calledFunction,
  findVariable,
  getIdentifierName,
  getMemberPropertyName,
  getStringValue,
  isAstNode,
  resolveConstExpr,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type ScopeVariable,
} from "./ast.ts";

/** What each name of a function stands for while it runs. One that nobody can tell counts from where the code asks. */
type Names = Map<ScopeVariable, () => unknown>;

/** Another file has the answer, or the code does more than look at a text. */
class UnknownAnswer extends Error {}

const MOST_STEPS = 1000;

/** Methods of a text that only look at it, or give a new one. */
const TEXT_METHODS = new Set([
  "at",
  "charAt",
  "concat",
  "endsWith",
  "includes",
  "indexOf",
  "match",
  "replace",
  "replaceAll",
  "slice",
  "split",
  "startsWith",
  "substring",
  "toLowerCase",
  "toString",
  "trim",
]);
const URL_PARTS = new Set(["hash", "host", "hostname", "href", "origin", "pathname", "protocol", "search"]);
const TEXT_FUNCTIONS: ReadonlyMap<string, (text: string) => unknown> = new Map<string, (text: string) => unknown>([
  ["Boolean", Boolean],
  ["String", String],
  ["decodeURI", decodeURI],
  ["decodeURIComponent", decodeURIComponent],
  ["encodeURI", encodeURI],
  ["encodeURIComponent", encodeURIComponent],
]);

function compare(operator: string | undefined, left: unknown, right: unknown): unknown {
  if (operator === "===" || operator === "!==") return (left === right) === (operator === "===");
  if (operator === "==" || operator === "!=") return ((left ?? null) === (right ?? null)) === (operator === "==");
  if (operator === "+" && typeof left === "string" && typeof right === "string") return left + right;
  if (typeof left !== "number" || typeof right !== "number") throw new UnknownAnswer();
  if (operator === "<") return left < right;
  if (operator === ">") return left > right;
  if (operator === "<=") return left <= right;
  if (operator === ">=") return left >= right;
  throw new UnknownAnswer();
}

function memberOf(owner: unknown, name: string | undefined): unknown {
  if (typeof owner === "string" || Array.isArray(owner)) {
    if (name === "length") return owner.length;
    if (/^\d+$/.test(name ?? "")) return owner[Number(name)];
  }
  if (owner instanceof URL && URL_PARTS.has(name ?? "")) return Reflect.get(owner, name ?? "");
  throw new UnknownAnswer();
}

function callMethod(owner: unknown, name: string | undefined, given: readonly unknown[]): unknown {
  const [first] = given;
  if (typeof owner === "string" && name !== undefined && TEXT_METHODS.has(name)) {
    const method: unknown = Reflect.get(String.prototype, name);
    if (typeof method === "function") return Reflect.apply(method, owner, given);
  }
  if (owner instanceof RegExp && name === "test" && typeof first === "string") return new RegExp(owner).test(first);
  if (Array.isArray(owner) && name === "includes") return owner.includes(first);
  if (owner instanceof Set && name === "has") return owner.has(first);
  if (owner instanceof URL && name === "toString") return owner.href;
  throw new UnknownAnswer();
}

function make(name: string | undefined, [first, second]: readonly unknown[]): unknown {
  if (name === "Set" && Array.isArray(first)) return new Set(first);
  if (name !== "URL" || typeof first !== "string") throw new UnknownAnswer();
  if (second !== undefined && typeof second !== "string") throw new UnknownAnswer();
  return new URL(first, second);
}

/** What a function of the file answers when the argument `sent` holds `text`. It throws where the code does. */
function answerOf(call: AstNode, sent: AstNode, text: string, context: RuleContext): unknown {
  let steps = 0;

  function valueOf(node: AstNode | null | undefined, names: Names): unknown {
    const target = unwrapExpression(node);
    steps += 1;
    if (target === undefined || steps > MOST_STEPS) throw new UnknownAnswer();
    if (target === sent) return text;
    const { operator } = target;
    switch (target.type) {
      case "Literal":
        return target.value;
      case "Identifier": {
        const variable = findVariable(target, context);
        const kept = variable === undefined ? undefined : names.get(variable);
        if (kept !== undefined) return kept();
        const own = resolveConstExpr(target, context);
        if (own === target) throw new UnknownAnswer();
        return valueOf(own, names);
      }
      case "TemplateLiteral": {
        const parts = (target.expressions ?? []).map((part) => String(valueOf(part, names)));
        return (target.quasis ?? []).map(({ value }, at) => `${value.cooked ?? ""}${parts[at] ?? ""}`).join("");
      }
      case "ArrayExpression":
        return (target.elements ?? []).map((item) => valueOf(item, names));
      case "UnaryExpression": {
        const value = valueOf(target.argument, names);
        if (operator === "!") return !value;
        if (operator === "typeof") return typeof value;
        throw new UnknownAnswer();
      }
      case "LogicalExpression": {
        const left = valueOf(target.left, names);
        const isEnough = operator === "??" ? left != null : Boolean(left) === (operator === "||");
        return isEnough ? left : valueOf(target.right, names);
      }
      case "BinaryExpression":
        return compare(operator, valueOf(target.left, names), valueOf(target.right, names));
      case "ConditionalExpression": {
        const branch = valueOf(target.test, names) ? target.consequent : target.alternate;
        return valueOf(isAstNode(branch) ? branch : undefined, names);
      }
      case "MemberExpression":
        return memberOf(valueOf(target.object, names), getMemberPropertyName(target));
      case "NewExpression":
        return make(
          getIdentifierName(target.callee),
          (target.arguments ?? []).map((part) => valueOf(part, names)),
        );
      case "CallExpression":
        return answerTo(target, names);
      default:
        throw new UnknownAnswer();
    }
  }

  function answerTo(called: AstNode, names: Names): unknown {
    const callee = unwrapExpression(called.callee);
    const given = called.arguments ?? [];
    const own = calledFunction(called, context);
    if (own !== undefined) return run(own, given, names);
    const values = given.map((part) => valueOf(part, names));
    if (callee?.type === "MemberExpression") {
      return callMethod(valueOf(callee.object, names), getMemberPropertyName(callee), values);
    }
    const known = TEXT_FUNCTIONS.get(getIdentifierName(callee) ?? "");
    const [first] = values;
    if (known === undefined || typeof first !== "string") throw new UnknownAnswer();
    return known(first);
  }

  function keep(name: AstNode | null | undefined, value: unknown, names: Names): void {
    const variable = name?.type === "Identifier" ? findVariable(name, context) : undefined;
    if (variable === undefined) throw new UnknownAnswer();
    names.set(variable, () => value);
  }

  /** What a statement returns, in a list, or nothing when the code goes on after it. */
  function answerIn(statement: AstNode, names: Names): readonly [unknown] | undefined {
    switch (statement.type) {
      case "BlockStatement":
        for (const inner of asNodeList(statement.body)) {
          const answer = answerIn(inner, names);
          if (answer !== undefined) return answer;
        }
        return undefined;
      case "ReturnStatement":
        return [statement.argument == null ? undefined : valueOf(statement.argument, names)];
      case "IfStatement": {
        const branch = valueOf(statement.test, names) ? statement.consequent : statement.alternate;
        return isAstNode(branch) ? answerIn(branch, names) : undefined;
      }
      case "VariableDeclaration":
        for (const { id, init } of statement.declarations ?? []) {
          keep(id, init == null ? undefined : valueOf(init, names), names);
        }
        return undefined;
      case "ExpressionStatement": {
        const { type, operator, left, right } = statement.expression ?? { type: "" };
        if (type !== "AssignmentExpression" || operator !== "=") throw new UnknownAnswer();
        keep(left, valueOf(right, names), names);
        return undefined;
      }
      case "ThrowStatement":
        throw new Error("the code throws");
      case "TryStatement":
        try {
          return isAstNode(statement.block) ? answerIn(statement.block, names) : undefined;
        } catch (error) {
          const handler = statement.handler?.body;
          if (error instanceof UnknownAnswer || !isAstNode(handler)) throw error;
          return answerIn(handler, names);
        }
      default:
        throw new UnknownAnswer();
    }
  }

  function run(fn: AstNode, given: readonly AstNode[], outer: Names): unknown {
    const names: Names = new Map(outer);
    for (const [at, parameter] of (fn.params ?? []).entries()) {
      const name = parameter.type === "AssignmentPattern" ? parameter.left : parameter;
      const variable = name?.type === "Identifier" ? findVariable(name, context) : undefined;
      if (variable !== undefined) names.set(variable, () => valueOf(given[at] ?? parameter.right, outer));
    }
    if (!isAstNode(fn.body)) throw new UnknownAnswer();
    return fn.body.type === "BlockStatement" ? answerIn(fn.body, names)?.[0] : valueOf(fn.body, names);
  }

  const fn = calledFunction(call, context);
  if (fn === undefined || fn.generator === true) throw new UnknownAnswer();
  return run(fn, call.arguments ?? [], new Map());
}

/** A browser opens evil.example for each, also after our own address: it drops a tab, and reads `\\` as `/`. */
const OTHER_SITES = ["/\t/evil.example", "/\\evil.example", "//evil.example", "https://evil.example", ".evil.example"];

/** Whether `safePath(sent)` returns the address of another site, or `isSafePath(sent)` says yes to one. */
export function letsSiteThrough(call: AstNode, sent: AstNode | undefined, context: RuleContext): boolean {
  if (sent === undefined) return false;
  const texts = [...OTHER_SITES];
  walkAst(calledFunction(call, context), (node) => {
    // `https://example.com.evil.example` starts with `https://example.com`, and the path of the other opens a site.
    const own = getStringValue(resolveConstExpr(node, context)) ?? "";
    if (/^https?:\/\/[^/]+$/.test(own)) texts.push(`${own}.evil.example`, `${own}//evil.example`);
  });
  const place = unwrapExpression(sent) ?? sent;
  return texts.some((text) => {
    try {
      const answer = answerOf(call, place, text, context);
      const target = answer === true ? text : answer;
      if (typeof target !== "string") return false;
      return /(?:^|\.)evil\.example$/.test(new URL(target, "https://own.example").hostname);
    } catch {
      // The function refuses the text, or nobody can tell from this file what it does.
      return false;
    }
  });
}
