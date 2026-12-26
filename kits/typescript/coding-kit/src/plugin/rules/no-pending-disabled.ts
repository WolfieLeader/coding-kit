import {
  asNodeList,
  getIdentifierName,
  getMemberPropertyName,
  getRootIdentifierName,
  isAstNode,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

const ACTIVITY =
  "loading|sending|saving|verifying|checking|retrying|submitting|uploading|fetching|mutating|deleting|creating|removing|archiving|signing|refreshing";
// `saving`, `isPending`, `uploadPending`; and `isFetchingNextPage`, but not `isPendingApproval`, a state of the record.
const PENDING_NAME = new RegExp(`^(?:.*[a-z\\d])??(?:pending|busy|waiting|${ACTIVITY})$|^is(?:${ACTIVITY})[A-Z]`, "i");
const SET_READS = new Set(["has", "includes", "get"]);

function isPendingName(name: string | undefined): boolean {
  return name !== undefined && PENDING_NAME.test(name);
}

/** Whether the value is truthy while an action runs. `negated` is true under a `!`, where a pending name means "idle". */
function readsPending(expression: AstNode | null | undefined, negated = false): boolean {
  const node = unwrapExpression(expression);
  switch (node?.type) {
    case "UnaryExpression":
      return node.operator === "!" && readsPending(node.argument, !negated);
    case "LogicalExpression":
    case "BinaryExpression":
      return readsPending(node.left, negated) || readsPending(node.right, negated);
    case "ConditionalExpression":
      return [node.test, node.consequent, node.alternate].some(
        (part) => isAstNode(part) && readsPending(part, negated),
      );
    case "CallExpression": {
      const callee = unwrapExpression(node.callee);
      const readsSet = callee?.type === "MemberExpression" && SET_READS.has(getMemberPropertyName(callee) ?? "");
      return readsPending(readsSet ? callee.object : callee, negated);
    }
    case "MemberExpression":
      return node.computed === true
        ? readsPending(node.object, negated)
        : !negated && isPendingName(getMemberPropertyName(node));
    case "Identifier":
      return !negated && isPendingName(getIdentifierName(node));
    default:
      return false;
  }
}

/** The names under which an expression reads that an action runs: `save.isPending` gives `save`. */
function pendingSources(expression: AstNode | null | undefined): ReadonlySet<string> {
  const names = new Set<string>();
  walkAst(expression, (node) => {
    if (node.type !== "MemberExpression" && node.type !== "Identifier") return undefined;
    if (readsPending(node)) names.add(getRootIdentifierName(node) ?? "");
    return node.type !== "MemberExpression";
  });
  return names;
}

/**
 * Buttons that leave or step back, and never start the action they wait for: `onClick={() => setOpen(false)}`. After
 * such a word only the name of a part of the page may come: `closeAccount()` and `backupNow()` are actions.
 */
const LEAVES =
  /\b(?:(?:cancel|close|(?:go)?back|previous|dismiss|keep)(?:Dialog|Drawer|Edit|Editing|Editor|Form|Menu|Modal|Panel|Popover|Sheet)?\b|(?:on|set)[A-Z]\w*\(false\))/i;

function attribute(element: AstNode, name: string): AstNode | undefined {
  return (element.attributes ?? []).find((attr) => isAstNode(attr.name) && attr.name.name === name);
}

/** `onClick={() => setRows(rest)}`: changes what the page shows, and starts nothing that takes time. */
function onlySetsState(handler: AstNode | undefined): boolean {
  if (handler?.type !== "ArrowFunctionExpression" || !isAstNode(handler.body)) return false;
  const { body } = handler;
  const steps = body.type === "BlockStatement" ? asNodeList(body.body).map(({ expression }) => expression) : [body];
  return steps.every((step) => {
    const callee = isAstNode(step) && step.type === "CallExpression" ? unwrapExpression(step.callee) : undefined;
    return /^(?:set[A-Z]\w*|reset)$/.test(getMemberPropertyName(callee) ?? getIdentifierName(callee) ?? "");
  });
}

/** The names in the code that say something runs: `isSubmitting`, `isFetching`. */
function pendingNames(disabled: AstNode, context: RuleContext): string[] {
  return context.sourceCode.getText(disabled).match(/\w+/g)?.filter(isPendingName) ?? [];
}

/** The code of an attribute's value, `""` when it has none. */
function attributeText(element: AstNode, name: string, context: RuleContext): string {
  const value = attribute(element, name)?.value;
  return isAstNode(value) ? context.sourceCode.getText(value) : "";
}

/** Whether the button starts the action itself, so it holds the focus when `disabled` takes the focus away. */
function startsAction(element: AstNode, disabled: AstNode, context: RuleContext): boolean {
  const submits = attributeText(element, "type", context).includes("submit");
  const onClick = attributeText(element, "onClick", context);
  if (!submits && (onClick === "" || LEAVES.test(onClick))) return false;
  if (!submits) {
    const handler = attribute(element, "onClick")?.value;
    const names = pendingNames(disabled, context);
    // `setCursor(next)` does start the load that `isFetching` tells of.
    const loads = names.some((name) => /(?:fetching|loading)/i.test(name));
    if (!loads && isAstNode(handler) && onlySetsState(unwrapExpression(handler.expression))) return false;
    // The form's submit button started that, and no other button of the form.
    if (!/submit/i.test(onClick) && names.every((name) => /submitting$/i.test(name))) return false;
  }
  const label = isAstNode(element.parent) ? context.sourceCode.getText(element.parent) : "";
  if (!submits && /<(?:Alert)?Dialog(?:Close|Cancel)\b|>\s*(?:<Trans>\s*)?(?:Cancel|Back|Close|Keep)\b/.test(label))
    return false;
  // `loading` says which action this button starts; `disabled` may wait for another one.
  const loading = attribute(element, "loading")?.value;
  if (!isAstNode(loading) || loading.type !== "JSXExpressionContainer") return true;
  const own = pendingSources(loading.expression);
  return own.size === 0 || [...pendingSources(disabled)].some((name) => own.has(name));
}

/** Whether an element of this name lies inside, or around, another one. */
function isInside(element: AstNode, name: RegExp): boolean {
  for (let cur = element.parent?.parent; cur !== null && cur !== undefined; cur = cur.parent) {
    if (cur.type === "JSXElement" && name.test(getJsxName(cur.openingElement))) return true;
  }
  return false;
}

function holdsButton(fieldset: AstNode | null | undefined): boolean {
  let holds = false;
  walkAst(fieldset, (node) => {
    if (node.type === "JSXOpeningElement") holds ||= /button$/i.test(getJsxName(node));
    return !holds;
  });
  return holds;
}

function getJsxName(element: AstNode | null | undefined): string {
  const name = element?.name;
  return isAstNode(name) && typeof name.name === "string" ? name.name : "";
}

export const noPendingDisabled: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse `disabled` tied to a running action on the element that has the focus when it starts: the button that starts it, a text input whose Enter submits the form, or the fieldset around them. The browser drops the focus, and Escape and Tab stop working.",
    },
    messages: {
      pendingDisabled:
        "This element has the focus when the action starts, and `disabled` drops the focus, so Escape and Tab stop working in a dialog. Use `aria-disabled` / `aria-busy` with a guarded handler, or `readOnly` on an input.",
    },
    schema: [],
  },
  create(context) {
    return {
      JSXAttribute(node: AstNode) {
        const attrName = isAstNode(node.name) ? node.name : undefined;
        const attrValue = isAstNode(node.value) ? node.value : undefined;
        if (attrName?.type !== "JSXIdentifier" || attrName.name !== "disabled") return;
        if (attrValue?.type !== "JSXExpressionContainer" || !readsPending(attrValue.expression)) return;
        const element = node.parent;
        const disabled = unwrapExpression(attrValue.expression);
        if (element?.type !== "JSXOpeningElement" || disabled === undefined) return;
        const name = getJsxName(element);
        const hasFocus =
          name === "fieldset"
            ? holdsButton(element.parent)
            : /button$/i.test(name)
              ? startsAction(element, disabled, context)
              : /^(?:text)?(?:input|field)$/i.test(name) && isInside(element, /^form$/);
        if (hasFocus) context.report({ node, messageId: "pendingDisabled" });
      },
    };
  },
};
