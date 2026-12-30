import {
  getIdentifierName,
  getStringValue,
  isAstNode,
  resolveStaticBoolean,
  unwrapExpression,
  type AstNode,
  type RuleContext,
} from "./ast.ts";

/** Where a component comes from, and what it is called there. */
export interface Component {
  readonly from: string;
  /** `View`, also for `Animated.View`, `RN.View` and `RN.Animated.View`; `default` for a default import. */
  readonly name: string;
}

export interface ComponentTracker {
  readonly onImportDeclaration: (node: AstNode) => void;
  /** The component that an element draws, when this file imports it. */
  readonly of: (element: AstNode) => Component | undefined;
}

/** Reads which imported component `<Box>` is after `import { View as Box } from "react-native"`. */
export function createComponentTracker(): ComponentTracker {
  const imports = new Map<string, Component>();
  return {
    onImportDeclaration({ source, specifiers }) {
      const from = getStringValue(source);
      if (from === undefined) return;
      for (const { local, imported } of specifiers ?? []) {
        const name = getIdentifierName(local);
        if (name !== undefined) imports.set(name, { from, name: getIdentifierName(imported) ?? "default" });
      }
    },
    of({ openingElement }) {
      const tag = isAstNode(openingElement?.name) ? openingElement.name : undefined;
      if (typeof tag?.name === "string") return imports.get(tag.name);
      let root = tag?.object;
      while (root?.type === "JSXMemberExpression") root = root.object;
      const owner = typeof root?.name === "string" ? imports.get(root.name) : undefined;
      const part = tag?.property?.name;
      return owner === undefined || typeof part !== "string" ? undefined : { from: owner.from, name: part };
    },
  };
}

/** The last attribute of this name, which is the one that counts. */
export function attributeOf(element: AstNode, name: string): AstNode | undefined {
  return element.openingElement?.attributes?.findLast((attr) => isAstNode(attr.name) && attr.name.name === name);
}

/** Whether an element takes props that this file may not show: `<FlatList {...props} />`. */
export function hasSpreadProps(element: AstNode): boolean {
  return element.openingElement?.attributes?.some(({ type }) => type === "JSXSpreadAttribute") === true;
}

/** What an attribute holds: `uri` in `source={uri}`. An attribute that stands alone has no value, and means `true`. */
export function attributeValue(attribute: AstNode | undefined): AstNode | undefined {
  const value = isAstNode(attribute?.value) ? attribute.value : undefined;
  return value?.type === "JSXExpressionContainer" ? unwrapExpression(value.expression) : value;
}

/** Whether a yes-or-no prop is on: `false` when it is missing, `undefined` when the file doesn't show it. */
export function isPropOn(element: AstNode, name: string, context: RuleContext): boolean | undefined {
  const attribute = attributeOf(element, name);
  if (attribute === undefined) return false;
  return isAstNode(attribute.value) ? resolveStaticBoolean(attributeValue(attribute), context) : true;
}
