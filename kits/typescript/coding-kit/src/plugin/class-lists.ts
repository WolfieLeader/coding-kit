import {
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  isAstNode,
  resolveConstExpr,
  unwrapExpression,
  type AstNode,
  type RuleContext,
} from "./ast.ts";

export interface ClassToken {
  readonly raw: string;
  readonly variants: string;
  readonly utility: string;
  readonly node: AstNode;
}

const DEFAULT_CLASS_FUNCTIONS = new Set(["cn", "clsx", "cx", "cva", "twMerge", "twJoin"]);

/**
 * Split a Tailwind token into its leading variant prefix (`md:hover:`) and base utility (`bg-red-500`). The mark for
 * `!important` goes: `bg-red-500!`, and `!bg-red-500` in Tailwind 3.
 */
export function splitTailwindVariants(token: string): { readonly variants: string; readonly utility: string } {
  let depth = 0;
  let lastColon = -1;
  for (let i = 0; i < token.length; i += 1) {
    const ch = token[i];
    if (ch === "[" || ch === "(") depth += 1;
    else if ((ch === "]" || ch === ")") && depth > 0) depth -= 1;
    else if (ch === ":" && depth === 0) lastColon = i;
  }
  return { variants: token.slice(0, lastColon + 1), utility: token.slice(lastColon + 1).replace(/^!|!$/g, "") };
}

function pushTokens(text: string, node: AstNode, out: ClassToken[]): void {
  for (const raw of text.trim().split(/\s+/)) {
    if (raw.length === 0) continue;
    const { variants, utility } = splitTailwindVariants(raw);
    out.push({ raw, variants, utility, node });
  }
}

/** What a part of a class list stands for: itself, or what a const of this file holds for it. */
export type Follow = (node: AstNode | null | undefined) => readonly AstNode[];

const inPlace: Follow = (node) => {
  const value = unwrapExpression(node);
  return value === undefined ? [] : [value];
};

/** The value of a const. `sizes.lg` is one value of the object that `sizes` holds, and `sizes[size]` is any of them. */
export function valuesOf(node: unknown, context: RuleContext, depth = 6): readonly AstNode[] {
  const value = isAstNode(node) ? resolveConstExpr(node, context) : undefined;
  if (value === undefined || depth === 0) return [];
  if (value.type !== "MemberExpression") return [value];
  const key = getMemberPropertyName(value);
  return valuesOf(value.object, context, depth - 1)
    .flatMap((holder) => (holder.type === "ObjectExpression" ? (holder.properties ?? []) : []))
    .filter((prop) => key === undefined || getPropertyName(prop.key, prop.computed === true) === key)
    .flatMap((prop) => valuesOf(prop.value, context, depth - 1));
}

/** Follows a name to its const in this file, once for each const: every use of it holds the same classes. */
export function followConsts(context: RuleContext): Follow {
  const followed = new Set<AstNode>();
  return (node) => {
    const own = unwrapExpression(node);
    return valuesOf(own, context).filter((value) => {
      if (value === own) return true;
      const isNew = !followed.has(value);
      followed.add(value);
      return isNew;
    });
  };
}

/** Stands for a `${…}` between square brackets, as in `w-[${width}px]`. */
const HOLE = "…";
/** Whether a part of the class is known only when the code runs. `content-['…']` has the character and no hole. */
export const hasHole = ({ raw, node }: ClassToken): boolean =>
  raw.includes(HOLE) && node.type === "TemplateLiteral" && (node.expressions ?? []).length > 0;

/** Methods that give the classes of what they are called on. */
const KEEPS_CLASSES = new Set(["concat", "filter", "join", "trim"]);

/** The text of a template. A hole ends a class, except between brackets, where it is a part of one. */
function templateText(node: AstNode): string {
  return (node.quasis ?? []).reduce((text, { value }) => {
    const isInBrackets = text.lastIndexOf("[") > Math.max(text.lastIndexOf("]"), text.search(/\s\S*$/));
    return `${text}${isInBrackets ? HOLE : " "}${value.cooked ?? value.raw}`;
  }, "");
}

/** Extract static Tailwind class tokens from JSX attributes or `cn`/`clsx`/`cva` arguments. */
export function extractClassTokens(
  rawNode: AstNode | null | undefined,
  out: ClassToken[],
  follow: Follow = inPlace,
): void {
  for (const node of follow(rawNode)) extractFrom(node, out, follow);
}

function extractFrom(node: AstNode, out: ClassToken[], follow: Follow): void {
  const str = getStringValue(node);
  if (str !== undefined) {
    pushTokens(str, node, out);
    return;
  }

  if (node.type === "TemplateLiteral") {
    pushTokens(templateText(node), node, out);
    for (const expr of node.expressions ?? []) {
      extractClassTokens(expr, out, follow);
    }
    return;
  }

  if (node.type === "JSXExpressionContainer") {
    extractClassTokens(node.expression, out, follow);
    return;
  }

  if (node.type === "BinaryExpression" && node.operator === "+") {
    extractClassTokens(node.left, out, follow);
    extractClassTokens(node.right, out, follow);
    return;
  }

  if (node.type === "CallExpression") {
    const callee = unwrapExpression(node.callee);
    const method = getMemberPropertyName(callee) ?? "";
    if (!KEEPS_CLASSES.has(method)) return;
    extractClassTokens(callee?.object, out, follow);
    if (method === "concat") for (const part of node.arguments ?? []) extractClassTokens(part, out, follow);
    return;
  }

  if (node.type === "ConditionalExpression") {
    if (isAstNode(node.consequent)) extractClassTokens(node.consequent, out, follow);
    extractClassTokens(node.alternate, out, follow);
    return;
  }

  if (node.type === "LogicalExpression") {
    if (node.operator === "&&") {
      extractClassTokens(node.right, out, follow);
    } else {
      extractClassTokens(node.left, out, follow);
      extractClassTokens(node.right, out, follow);
    }
    return;
  }

  if (node.type === "ArrayExpression") {
    for (const element of node.elements ?? []) {
      if (element?.type === "SpreadElement") {
        extractClassTokens(element.argument, out, follow);
      } else {
        extractClassTokens(element, out, follow);
      }
    }
    return;
  }

  if (node.type === "ObjectExpression") {
    for (const prop of node.properties ?? []) {
      if (prop.type !== "Property") continue;
      const key = getPropertyName(prop.key, Boolean(prop.computed));
      if (key !== undefined) pushTokens(key, prop.key ?? prop, out);
    }
  }
}

function extractCvaConfigTokens(configNode: AstNode | undefined, out: ClassToken[], follow: Follow = inPlace): void {
  const valueOf = (node: unknown): AstNode | undefined => (isAstNode(node) ? follow(node)[0] : undefined);
  const config = valueOf(configNode);
  if (config?.type !== "ObjectExpression") return;
  const variantsProp = getObjectProperty(config, "variants");
  const variantsObj = valueOf(variantsProp?.value);
  if (variantsObj?.type === "ObjectExpression") {
    for (const group of variantsObj.properties ?? []) {
      if (group.type !== "Property") continue;
      const groupObj = valueOf(group.value);
      if (groupObj?.type !== "ObjectExpression") continue;
      for (const option of groupObj.properties ?? []) {
        if (option.type !== "Property") continue;
        if (isAstNode(option.value)) extractClassTokens(option.value, out, follow);
      }
    }
  }
  const compoundProp = getObjectProperty(config, "compoundVariants");
  const compoundArr = valueOf(compoundProp?.value);
  if (compoundArr?.type === "ArrayExpression") {
    for (const item of compoundArr.elements ?? []) {
      const obj = unwrapExpression(item);
      if (obj?.type !== "ObjectExpression") continue;
      for (const field of ["class", "className"]) {
        const p = getObjectProperty(obj, field);
        if (isAstNode(p?.value)) extractClassTokens(p.value, out, follow);
      }
    }
  }
}

/** The functions that take classes: those of the option `classFunctions`, or `cn`, `clsx` and the like. */
export function classFunctionNames(custom: readonly string[] = []): ReadonlySet<string> {
  return custom.length > 0 ? new Set(custom) : DEFAULT_CLASS_FUNCTIONS;
}

export function getClassListFunctionName(
  node: AstNode,
  names: ReadonlySet<string> = DEFAULT_CLASS_FUNCTIONS,
): string | undefined {
  const callee = unwrapExpression(node.callee);
  const name = callee?.type === "MemberExpression" ? getMemberPropertyName(callee) : getIdentifierName(callee);
  return name !== undefined && names.has(name) ? name : undefined;
}

export function collectCallClassTokens(callNode: AstNode, fnName: string, follow?: Follow): ClassToken[] {
  const tokens: ClassToken[] = [];
  const args = callNode.arguments ?? [];
  if (fnName === "cva") {
    extractClassTokens(args[0], tokens, follow);
    extractCvaConfigTokens(args[1], tokens, follow);
    return tokens;
  }
  for (const arg of args) {
    if (arg.type === "SpreadElement") {
      extractClassTokens(arg.argument, tokens, follow);
    } else {
      extractClassTokens(arg, tokens, follow);
    }
  }
  return tokens;
}

/** `className`, and a component's `contentClassName`, which goes to one of the elements in it. */
const CLASS_ATTRIBUTE = /^class(?:Name)?$|ClassName$/;

function getJsxAttributeName(node: AstNode): string | undefined {
  if (!isAstNode(node.name)) return undefined;
  if ((node.name.type === "JSXIdentifier" || node.name.type === "Identifier") && typeof node.name.name === "string") {
    return node.name.name;
  }
  return undefined;
}

export function collectJsxClassAttributeTokens(attrNode: AstNode, follow?: Follow): ClassToken[] {
  if (!CLASS_ATTRIBUTE.test(getJsxAttributeName(attrNode) ?? "")) return [];
  const valueNode = isAstNode(attrNode.value) ? attrNode.value : undefined;
  if (valueNode === undefined) return [];
  const tokens: ClassToken[] = [];
  extractClassTokens(valueNode, tokens, follow);
  return tokens;
}
