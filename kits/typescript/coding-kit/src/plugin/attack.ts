import { createContext, Script } from "node:vm";

import {
  asNodeList,
  calledFunction,
  findVariable,
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  getStringValue,
  isAstNode,
  isUndefinedNode,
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

/** An object that the code writes in place. Each part is read when something asks for it. */
class Fields extends Map<string, () => unknown> {}

/** Where the page that runs the code is. */
const OWN_PAGE = "https://own.example/";
const PAGE_OWNERS = new Set(["document", "globalThis", "self", "window"]);

/** `location` and `window.location`, but for a `location` of the file. */
function isPage(node: AstNode, context: RuleContext): boolean {
  const owner = node.type === "MemberExpression" ? unwrapExpression(node.object) : undefined;
  const isOwned = PAGE_OWNERS.has(getIdentifierName(owner) ?? "") && getMemberPropertyName(node) === "location";
  const root = isOwned ? owner : node;
  return root !== undefined && (isOwned || getIdentifierName(node) === "location") && !findVariable(root, context);
}

const MOST_STEPS = 1000;
/** `t = t + t` a few times over fills the memory in far fewer steps. */
const MOST_TEXT = 4096;
const MOST_ITEMS = 256;
/** How many characters a replacement may put in, at the most. */
const MOST_REPLACED = 2 ** 24;
/** How long an address of our own may be, to be put before the ones of another site. */
const MOST_ADDRESS = 256;
/** How long one pattern may read one text, in milliseconds. */
const MOST_TIME = 250;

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
  "toUpperCase",
  "trim",
  "trimEnd",
  "trimStart",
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

const isObject = (value: unknown): boolean => typeof value === "object" && value !== null;

/** The text of `${value}`. For lists in lists it would double with each of them. */
function asText(value: unknown): string {
  if (value instanceof URL) return value.href;
  if (isObject(value)) throw new UnknownAnswer();
  return String(value);
}

/** The value, but for a text or a list that keeps growing. */
function bounded(value: unknown): unknown {
  const most = typeof value === "string" ? MOST_TEXT : MOST_ITEMS;
  if ((typeof value === "string" || Array.isArray(value)) && value.length > most) throw new UnknownAnswer();
  return value;
}

/** Patterns that took too long for a text. Each of them costs that time once. */
const slowPatterns = new Set<string>();
/**
 * Node.js stops code after a time only when a script in a context runs it. `createContext()` returns the same context
 * for the same object, so there is one. It holds `work` alone, and no code of the file runs in it, only its patterns.
 */
const patternRun: { work: () => unknown } = { work: () => undefined };
const runWork = new Script("work()");

/** Runs a pattern of the file, which can need years for a short text: `^(?:\w+\.?)+$`. */
function inTime(pattern: RegExp, work: (own: RegExp) => unknown): unknown {
  const source = String(pattern);
  if (slowPatterns.has(source)) throw new UnknownAnswer();
  patternRun.work = () => work(new RegExp(pattern));
  try {
    return runWork.runInContext(createContext(patternRun), { timeout: MOST_TIME });
  } catch (error) {
    const isLate = error instanceof Error && "code" in error && error.code === "ERR_SCRIPT_EXECUTION_TIMEOUT";
    if (!isLate) throw error;
    slowPatterns.add(source);
    throw new UnknownAnswer();
  }
}

function callTextMethod(text: string, name: string, given: readonly unknown[]): unknown {
  const method: unknown = Reflect.get(String.prototype, name);
  const [first, second] = given;
  const isPattern = first instanceof RegExp;
  if (typeof method !== "function" || given.slice(isPattern ? 1 : 0).some(isObject)) throw new UnknownAnswer();
  // `replaceAll("", put)` puts it before each character, and `$'` in it stands for the rest of the text.
  const put = typeof second === "string" ? second.length * (second.includes("$") ? text.length : 1) : 0;
  if ((text.length + 1) * put > MOST_REPLACED) throw new UnknownAnswer();
  if (!isPattern) return Reflect.apply(method, text, given);
  return inTime(first, (own) => Reflect.apply(method, text, [own, ...given.slice(1)]));
}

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
  if (owner instanceof Fields) return owner.get(name ?? "")?.();
  if (owner instanceof URL && URL_PARTS.has(name ?? "")) return Reflect.get(owner, name ?? "");
  throw new UnknownAnswer();
}

/** The class itself, for `URL.canParse(next)`. */
const URL_CLASS = Symbol("URL");

function globalOf(name: unknown): unknown {
  if (name === "URL") return URL_CLASS;
  throw new UnknownAnswer();
}

function callMethod(owner: unknown, name: string | undefined, given: readonly unknown[]): unknown {
  const [first] = given;
  if (typeof owner === "string" && name !== undefined && TEXT_METHODS.has(name)) {
    return callTextMethod(owner, name, given);
  }
  if (owner instanceof RegExp && name === "test" && typeof first === "string") {
    return inTime(owner, (own) => own.test(first));
  }
  if (Array.isArray(owner) && name === "includes") return owner.includes(first);
  if (owner instanceof Set && name === "has") return owner.has(first);
  if (owner instanceof URL && name === "toString") return owner.href;
  const [, base] = given;
  const isAddress = typeof first === "string" && (base === undefined || typeof base === "string");
  if (owner === URL_CLASS && name === "canParse" && isAddress) return URL.canParse(first, base);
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
    if (isUndefinedNode(target)) return undefined;
    if (isPage(target, context)) return new URL(OWN_PAGE);
    return bounded(read(target, names));
  }

  function read(target: AstNode, names: Names): unknown {
    const { operator } = target;
    switch (target.type) {
      case "Literal":
        return target.value;
      case "Identifier": {
        const variable = findVariable(target, context);
        const kept = variable === undefined ? undefined : names.get(variable);
        if (kept !== undefined) return kept();
        const own = resolveConstExpr(target, context);
        if (own === target) return globalOf(variable === undefined ? target.name : undefined);
        return valueOf(own, names);
      }
      case "TemplateLiteral": {
        const parts = (target.expressions ?? []).map((part) => asText(valueOf(part, names)));
        return (target.quasis ?? []).map(({ value }, at) => `${value.cooked ?? ""}${parts[at] ?? ""}`).join("");
      }
      case "ArrayExpression":
        return (target.elements ?? []).map((item) => valueOf(item, names));
      case "ObjectExpression":
        return fieldsOf(target, names);
      case "UnaryExpression": {
        const value = valueOf(target.argument, names);
        if (operator === "!") return !value;
        if (operator === "typeof") return typeof value;
        if (operator === "-" && typeof value === "number") return -value;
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

  function fieldsOf(object: AstNode, names: Names): Fields {
    return new Fields(
      (object.properties ?? []).map(({ key, computed, value }) => {
        const name = getPropertyName(key, computed);
        // `...defaults` can have any part.
        if (name === undefined || !isAstNode(value)) throw new UnknownAnswer();
        return [name, () => valueOf(value, names)];
      }),
    );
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

  /** Gives each name in `next`, `next = "/"` and `{ next, home = "/" }` its value. */
  function bind(place: AstNode | null | undefined, value: () => unknown, names: Names): void {
    if (place?.type === "AssignmentPattern") {
      const orDefault = (): unknown => {
        const given = value();
        return given === undefined ? valueOf(place.right, names) : given;
      };
      bind(place.left, orDefault, names);
    } else if (place?.type === "ObjectPattern") {
      for (const { key, computed, value: part } of place.properties ?? []) {
        const name = getPropertyName(key, computed);
        if (name !== undefined && isAstNode(part)) bind(part, () => memberOf(value(), name), names);
      }
    } else {
      const variable = place?.type === "Identifier" ? findVariable(place, context) : undefined;
      if (variable !== undefined) names.set(variable, value);
    }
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
          const value = init == null ? undefined : valueOf(init, names);
          bind(id, () => value, names);
        }
        return undefined;
      case "ExpressionStatement": {
        const { type, operator, left, right } = statement.expression ?? { type: "" };
        const isWrite = type === "AssignmentExpression" && operator === "=" && left?.type === "Identifier";
        if (!isWrite) throw new UnknownAnswer();
        const value = valueOf(right, names);
        bind(left, () => value, names);
        return undefined;
      }
      case "ThrowStatement":
        throw new Error("the code throws");
      case "TryStatement":
        // A `return` in it is the last word.
        if (statement.finalizer != null) throw new UnknownAnswer();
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
      const argument = given[at];
      bind(parameter, () => (argument === undefined ? undefined : valueOf(argument, outer)), names);
    }
    if (!isAstNode(fn.body)) throw new UnknownAnswer();
    return fn.body.type === "BlockStatement" ? answerIn(fn.body, names)?.[0] : valueOf(fn.body, names);
  }

  const fn = calledFunction(call, context);
  if (fn === undefined || fn.generator === true) throw new UnknownAnswer();
  return run(fn, call.arguments ?? [], new Map());
}

/** A browser opens evil.example for each: it drops a tab, a line break and a space before it, and reads `\\` as `/`. */
const OTHER_SITES = [
  " //evil.example",
  "\\\\evil.example",
  "HTTPS://evil.example",
  "/\t/evil.example",
  "/\n/evil.example",
  "/\r/evil.example",
  "/\\evil.example",
  "//evil.example",
  "https://evil.example",
  ".evil.example",
];
const scriptAfter = (start: string): string => `javascript:${start}alert(1)`;
/** A page that goes to one of them runs it. A server's redirect doesn't. */
const SCRIPTS = [
  scriptAfter(""),
  ` ${scriptAfter("")}`,
  scriptAfter("").replace("java", "java\t"),
  scriptAfter("").replace("javascript", "JaVaScRiPt"),
  "data:text/html,<script>alert(1)</script>",
  // No header holds this character, but a page can.
  "\u{1}//evil.example",
];

const OWN_ADDRESS = /^https?:\/\/([^/]+)\/?$/;
const OWN_HOST = /^(?:[\w-]+\.)+[a-z]{2,}(?::\d+)?$/i;

/** What someone could send past a check that knows `own`, an address or a host of the code. */
function textsAround(own: string, inBrowser: boolean): readonly string[] {
  const [, host = OWN_HOST.test(own) ? own : undefined] = OWN_ADDRESS.exec(own) ?? [];
  if (host === undefined || own.length > MOST_ADDRESS) return [];
  // The page has this host too, and what follows the `//` is a comment until the line ends.
  const scripts = inBrowser ? [scriptAfter(`//${host}/%0a`)] : [];
  if (host === own) return scripts;
  // `https://example.com.evil.example` starts with `https://example.com`, which is a user name before an `@`.
  const site = own.replace(/\/$/, "");
  return [...scripts, `${site}.evil.example`, `${site}//evil.example`, `${site}@evil.example`];
}

/**
 * Whether `safePath(sent)` returns the address of another site, or `isSafePath(sent)` says yes to one. In a browser, a
 * script is as bad. `undefined` when this file doesn't show it.
 */
export function letsSiteThrough(
  call: AstNode,
  sent: AstNode | undefined,
  context: RuleContext,
  inBrowser = false,
): boolean | undefined {
  if (sent === undefined) return false;
  const failures: unknown[] = [];
  const texts = new Set([...OTHER_SITES, ...(inBrowser ? SCRIPTS : []), ...textsAround(OWN_PAGE, inBrowser)]);
  const addAround = (node: AstNode): void => {
    const own = getStringValue(resolveConstExpr(node, context));
    if (own !== undefined) for (const text of textsAround(own, inBrowser)) texts.add(text);
  };
  walkAst(call, addAround);
  walkAst(calledFunction(call, context), addAround);
  const place = unwrapExpression(sent) ?? sent;
  const letsThrough = [...texts].some((text) => {
    try {
      const answer = answerOf(call, place, text, context);
      const target = answer === true ? text : answer;
      if (typeof target !== "string") return false;
      const { hostname, protocol } = new URL(target, OWN_PAGE);
      return /(?:^|\.)evil\.example$/.test(hostname) || (inBrowser && /^(?:data|javascript):$/.test(protocol));
    } catch (error) {
      // The function refuses the text, or nobody can tell from this file what it does.
      failures.push(error);
      return false;
    }
  });
  return !letsThrough && failures.some((error) => error instanceof UnknownAnswer) ? undefined : letsThrough;
}
