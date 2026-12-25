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

/** What a part of a class list stands for: itself, or the value of its const. */
export type Follow = (node: AstNode | null | undefined) => AstNode | undefined;

/** Follows a name to its const in this file, once for each const: every use of it holds the same classes. */
export function followConsts(context: RuleContext): Follow {
  const followed = new Set<AstNode>();
  return (node) => {
    const value = resolveConstExpr(node, context);
    if (value === undefined || value === unwrapExpression(node)) return value;
    if (followed.has(value)) return undefined;
    followed.add(value);
    return value;
  };
}

/** Extract static Tailwind class tokens from JSX attributes or `cn`/`clsx`/`cva` arguments. */
export function extractClassTokens(
  rawNode: AstNode | null | undefined,
  out: ClassToken[],
  follow: Follow = unwrapExpression,
): void {
  const node = follow(rawNode);
  if (node === undefined) return;

  const str = getStringValue(node);
  if (str !== undefined) {
    pushTokens(str, node, out);
    return;
  }

  if (node.type === "TemplateLiteral") {
    for (const quasi of node.quasis ?? []) {
      const cooked = quasi.value.cooked ?? quasi.value.raw;
      if (cooked.length > 0) pushTokens(cooked, node, out);
    }
    for (const expr of node.expressions ?? []) {
      extractClassTokens(expr, out, follow);
    }
    return;
  }

  if (node.type === "JSXExpressionContainer") {
    extractClassTokens(node.expression, out, follow);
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

function extractCvaConfigTokens(configNode: AstNode | undefined, out: ClassToken[], follow?: Follow): void {
  const config = unwrapExpression(configNode);
  if (config?.type !== "ObjectExpression") return;
  const variantsProp = getObjectProperty(config, "variants");
  const variantsObj = isAstNode(variantsProp?.value) ? unwrapExpression(variantsProp.value) : undefined;
  if (variantsObj?.type === "ObjectExpression") {
    for (const group of variantsObj.properties ?? []) {
      if (group.type !== "Property") continue;
      const groupObj = isAstNode(group.value) ? unwrapExpression(group.value) : undefined;
      if (groupObj?.type !== "ObjectExpression") continue;
      for (const option of groupObj.properties ?? []) {
        if (option.type !== "Property") continue;
        if (isAstNode(option.value)) extractClassTokens(option.value, out, follow);
      }
    }
  }
  const compoundProp = getObjectProperty(config, "compoundVariants");
  const compoundArr = isAstNode(compoundProp?.value) ? unwrapExpression(compoundProp.value) : undefined;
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

export function getClassListFunctionName(node: AstNode, customFunctions?: readonly string[]): string | undefined {
  const allowed =
    customFunctions !== undefined && customFunctions.length > 0 ? new Set(customFunctions) : DEFAULT_CLASS_FUNCTIONS;
  const callee = unwrapExpression(node.callee);
  const name = callee?.type === "MemberExpression" ? getMemberPropertyName(callee) : getIdentifierName(callee);
  return name !== undefined && allowed.has(name) ? name : undefined;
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

function getJsxAttributeName(node: AstNode): string | undefined {
  if (!isAstNode(node.name)) return undefined;
  if ((node.name.type === "JSXIdentifier" || node.name.type === "Identifier") && typeof node.name.name === "string") {
    return node.name.name;
  }
  return undefined;
}

export function collectJsxClassAttributeTokens(attrNode: AstNode, follow?: Follow): ClassToken[] {
  const attrName = getJsxAttributeName(attrNode);
  if (attrName !== "className" && attrName !== "class") return [];
  const valueNode = isAstNode(attrNode.value) ? attrNode.value : undefined;
  if (valueNode === undefined) return [];
  const tokens: ClassToken[] = [];
  extractClassTokens(valueNode, tokens, follow);
  return tokens;
}
