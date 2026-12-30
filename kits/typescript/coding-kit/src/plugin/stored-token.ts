import {
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  getStringValue,
  isAstNode,
  isUndefinedNode,
  nameOf,
  resolveConstExpr,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
} from "./ast.ts";
import { namesSecret } from "./sensitive-names.ts";

/** Whether a key or a value is a token, by its name. `accept-cookie` says what a visitor clicked. */
export const namesToken = (name: string | undefined): boolean =>
  name !== undefined && namesSecret(name) && !/cookies?$/i.test(name) && !NO_SECRET.test(name);

/** `token.symbol` says something about a token, and is none. */
const DESCRIBES =
  /^(?:address|base|chain_?id|count|decimals|expir\w*|from|id|input|label|logo\w*|name|output|symbol|to|type|visible)$/i;
/** `showPassword` is a yes or no, and `fromToken` one of a pair. */
const NO_SECRET = /^(?:can|hide|needs|show)_?(?=[A-Z])|^(?:from|input|output|to)_?[Tt]oken/;

/** `!!token`, `typeof token` and `token !== null` say whether there is one, and not which. */
const onlyAsks = (node: AstNode | null | undefined): boolean =>
  node?.type === "UnaryExpression" || (node?.type === "BinaryExpression" && node.operator !== "+");

/** What `token ? "in" : "out"` and `token && user` can give, which isn't the test. `undefined` for anything else. */
function resultsOf(node: AstNode): readonly AstNode[] | undefined {
  if (node.type === "ConditionalExpression") return [node.consequent, node.alternate].filter(isAstNode);
  if (node.type === "LogicalExpression" && node.operator === "&&") return [node.right].filter(isAstNode);
  return undefined;
}

/** What these make holds the whole text still: `btoa(token)`, `token.trim()`. */
const KEEPS_TEXT = /^(?:btoa|encodeURIComponent|String|stringify)$/;
const KEEPS_OWN_TEXT = /^(?:concat|toString|trim|trimEnd|trimStart|valueOf)$/;

/** The texts that a call gives back whole. */
function textsIn(call: AstNode): readonly AstNode[] {
  const callee = unwrapExpression(call.callee);
  const own = KEEPS_OWN_TEXT.test(getMemberPropertyName(callee) ?? "") ? callee?.object : undefined;
  const given = KEEPS_TEXT.test(nameOf(callee) ?? "") ? (call.arguments ?? []) : [];
  return [own, ...given].filter(isAstNode);
}

/** The name of a token in what is stored: `accessToken`, or a part of `JSON.stringify({ user, accessToken })`. */
function tokenIn(value: AstNode, context: RuleContext, depth = 0): string | undefined {
  let found: string | undefined;
  walkAst(value, (part) => {
    // `hash(token)` and `token.length` hold no token. `String(token)` and `JSON.stringify({ token })` do.
    if (part.type === "CallExpression") {
      for (const text of textsIn(part)) found ??= tokenIn(text, context, depth);
      return false;
    }
    if (onlyAsks(part)) return false;
    const results = resultsOf(part);
    if (results !== undefined) {
      for (const result of results) found ??= tokenIn(result, context, depth);
      return false;
    }
    const value = part.type === "Property" && isAstNode(part.value) ? unwrapExpression(part.value) : part;
    const read = value?.type === "MemberExpression" ? getMemberPropertyName(value) : undefined;
    // `{ token: null }` and `{ token: token !== null }`.
    if (part !== value && (value?.type === "Literal" || isUndefinedNode(value) || onlyAsks(value))) return false;
    // In `{ selectedToken: token.symbol }`, what is read says more than the key, and in `{ token: response.data }` less.
    const key = part.type === "Property" && !DESCRIBES.test(read ?? "") ? getPropertyName(part.key) : undefined;
    found ??= [read ?? getIdentifierName(part), key].find(namesToken);
    // `const session = { user, accessToken }`. The value of a shorthand is walked after its key.
    const made = part.type === "Identifier" && depth < 5 ? resolveConstExpr(part, context) : undefined;
    if (made !== undefined && made !== part) found ??= tokenIn(made, context, depth + 1);
    return found === undefined && read === undefined;
  });
  return found;
}

/** The name of the token that a store gets under `key`: the key itself, or a name in the value. */
export function storedToken(
  key: string | undefined,
  value: AstNode | null | undefined,
  context: RuleContext,
): string | undefined {
  if (value == null || getStringValue(resolveConstExpr(value, context)) !== undefined) return undefined;
  return namesToken(key) ? key : tokenIn(value, context);
}
