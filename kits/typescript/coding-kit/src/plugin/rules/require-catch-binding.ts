import {
  closest,
  getBlockStatements,
  getIdentifierName,
  getMemberPropertyName,
  getStringValue,
  isAstNode,
  nameOf,
  resolveConstExpr,
  unwrapExpression,
  walkAst,
  type AstComment,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { leaves, PARSES } from "../origin.ts";

/**
 * They throw when the input is bad, a file is gone already or a browser keeps storage from the page, and say nothing
 * more than that.
 */
const PROBES = new Set([
  "JSON.parse",
  "URL",
  "DateTimeFormat",
  "PluralRules",
  "accessSync",
  "atob",
  "decodeURI",
  "decodeURIComponent",
  "localStorage",
  "lstat",
  "lstatSync",
  "readFile",
  "readFileSync",
  "realpath",
  "realpathSync",
  "sessionStorage",
  "stat",
  "statSync",
  "unlink",
  "unlinkSync",
  "writeText",
]);
/** `setCopied(true)` after `await navigator.clipboard.writeText(url)`: it shows the answer, and it doesn't throw. */
const SHOWS = /^(?:clearTimeout|set[A-Z]\w*|toast)$/;
/** `const text = readFileSync(path); return JSON.parse(text);`: more than this and the catch hides other failures. */
const MOST_STATEMENTS = 2;

/**
 * What has a `resolve` that asks whether a package is there: `require`, `import.meta` and `createRequire(url)`, also in a
 * const. A promise's `resolve` and `path.resolve` ask nothing.
 */
function findsModules(node: AstNode | null | undefined, context: RuleContext): boolean {
  if (/[rR]equire$/.test(getIdentifierName(unwrapExpression(node)) ?? "")) return true;
  const made = resolveConstExpr(node, context);
  return made?.type === "MetaProperty" || (made?.type === "CallExpression" && nameOf(made.callee) === "createRequire");
}

/** True when a `try` only asks a question that a throw answers with no: is this JSON, a URL, a file that exists? */
function isProbe(tryBlock: AstNode | null | undefined, context: RuleContext): boolean {
  const statements = getBlockStatements(tryBlock).filter(({ expression }) => {
    const shown = expression?.type === "AssignmentExpression" ? expression.right : expression;
    return !SHOWS.test(nameOf(unwrapExpression(unwrapExpression(shown)?.callee)) ?? "");
  });
  if (statements.length > MOST_STATEMENTS) return false;
  // `return value instanceof Date` throws for a value from another window, or behind a proxy.
  let probes = statements.length === 1 && unwrapExpression(statements[0]?.argument)?.operator === "instanceof";
  // `return JSON.stringify(value)` asks whether it can be text. In `send(JSON.stringify(value))` more can fail.
  const isAlone = (call: AstNode): boolean =>
    closest(call.parent, (node) => node === tryBlock || node.type === "CallExpression") === tryBlock;
  walkAst(tryBlock, (node) => {
    if (node.type !== "CallExpression" && node.type !== "NewExpression") return;
    const callee = unwrapExpression(node.callee);
    const owner = callee?.type === "MemberExpression" ? getIdentifierName(unwrapExpression(callee.object)) : undefined;
    const name = getMemberPropertyName(callee) ?? getIdentifierName(callee) ?? "";
    probes ||= owner === "JSON" && name === "stringify" && isAlone(node);
    probes ||= PROBES.has(name) || PROBES.has(owner ?? "") || PROBES.has(`${owner ?? ""}.${name}`);
    probes ||= name === "resolve" && findsModules(callee?.object, context);
  });
  return probes;
}

/**
 * `catch { return null; }` or `catch { found = false; }`: the caller gets a plain "no", so the drop is the answer.
 * `return []` looks like a result.
 */
function answersNo(statements: readonly AstNode[]): boolean {
  const only = statements.length === 1 ? statements[0] : undefined;
  const assigned = only?.expression?.type === "AssignmentExpression" ? only.expression.right : undefined;
  if (only?.type !== "ReturnStatement" && assigned == null) return false;
  const answer = unwrapExpression(assigned ?? only?.argument);
  return answer === undefined || answer.type === "Identifier" || answer.value === null || answer.value === false;
}

/** What asks a disk, a network or a program can fail in ways that nobody expects: `kill(pid, 0)` also throws for a program that runs. */
const ASKS_OUTSIDE = /(?:Sync|^fetch|^kill|^require)$/;
/** `const url = new URL(link); url.hash = ""; url.search = ""; return url.href;` */
const MOST_STEPS = 4;

/**
 * `try { return build(locale); } catch { return build(undefined); }`: one step, and another answer for when it fails.
 * `return []` and `return 0` look like a result, and `return true` lets everyone in when the check breaks,
 * unless the `try` only asks whether it breaks and returns `false` itself.
 */
function hasOtherAnswer(tryBlock: AstNode | null | undefined, statements: readonly AstNode[]): boolean {
  const [only] = statements;
  const answer = unwrapExpression(only?.argument);
  if (statements.length !== 1 || only?.type !== "ReturnStatement" || answer === undefined) return false;
  if (getBlockStatements(tryBlock).length > MOST_STEPS) return false;
  // `return next()` lets everyone in when the check breaks.
  const isEmpty =
    nameOf(answer.callee) === "next" ||
    typeof answer.value === "number" ||
    (answer.value === true && getBlockStatements(tryBlock).at(-1)?.argument?.value !== false) ||
    answer.value === "" ||
    answer.type === "NewExpression" ||
    answer.elements?.length === 0 ||
    answer.properties?.length === 0;
  let asksOutside = false;
  walkAst(tryBlock, (node) => {
    asksOutside ||= node.type === "AwaitExpression";
    asksOutside ||= node.type === "CallExpression" && ASKS_OUTSIDE.test(nameOf(node.callee) ?? "");
  });
  return !isEmpty && !asksOutside;
}

const READS_JSON = new Set(["formData", "json"]);
const NAMES_CAUSE = /\b(?:invalid|malformed)(?:\b|_)/i;

function isCalling(node: AstNode | null | undefined): boolean {
  let calls = false;
  walkAst(node, ({ type }) => {
    calls ||= type === "CallExpression";
  });
  return calls;
}

/**
 * `try { body = await c.req.json(); } catch { return c.json({ error: "Invalid JSON" }, 400); }`: the answer says why. With
 * `placeOrder(body)` in the same `try`, it would hide a failed order.
 */
function namesCause(tryBlock: AstNode | null | undefined, body: AstNode): boolean {
  const called: string[] = [];
  walkAst(tryBlock, (node) => {
    // `if (!sent.success) return refuse(sent.error);` answers for the body too.
    if (node.type === "IfStatement" && leaves(node.consequent) && !isCalling(node.test)) return false;
    if (node.type === "CallExpression") called.push(nameOf(node.callee) ?? "");
    return undefined;
  });
  const texts: string[] = [];
  walkAst(body, (node) => {
    texts.push(getStringValue(node) ?? "");
  });
  const isRead = called.some((name) => READS_JSON.has(name));
  return (
    isRead &&
    called.every((name) => READS_JSON.has(name) || PARSES.test(name)) &&
    texts.some((text) => NAMES_CAUSE.test(text))
  );
}

function isVoidDiscardOnly(statements: readonly AstNode[], names: ReadonlySet<string>): boolean {
  if (statements.length !== 1) return false;
  const only = statements[0];
  if (only?.type !== "ExpressionStatement") return false;
  const expr = unwrapExpression(only.expression);
  if (expr?.type !== "UnaryExpression" || expr.operator !== "void") return false;
  const argName = getIdentifierName(unwrapExpression(expr.argument));
  return argName !== undefined && names.has(argName);
}

export const requireCatchBinding: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description: "Disallow empty catch blocks and catch clauses that omit or ignore the caught error.",
    },
    messages: {
      emptyCatch:
        "Empty catch block silently swallows errors; bind the error and rethrow, wrap with { cause }, log, or return it.",
      missingBinding:
        "Catch clause omits the error binding and drops the original error; bind the error (e.g., catch (error)) and rethrow, wrap with { cause: error }, log, or return it.",
      unusedBinding:
        "Caught error '{{name}}' is ignored; rethrow it, wrap it with { cause: {{name}} }, log it, or return it.",
    },
    schema: [],
  },
  create(context) {
    let comments: readonly AstComment[] | undefined;
    return {
      CatchClause(node) {
        const body = node.body;
        if (!isAstNode(body)) return;

        // A comment in the block says why the error is dropped.
        comments ??= context.sourceCode.getAllComments();
        const isExplained = comments.some(({ range }) => range[0] > node.range[0] && range[1] < node.range[1]);
        const dropsOnPurpose = isExplained || isProbe(node.parent?.block, context);

        const statements = getBlockStatements(body);
        if (statements.length === 0) {
          if (dropsOnPurpose) return;
          context.report({ node, messageId: "emptyCatch" });
          return;
        }

        if (node.param === null || node.param === undefined) {
          const tryBlock = node.parent?.block;
          if (dropsOnPurpose || answersNo(statements) || hasOtherAnswer(tryBlock, statements)) return;
          if (namesCause(tryBlock, body)) return;
          context.report({ node, messageId: "missingBinding" });
          return;
        }

        const bound = context.sourceCode.getDeclaredVariables(node);
        const [primaryName] = bound.map(({ name }) => name);
        if (primaryName === undefined) return;

        // The default in `catch ({ message = "unknown" })` and `error = 1` put something in, and read nothing.
        const isUnused = bound.every(({ references }) =>
          references.every((ref) => ref.identifier.range[0] < body.range[0] || ref.isRead?.() === false),
        );
        if (isUnused || isVoidDiscardOnly(statements, new Set(bound.map(({ name }) => name)))) {
          context.report({
            node: node.param,
            messageId: "unusedBinding",
            data: { name: primaryName },
          });
        }
      },
    };
  },
};
