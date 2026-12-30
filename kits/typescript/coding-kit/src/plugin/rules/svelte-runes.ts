import {
  FUNCTION_TYPES,
  findVariable,
  getBlockStatements,
  getIdentifierName,
  getMemberPropertyName,
  isAstNode,
  isPartName,
  isUndefinedNode,
  someNode,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

const COMPONENT = /\.svelte$/;
const RUNES_FILE = /\.svelte(?:\.[cm]?[jt]s)?$/;
const LEGACY_PROPS = new Set(["$$props", "$$restProps", "$$slots"]);
/** They change nothing, and give the same result for the same values, so `$derived` can run them. */
const PURE_METHODS = new Set(
  "at concat endsWith every filter find findIndex flat flatMap includes indexOf join map max min padEnd padStart reduce replace replaceAll round slice some split startsWith toFixed toLowerCase toSorted toString toUpperCase trim".split(
    " ",
  ),
);
const PURE_NAMES = new Set(["Boolean", "Math", "Number", "String", "undefined"]);
const IMPURE = new Set([
  "AssignmentExpression",
  "AwaitExpression",
  "ImportExpression",
  "NewExpression",
  "TaggedTemplateExpression",
  // Nothing here says whether Svelte follows a field of a class.
  "ThisExpression",
  "UpdateExpression",
  "YieldExpression",
]);

/** `$state` in `$state(0)`, and `$state.raw` in `$state.raw([])`. */
function runeOf(call: AstNode | null | undefined, context: RuleContext): string | undefined {
  const target = unwrapExpression(call);
  if (target?.type !== "CallExpression") return undefined;
  const callee = unwrapExpression(target.callee);
  const part = getMemberPropertyName(callee);
  const root = part === undefined ? callee : unwrapExpression(callee?.object);
  const name = getIdentifierName(root);
  if (root?.type !== "Identifier" || name?.startsWith("$") !== true || findVariable(root, context) !== undefined) {
    return undefined;
  }
  return part === undefined ? name : `${name}.${part}`;
}

const STATE = new Set(["$state", "$state.raw"]);
const FOLLOWED = new Set(["$derived", "$derived.by", "$props"]);

/** Whether Svelte follows a variable. One that starts as nothing is often an element, which is measured and not followed. */
function isFollowed(node: AstNode, context: RuleContext): boolean {
  const defined = findVariable(node, context)?.defs?.[0]?.node;
  if (defined?.type !== "VariableDeclarator") return false;
  const rune = runeOf(defined.init, context);
  const first = unwrapExpression(unwrapExpression(defined.init)?.arguments?.[0]);
  const isEmpty = first === undefined || isUndefinedNode(first) || (first.type === "Literal" && first.value === null);
  return FOLLOWED.has(rune ?? "") || (STATE.has(rune ?? "") && !isEmpty);
}

/** `{ name: user.name }`, also as a branch: `$state` follows its parts, which a page can bind to, and `$derived` doesn't. */
function makesObject(value: AstNode | null | undefined): boolean {
  const made = unwrapExpression(value);
  if (made?.type === "ConditionalExpression") {
    return makesObject(isAstNode(made.consequent) ? made.consequent : undefined) || makesObject(made.alternate);
  }
  if (made?.type === "LogicalExpression") return makesObject(made.left) || makesObject(made.right);
  return made?.type === "ObjectExpression" || made?.type === "ArrayExpression";
}

function isInside(node: AstNode, whole: AstNode): boolean {
  let current: AstNode | null | undefined = node;
  while (current != null && current !== whole) current = current.parent;
  return current === whole;
}

/** Whether `$derived` could give this value: it is made only of what Svelte follows, and `own` is not part of it. */
function isDerivable(value: AstNode, own: AstNode, context: RuleContext): boolean {
  const isOutside = (node: AstNode): boolean => {
    if (IMPURE.has(node.type)) return true;
    if (node.type === "CallExpression") {
      const callee = unwrapExpression(node.callee);
      return callee?.type === "MemberExpression"
        ? !PURE_METHODS.has(getMemberPropertyName(callee) ?? "")
        : !PURE_NAMES.has(getIdentifierName(callee) ?? "");
    }
    // The name of a part or a type is no value.
    if (node.type !== "Identifier" || isPartName(node) || node.parent?.typeName === node) return false;
    const variable = findVariable(node, context);
    if (variable === undefined) return !PURE_NAMES.has(getIdentifierName(node) ?? "");
    if (variable === findVariable(own, context)) return true;
    // `item` in `items.filter((item) => item.isOpen)`.
    const definer = variable.defs?.[0]?.node;
    const isParameter = definer !== undefined && FUNCTION_TYPES.has(definer.type) && isInside(definer, value);
    return !isParameter && !isFollowed(node, context);
  };
  return !someNode([value], isOutside) && someNode([value], (node) => isFollowed(node, context));
}

/** `double = count * 2`, where an effect does nothing else. */
function onlySet(effect: AstNode): AstNode | undefined {
  const run = unwrapExpression(effect.arguments?.[0]);
  const body = run !== undefined && FUNCTION_TYPES.has(run.type) && isAstNode(run.body) ? run.body : undefined;
  const [only, ...more] = body?.type === "BlockStatement" ? getBlockStatements(body) : [body];
  const set = unwrapExpression(only?.type === "ExpressionStatement" ? only.expression : only);
  return more.length === 0 && set?.type === "AssignmentExpression" && set.operator === "=" ? set : undefined;
}

export const svelteRunes: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse Svelte 4 syntax in components (`export let`, `$:`, `$$props`), and an `$effect` that only copies a value into `$state`, which `$derived` gives without the extra render.",
    },
    messages: {
      legacyProp:
        "`export let {{name}}` is a prop in Svelte 4's syntax, which Svelte 5 deprecates and refuses in a component that uses a rune. Write `let { {{name}} } = $props()`.",
      legacyReactive:
        "`$:` is Svelte 4's syntax, which Svelte 5 deprecates and refuses in a component that uses a rune. Use `$derived` for a value, and `$effect` for something that reaches outside the component.",
      legacyProps:
        "`{{name}}` is Svelte 4's, and Svelte 5 refuses it in a component that uses a rune. Take what you need from `$props()`: `let { title, ...rest } = $props()`.",
      effectDerives:
        "This effect only copies into `{{name}}`, so the page renders once with the old value and again with the new one. Write `let {{name}} = $derived(…)`; code can still set it until what it comes from changes.",
    },
    schema: [],
  },
  create(context) {
    const hasRunes = RUNES_FILE.test(context.filename);
    const isComponent = COMPONENT.test(context.filename);

    return {
      ExportNamedDeclaration(node) {
        const { declaration } = node;
        if (!isComponent || declaration?.type !== "VariableDeclaration" || declaration.kind === "const") return;
        const names = (declaration.declarations ?? []).map(({ id }) => getIdentifierName(id) ?? "").join(", ");
        context.report({ node, messageId: "legacyProp", data: { name: names } });
      },
      LabeledStatement(node) {
        if (isComponent && node.parent?.type === "Program" && getIdentifierName(node.label) === "$") {
          context.report({ node, messageId: "legacyReactive" });
        }
      },
      Identifier(node) {
        const name = getIdentifierName(node) ?? "";
        if (isComponent && LEGACY_PROPS.has(name) && !isPartName(node) && findVariable(node, context) === undefined) {
          context.report({ node, messageId: "legacyProps", data: { name } });
        }
      },
      CallExpression(node) {
        const set = hasRunes && runeOf(node, context) === "$effect" ? onlySet(node) : undefined;
        const target = isAstNode(set?.left) ? unwrapExpression(set.left) : undefined;
        const made = target?.type === "Identifier" ? findVariable(target, context)?.defs?.[0]?.node : undefined;
        const rune = made?.type === "VariableDeclarator" ? runeOf(made.init, context) : undefined;
        if (target === undefined || !STATE.has(rune ?? "") || (rune === "$state" && makesObject(set?.right))) return;
        if (isAstNode(set?.right) && isDerivable(set.right, target, context)) {
          context.report({ node, messageId: "effectDerives", data: { name: getIdentifierName(target) ?? "" } });
        }
      },
    };
  },
};
