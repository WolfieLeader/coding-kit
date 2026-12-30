import {
  FUNCTION_TYPES,
  getBlockStatements,
  getIdentifierName,
  getMemberPropertyName,
  getStringValue,
  isAstNode,
  isUndefinedNode,
  unwrapExpression,
  someNode,
  walkAst,
  type AstNode,
} from "./ast.ts";

// Only a match that lets a path through counts: `!==` and `!` exempt a path, and an encoded path still meets the check.
const EQUALITY = new Set(["===", "=="]);
const INEQUALITY = new Set(["!==", "!="]);
// `pathname.startsWith("/admin")`, and `pattern.test(pathname)` or `paths.includes(pathname)` the other way round.
const PATH_METHODS = new Set(["startsWith", "endsWith", "includes", "match"]);
const PATH_ARG_METHODS = new Set(["test", "includes", "has"]);
/** `path.toLowerCase()` is still the path. */
const CASE_METHODS = new Set(["toLocaleLowerCase", "toLocaleUpperCase", "toLowerCase", "toUpperCase"]);
// Names that check who the user is.
const USER_CHECK =
  /auth|session|token|jwt|logged|signed_?in|permission|credential|^(?:current)?user$|^roles?$|^isAdmin$/i;
// Names and strings of a denial: a sign-in page to send them to.
const DENIAL = /log_?-?in|sign_?-?in|unauthori[sz]ed|forbidden/i;
const DENIED_STATUSES = new Set([401, 403]);
// The sign-in, sign-up and sign-out pages: a check on them guards nothing.
const AUTH_PAGE = /log_?-?(?:in|out)|sign_?-?(?:in|out|up)/i;

/** What one framework's access check looks like. */
export interface AccessCheck {
  /** The path of the request, as it was sent. */
  readonly isPath: (node: AstNode | null | undefined) => boolean;
  /** Whether a call answers in place of the route: `redirect(…)`, `navigateTo(…)`. */
  readonly isAnswer: (call: AstNode) => boolean;
  /** More names that say who the user is: `useUser`. */
  readonly userNames?: ReadonlySet<string>;
  /** Whether `user === undefined` counts, and not only `!user`. */
  readonly comparesMissing?: boolean;
  /** Whether a sign-in page or a 401 counts only in a branch that also answers: `{ loginUrl: "/login" }` is a link. */
  readonly denialAnswers?: boolean;
}

/** The value before a change of case: `to.path` in `to.path.toLowerCase()`. */
export function beforeCase(node: AstNode | null | undefined): AstNode | undefined {
  const target = unwrapExpression(node);
  const callee = target?.type === "CallExpression" ? unwrapExpression(target.callee) : undefined;
  return CASE_METHODS.has(getMemberPropertyName(callee) ?? "") ? beforeCase(callee?.object) : target;
}

function namesAuthPage(node: AstNode): boolean {
  const text = node.type === "Identifier" ? getIdentifierName(node) : getStringValue(node);
  return text !== undefined && AUTH_PAGE.test(text);
}

function isPathMatch(node: AstNode, { isPath }: AccessCheck): boolean {
  if (node.type === "BinaryExpression") {
    return EQUALITY.has(String(node.operator)) && (isPath(node.left) || isPath(node.right));
  }
  if (node.type !== "CallExpression") return false;
  const callee = unwrapExpression(node.callee);
  if (callee?.type !== "MemberExpression") return false;
  const method = getMemberPropertyName(callee) ?? "";
  if (PATH_METHODS.has(method) && isPath(callee.object)) return true;
  return PATH_ARG_METHODS.has(method) && isPath(node.arguments?.[0]);
}

function findPathMatch(test: AstNode | null | undefined, check: AccessCheck): AstNode | undefined {
  let found: AstNode | undefined;
  walkAst(test, (child) => {
    if (found !== undefined || (child.type === "UnaryExpression" && child.operator === "!")) return false;
    if (isPathMatch(child, check) && !someNode([child], namesAuthPage)) found = child;
    return found === undefined;
  });
  return found;
}

function checksUser(node: AstNode, { userNames }: AccessCheck): boolean {
  const name = node.type === "Identifier" ? (getIdentifierName(node) ?? "") : "";
  return USER_CHECK.test(name) || userNames?.has(name) === true;
}

/** A 401 or 403, or a name or string that sends to a sign-in page. */
function denies(node: AstNode): boolean {
  if (node.type === "Literal" && typeof node.value === "number") return DENIED_STATUSES.has(node.value);
  if (node.type === "TemplateLiteral") return (node.quasis ?? []).some((quasi) => DENIAL.test(quasi.value.raw));
  const text = node.type === "Identifier" ? getIdentifierName(node) : getStringValue(node);
  return text !== undefined && DENIAL.test(text);
}

/** `redirect(...)` or `new Response(...)`: the branch answers instead of going on. */
function answersIn(node: AstNode, { isAnswer }: AccessCheck): boolean {
  if (node.type === "NewExpression") return getIdentifierName(unwrapExpression(node.callee)) === "Response";
  return node.type === "CallExpression" && isAnswer(node);
}

const isNothing = (node: AstNode | null | undefined): boolean => {
  const value = unwrapExpression(node);
  return isUndefinedNode(value) || (value?.type === "Literal" && value.value === null);
};

/** `!user`, and `user === undefined` where the check says so. */
function asksForMissing(node: AstNode, check: AccessCheck): boolean {
  const asksUser = (child: AstNode): boolean => checksUser(child, check);
  if (node.type === "UnaryExpression" && node.operator === "!") return someNode([node.argument], asksUser);
  if (check.comparesMissing !== true || node.type !== "BinaryExpression" || !EQUALITY.has(String(node.operator)))
    return false;
  const asked = isNothing(node.right) ? node.left : isNothing(node.left) ? node.right : undefined;
  return someNode([asked], asksUser);
}

function branchOf(node: AstNode): AstNode | undefined {
  return isAstNode(node.consequent) ? node.consequent : undefined;
}

/** `if (!user) return redirect("/")`: a branch taken when the user is missing that answers. */
function deniesMissingUser(node: AstNode, check: AccessCheck): boolean {
  if (node.type !== "IfStatement" && node.type !== "ConditionalExpression") return false;
  return (
    someNode([node.test], (child) => asksForMissing(child, check)) &&
    someNode([branchOf(node)], (child) => answersIn(child, check))
  );
}

/** A sign-in page, 401 or 403 in a branch, and the answer that carries it where the check asks for one. */
function deniesIn(branch: AstNode | undefined, check: AccessCheck): boolean {
  if (!someNode([branch], denies)) return false;
  return check.denialAnswers !== true || someNode([branch], (child) => answersIn(child, check));
}

/** Whether a branch turns someone away: a missing user, or one that it checks and answers with a sign-in page, 401 or 403. */
export function turnsAway(node: AstNode, check: AccessCheck): boolean {
  return (
    deniesMissingUser(node, check) ||
    (deniesIn(branchOf(node), check) && someNode([node.test], (child) => checksUser(child, check)))
  );
}

/** The path match of a branch that decides who gets in by it, or undefined. */
export function pathDecision(node: AstNode, check: AccessCheck): AstNode | undefined {
  const match = findPathMatch(node.test, check);
  if (match === undefined) return undefined;
  const branch = branchOf(node);
  const decides =
    turnsAway(node, check) ||
    someNode([branch], (child) => deniesMissingUser(child, check)) ||
    (deniesIn(branch, check) && someNode([branch], (child) => checksUser(child, check)));
  return decides ? match : undefined;
}

/** `!path.startsWith("/admin")` or `path !== "/admin"` in a test: every path but the ones that it names. */
function findOtherPaths(test: AstNode | null | undefined, check: AccessCheck): AstNode | undefined {
  let found: AstNode | undefined;
  walkAst(test, (child) => {
    if (found !== undefined || FUNCTION_TYPES.has(child.type)) return false;
    const isNegated = child.type === "UnaryExpression" && child.operator === "!";
    const isOther = child.type === "BinaryExpression" && INEQUALITY.has(String(child.operator));
    if (isNegated) found = findPathMatch(child.argument, check);
    if (isOther && (check.isPath(child.left) || check.isPath(child.right)) && !someNode([child], namesAuthPage)) {
      found = child;
    }
    return !isNegated && !isOther;
  });
  return found;
}

/**
 * The path match of `if (!path.startsWith("/admin")) return;`, where a later statement of the block turns someone away:
 * a path that the match doesn't know goes on without that check.
 */
export function pathExemption(node: AstNode, check: AccessCheck): AstNode | undefined {
  if (node.type !== "IfStatement" || node.parent?.type !== "BlockStatement") return undefined;
  const branch = branchOf(node);
  const leaves = branch?.type === "BlockStatement" ? getBlockStatements(branch).at(-1) : branch;
  if (leaves?.type !== "ReturnStatement" || someNode([branch], (child) => answersIn(child, check))) return undefined;
  const match = findOtherPaths(node.test, check);
  if (match === undefined) return undefined;
  const block = getBlockStatements(node.parent);
  const rest = [node.alternate, ...block.slice(block.indexOf(node) + 1)];
  return someNode(rest, (child) => turnsAway(child, check)) ? match : undefined;
}
