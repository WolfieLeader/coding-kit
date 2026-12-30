import {
  bindingOf,
  calledFunction,
  findVariable,
  functionOf,
  FUNCTION_TYPES,
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  getStringValue,
  isAstNode,
  isTransparentWrapper,
  nameOf,
  onlyReturnedValue,
  resolveConstExpr,
  someNode,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { allowedInFile, fileExceptionsSchema, type FileException } from "../file-exceptions.ts";

interface NoInlineStylesOptions {
  readonly allowCustomProperties?: boolean;
  /** Whether a component may put the `style` that it got on an element: `"own"` asks it to name the prop. */
  readonly allowForwarded?: boolean | "own";
  readonly allowKeys?: readonly string[];
  readonly allow?: readonly FileException<"key">[];
}

/** Whether a style may set this property. */
type Allows = (key: string) => boolean;

interface Policy {
  readonly allows: Allows;
  /** `"own"`: the `style` of `({ style })`, and not `props.style`, which reads like any other object's. */
  readonly forwards: boolean | "own";
}

/** Their callback gets an item of a list, and no component's props. */
const LIST_METHODS = new Set(["flatMap", "forEach", "map"]);

function isListCallback(fn: AstNode): boolean {
  const callee = fn.parent?.type === "CallExpression" ? unwrapExpression(fn.parent.callee) : undefined;
  return LIST_METHODS.has(getMemberPropertyName(callee) ?? "");
}

/** The part of an object that a pattern gives a name: `style` for `{ style: rootStyle = {} }`, and `...` for the rest. */
function partNamed(name: AstNode, declaration: AstNode): string | undefined {
  const part = name.parent?.type === "AssignmentPattern" ? name.parent.parent : name.parent;
  const pattern = part?.parent;
  const holder = pattern?.parent?.type === "AssignmentPattern" ? pattern.parent.parent : pattern?.parent;
  if (pattern?.type !== "ObjectPattern" || holder !== declaration) return undefined;
  return part?.type === "RestElement" ? "..." : getPropertyName(part?.key, part?.computed === true);
}

/** The name of a function, also in `memo(forwardRef(…))`. */
function functionName(fn: AstNode): string {
  let outer = fn;
  while (outer.parent?.type === "CallExpression") outer = outer.parent;
  return getIdentifierName(fn.id) ?? getIdentifierName(bindingOf(outer)) ?? "";
}

const isComponent = (fn: AstNode): boolean => /^[A-Z]/.test(functionName(fn));

/** `row({ style })` is called like any function, so its `style` was in no `style` prop. One without a name may be a component. */
const isPlainFunction = (fn: AstNode): boolean => /^[a-z]/.test(functionName(fn));

/** Whether a parameter holds what a component got: `props`, the first one of `Card`, and the `rest` of either. */
function isPropsParam(name: AstNode, fn: AstNode): boolean {
  if (!FUNCTION_TYPES.has(fn.type) || isListCallback(fn)) return false;
  const part = partNamed(name, fn);
  if (part !== undefined) return part === "...";
  return name.name === "props" || ([name, name.parent].includes(fn.params?.[0]) && isComponent(fn));
}

/** Whether a value is what a component got: a parameter, `this.props`, or what this file makes of one. */
function isProps(node: AstNode | null | undefined, context: RuleContext, depth = 6): boolean {
  const value = unwrapExpression(node);
  if (value === undefined || depth === 0) return false;
  if (value.type === "MemberExpression") {
    return value.object?.type === "ThisExpression" && getMemberPropertyName(value) === "props";
  }
  // Solid: `mergeProps({ gap: 1 }, props)` fills in what `props` leaves out.
  if (value.type === "CallExpression" && nameOf(value.callee) === "mergeProps") {
    return isProps(value.arguments?.at(-1), context, depth - 1);
  }
  if (value.type !== "Identifier") return false;
  const { name, node: declaration } = findVariable(value, context)?.defs?.[0] ?? {};
  if (name === undefined || declaration === undefined) return value.name === "props";
  if (declaration.type !== "VariableDeclarator") return isPropsParam(name, declaration);
  const init = unwrapExpression(declaration.init);
  if (declaration.id === name || partNamed(name, declaration) === "...") return isProps(init, context, depth - 1);
  // Solid: `const [local, others] = splitProps(props, ["style"])`.
  const isSplit = declaration.id?.type === "ArrayPattern" && nameOf(init?.callee) === "splitProps";
  return isSplit && isProps(init?.arguments?.[0], context, depth - 1);
}

/** The `style` that a component got: `props.style`, and the `style` or `rootStyle` of `({ style: rootStyle })`. */
function isForwardedStyle(node: AstNode, context: RuleContext): boolean {
  if (node.type === "MemberExpression") {
    return getMemberPropertyName(node) === "style" && isProps(node.object, context);
  }
  if (node.type !== "Identifier") return false;
  const { name, node: declaration } = findVariable(node, context)?.defs?.[0] ?? {};
  if (name === undefined || declaration === undefined) return node.name === "style";
  const part = partNamed(name, declaration);
  if (declaration.type === "VariableDeclarator") return part === "style" && isProps(declaration.init, context);
  if (!FUNCTION_TYPES.has(declaration.type) || isListCallback(declaration) || isPlainFunction(declaration))
    return false;
  const isWhole = declaration.params?.some((param) => param === name || param === name.parent) === true;
  return (isWhole ? name.name : part) === "style";
}

/** The name of a key, or how it starts when that is `--`: `--${name}` and `"--" + name` are custom properties. */
function keyName(key: AstNode | null | undefined, isComputed: boolean): string | undefined {
  const name = getPropertyName(key, isComputed);
  if (name !== undefined) return name;
  let start = unwrapExpression(key);
  while (start?.type === "BinaryExpression") start = unwrapExpression(start.left);
  const text = start?.type === "TemplateLiteral" ? start.quasis?.[0]?.value.raw : getStringValue(start);
  return text?.startsWith("--") === true ? text : undefined;
}

/** Functions that write to their first argument: `Object.assign(vars, position)` and `Reflect.set(vars, "width", 1)`. */
const WRITES_TO_FIRST = /^(?:assign|defineProperty|defineProperties|set)$/;

/** Whether `vars` in this member access gets a value: `vars.width = 1`, `vars.width++` and `({ width: vars.width } = size)`. */
function isWriteTarget(member: AstNode): boolean {
  const { parent } = member;
  switch (parent?.type) {
    case "AssignmentExpression":
    case "ForInStatement":
    case "ForOfStatement":
      return parent.left === member;
    case "UpdateExpression":
    case "ArrayPattern":
    case "RestElement":
      return true;
    case "AssignmentPattern":
      return parent.left === member;
    case "Property":
      return parent.parent?.type === "ObjectPattern";
    default:
      return false;
  }
}

/** Whether a call writes to `value`: one of `Object` or `Reflect` that takes it first. */
function writesTo(call: AstNode, value: AstNode): boolean {
  const callee = unwrapExpression(call.callee);
  const isBuiltIn = /^(?:Object|Reflect)$/.test(getIdentifierName(callee?.object) ?? "");
  return (
    isBuiltIn &&
    WRITES_TO_FIRST.test(getMemberPropertyName(callee) ?? "") &&
    someNode([call.arguments?.[0]], (node) => node === value)
  );
}

/** `isOn ? vars : other` and `fallback ?? vars` may be `vars`. What a choice only asks for goes no further. */
function mayBe(choice: AstNode, value: AstNode): boolean {
  if (choice.type === "ConditionalExpression") return choice.test !== value;
  return choice.type === "LogicalExpression" && (choice.operator !== "&&" || choice.right === value);
}

/** What a value is given to, past any cast or choice: the member access in `(vars as any)[key] = 1`. */
function givenTo(value: AstNode): AstNode | undefined {
  let from = value;
  let { parent } = value;
  while (isAstNode(parent) && (isTransparentWrapper(parent) || mayBe(parent, from))) {
    from = parent;
    ({ parent } = parent);
  }
  return parent ?? undefined;
}

/** The name that a value gets: `ref` in `const ref = vars as Style` and in `ref = vars`. */
function nameGiven(value: AstNode): AstNode | undefined {
  const holder = givenTo(value);
  if (holder?.type === "VariableDeclarator") return holder.id ?? undefined;
  return holder?.type === "AssignmentExpression" && isAstNode(holder.left) ? holder.left : undefined;
}

/** Whether something else may get into the object that `name` holds, by this name or by another that it gets. */
function isWritten(
  name: AstNode | undefined,
  allows: Allows,
  context: RuleContext,
  seen = new Set<unknown>(),
): boolean {
  const variable = name === undefined ? undefined : findVariable(name, context);
  if (variable === undefined || seen.has(variable)) return false;
  seen.add(variable);
  return variable.references.some(({ identifier }) => {
    const user = givenTo(identifier);
    if (user?.type === "MemberExpression" && isWriteTarget(user)) {
      return !allows(keyName(user.property, user.computed === true) ?? "");
    }
    return (
      (user?.type === "CallExpression" && writesTo(user, identifier)) ||
      isWritten(nameGiven(identifier), allows, context, seen)
    );
  });
}

function isNothing(node: AstNode): boolean {
  return (node.type === "Literal" && node.value === null) || getIdentifierName(node) === "undefined";
}

/** Whether a style that is made elsewhere in this file, in a const or a function, sets only what it may. */
function isAllowedStyle(raw: unknown, policy: Policy, context: RuleContext, depth = 8): boolean {
  const node = isAstNode(raw) ? unwrapExpression(raw) : undefined;
  if (node === undefined || depth === 0) return false;
  if (isNothing(node)) return true;
  if (isForwardedStyle(node, context)) return policy.forwards === "own" ? node.type === "Identifier" : policy.forwards;
  const { allows } = policy;
  const inside = (part: unknown): boolean => isAllowedStyle(part, policy, context, depth - 1);
  switch (node.type) {
    case "ConditionalExpression":
      return inside(node.consequent) && inside(node.alternate);
    case "LogicalExpression":
      return (node.operator === "&&" || inside(node.left)) && inside(node.right);
    case "ObjectExpression":
      return (node.properties ?? []).every((prop) =>
        prop.type === "SpreadElement" ? inside(prop.argument) : allows(keyName(prop.key, prop.computed === true) ?? ""),
      );
    case "CallExpression": {
      const isMemo = nameOf(node.callee) === "useMemo";
      const fn = isMemo ? functionOf(node.arguments?.[0], context) : calledFunction(node, context);
      return fn !== undefined && inside(onlyReturnedValue(fn));
    }
    case "Identifier": {
      const value = resolveConstExpr(node, context);
      return value !== undefined && value !== node && !isWritten(nameGiven(value), allows, context) && inside(value);
    }
    default:
      return false;
  }
}

type Report = (
  node: AstNode,
  messageId: "dynamicStyle" | "forwardedStyle" | "inlineStyle",
  data?: Record<string, string>,
) => void;

function inspectStyleExpr(raw: unknown, policy: Policy, context: RuleContext, report: Report): void {
  const node = isAstNode(raw) ? unwrapExpression(raw) : undefined;
  if (node === undefined) return;
  const inspect = (part: unknown): void => {
    inspectStyleExpr(part, policy, context, report);
  };
  switch (node.type) {
    case "JSXExpressionContainer": {
      inspect(node.expression);
      return;
    }
    case "ConditionalExpression": {
      inspect(node.consequent);
      inspect(node.alternate);
      return;
    }
    case "LogicalExpression": {
      if (node.operator !== "&&") inspect(node.left);
      inspect(node.right);
      return;
    }
    case "ObjectExpression": {
      for (const prop of node.properties ?? []) {
        if (prop.type === "SpreadElement") {
          inspect(prop.argument);
          continue;
        }
        const key = keyName(prop.key, prop.computed === true);
        if (key === undefined) report(prop, "dynamicStyle");
        else if (!policy.allows(key)) report(prop, "inlineStyle", { key });
      }
      return;
    }
    default: {
      if (isAllowedStyle(node, policy, context)) return;
      const isForwarded = policy.forwards !== true && isAllowedStyle(node, { ...policy, forwards: true }, context);
      report(node, isForwarded ? "forwardedStyle" : "dynamicStyle");
    }
  }
}

export const noInlineStyles: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow non-custom-property inline JSX `style` keys so styling stays in design-system classes and CSS custom properties (`--*`).",
    },
    messages: {
      inlineStyle:
        "Avoid inline JSX style property `{{key}}`; use design-system classes or pass a CSS custom property (`--*`).",
      dynamicStyle:
        "Avoid opaque dynamic `style` objects that hide inline CSS properties; pass literal `--*` CSS custom properties, in place or in a `const` of this file, or forward the component's `style` prop.",
      forwardedStyle:
        "This puts a `style` that the component got on an element, so its callers can set any CSS, whatever type the prop has. Take a `className` or a variant, or set a `--*` custom property from a prop of its own.",
    },
    schema: [
      {
        type: "object",
        properties: {
          allowCustomProperties: { type: "boolean" },
          allowForwarded: { enum: [true, false, "own"] },
          allowKeys: { type: "array", items: { type: "string" } },
          allow: fileExceptionsSchema("key"),
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options?.[0] ?? {}) as NoInlineStylesOptions;
    const allowCustomProps = options.allowCustomProperties !== false;
    const allowKeys = new Set([...(options.allowKeys ?? []), ...allowedInFile(context, options.allow, "key")]);
    const policy: Policy = {
      allows: (key) => (allowCustomProps && key.startsWith("--")) || allowKeys.has(key),
      forwards: options.allowForwarded ?? true,
    };

    return {
      JSXAttribute(node) {
        const attrName =
          isAstNode(node.name) &&
          (node.name.type === "JSXIdentifier" || node.name.type === "Identifier") &&
          typeof node.name.name === "string"
            ? node.name.name
            : undefined;
        if (attrName !== "style") return;
        inspectStyleExpr(node.value, policy, context, (target, messageId, data) => {
          context.report({ node: target, messageId, ...(data !== undefined && { data }) });
        });
      },
    };
  },
};
