import {
  FUNCTION_TYPES,
  getDynamicImportOrRequireSource,
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  getStringValue,
  importedName,
  isAstNode,
  onlyReturnedValue,
  resolveConstExpr,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { attributeOf, createComponentTracker, hasSpreadProps, isPropOn, type Component } from "../jsx-components.ts";
import { declaredType, resolveType } from "../origin.ts";

// Facts below are checked against react-native 0.89.1 and @react-native/virtualized-lists 0.89.1;
// atlases/typescript/expo-react-native.md has the sources.

const REACT_NATIVE = "react-native";
/** They draw a view of the phone around their children. */
const VIEWS = new Set([
  "ImageBackground",
  "KeyboardAvoidingView",
  "Modal",
  "Pressable",
  "SafeAreaView",
  "ScrollView",
  "TouchableHighlight",
  "TouchableOpacity",
  "TouchableWithoutFeedback",
  "View",
]);
const VIEW_PACKAGES = new Set([
  REACT_NATIVE,
  "react-native-gesture-handler",
  "react-native-reanimated",
  "react-native-safe-area-context",
]);
const LISTS = new Set(["FlashList", "FlatList", "LegendList", "SectionList", "VirtualizedList"]);
const LIST_PACKAGES =
  /^(?:react-native(?:-gesture-handler|-reanimated)?$|@shopify\/flash-list$|@legendapp\/list(?:$|\/))/;

const TEXT_METHODS =
  /^(?:join|padEnd|padStart|toFixed|toISOString|toLocale\w*String|toLowerCase|toString|toUpperCase|trim)$/;
const TEXT_TYPES = new Set(["TSNumberKeyword", "TSStringKeyword", "TSTemplateLiteralType"]);
/** React shows none of them. */
const EMPTY_TYPES = new Set(["TSBooleanKeyword", "TSNullKeyword", "TSUndefinedKeyword"]);

/** The interface that JavaScript had to native code before the New Architecture. */
const LEGACY_BRIDGE = new Set(["NativeEventEmitter", "NativeModules", "requireNativeComponent"]);
const NATIVE_MODULES = {
  expo: '`requireNativeModule("Name")` from `expo`',
  nitro: '`NitroModules.createHybridObject<Name>("Name")` from `react-native-nitro-modules`',
  turbo: '`TurboModuleRegistry.getEnforcing<Spec>("Name")` in a `Native*.ts` spec',
} as const;

interface ReactNativeFootgunsOptions {
  readonly nativeModules?: keyof typeof NATIVE_MODULES;
}

/** `string`, `number`, `"small" | "large"` and `string | undefined`, also behind a name of this file. */
function isTextType(named: AstNode | undefined, context: RuleContext, depth = 0): boolean {
  const type = resolveType(named, context);
  // `type Label = Label | string` leads back to itself.
  if (type === undefined || depth > 8) return false;
  if (type.type === "TSLiteralType") {
    const value = type.literal?.value;
    return typeof value === "number" || (typeof value === "string" && value !== "");
  }
  if (type.type !== "TSUnionType") return TEXT_TYPES.has(type.type);
  const isEmpty = ({ type: kind, literal }: AstNode): boolean =>
    EMPTY_TYPES.has(kind) || typeof literal?.value === "boolean";
  const parts = (type.types ?? []).filter((part) => !isEmpty(part));
  return parts.length > 0 && parts.every((part) => isTextType(part, context, depth + 1));
}

/** Whether React shows this child as text, as far as the file shows. */
function isText(child: AstNode | null | undefined, context: RuleContext): boolean {
  const value = resolveConstExpr(child, context);
  if (value === undefined) return false;
  const isSome = (...parts: readonly unknown[]): boolean =>
    parts.some((part) => isAstNode(part) && isText(part, context));
  switch (value.type) {
    case "Literal":
      return typeof value.value === "number" || (typeof value.value === "string" && value.value !== "");
    case "TemplateLiteral":
      return getStringValue(value) !== "";
    case "BinaryExpression":
      return value.operator === "+" ? isSome(value.left, value.right) : /^[-*/%]$/.test(value.operator ?? "");
    case "ConditionalExpression":
      return isSome(value.consequent, value.alternate);
    case "LogicalExpression":
      return value.operator === "&&" ? isSome(value.right) : isSome(value.left, value.right);
    case "CallExpression": {
      const callee = unwrapExpression(value.callee);
      return getIdentifierName(callee) === "String" || TEXT_METHODS.test(getMemberPropertyName(callee) ?? "");
    }
    case "MemberExpression":
      return getMemberPropertyName(value) === "length" || isTextType(declaredType(value, context), context);
    case "Identifier":
      return isTextType(declaredType(value, context), context);
    default:
      // `<Pressable>{({ pressed }) => …}</Pressable>`.
      return FUNCTION_TYPES.has(value.type) && isSome(onlyReturnedValue(value));
  }
}

/** What React makes of the text between two tags: lines lose the space around them, and an empty one is gone. */
function showsText(text: string): boolean {
  return !/[\r\n]/.test(text) || /[^ \t\r\n]/.test(text);
}

/** The children of an element that are text, also those in a fragment. */
function textChildren(
  element: AstNode,
  context: RuleContext,
  isFragment: (child: AstNode) => boolean,
): readonly AstNode[] {
  return (element.children ?? []).flatMap((child) => {
    if (isFragment(child)) return textChildren(child, context, isFragment);
    if (child.type === "JSXText") return showsText(String(child.value)) ? [child] : [];
    return child.type === "JSXExpressionContainer" && isText(child.expression, context) ? [child] : [];
  });
}

const isList = ({ from, name }: Component): boolean => LISTS.has(name) && LIST_PACKAGES.test(from);

export const reactNativeFootguns: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse React Native code that shows nothing, crashes or runs slowly on the phone: text outside `<Text>`, a virtualized list in a `ScrollView` of the same direction, and, once `nativeModules` names a module system, the legacy bridge.",
    },
    messages: {
      bareText:
        "React Native shows text only inside `<Text>`. In a `<{{view}}>` it is missing on the New Architecture, and crashes the app on the old one. Wrap it in `<Text>`; a stray `;` or space counts as text too.",
      nestedList:
        "A `<{{list}}>` in a `<ScrollView>` of the same direction has no end that it can see, so it can draw every row at once. Put what is above it in `ListHeaderComponent` and what is below in `ListFooterComponent`, and drop the `ScrollView`.",
      legacyBridge:
        "`{{name}}` is the legacy bridge: untyped, and `undefined` until the call fails when the native side is missing. This package uses {{use}}.",
    },
    schema: [
      {
        type: "object",
        properties: { nativeModules: { enum: Object.keys(NATIVE_MODULES) } },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const { nativeModules } = (context.options?.[0] ?? {}) as ReactNativeFootgunsOptions;
    const components = createComponentTracker();

    const reportBridge = (node: AstNode, name: string | undefined): void => {
      if (nativeModules === undefined || name === undefined || !LEGACY_BRIDGE.has(name)) return;
      context.report({ node, messageId: "legacyBridge", data: { name, use: NATIVE_MODULES[nativeModules] } });
    };

    /** `<>`, `<Fragment key={id}>` and `<React.Fragment>`. */
    const isFragment = (node: AstNode): boolean => {
      const component = node.type === "JSXElement" ? components.of(node) : undefined;
      return node.type === "JSXFragment" || (component?.from === "react" && component.name === "Fragment");
    };

    /** The `ScrollView` around a list that scrolls the same way, unless another list, a modal or a prop comes first. */
    const isInScrollView = (list: AstNode, isHorizontal: boolean): boolean => {
      for (let { parent } = list; parent != null && parent.type !== "JSXAttribute"; { parent } = parent) {
        const component = parent.type === "JSXElement" ? components.of(parent) : undefined;
        if (component === undefined) continue;
        // `Modal` resets the context that React Native's own warning asks for.
        if (isList(component) || (component.from === REACT_NATIVE && component.name === "Modal")) return false;
        if (component.name !== "ScrollView" || !VIEW_PACKAGES.has(component.from)) continue;
        return !hasSpreadProps(parent) && isPropOn(parent, "horizontal", context) === isHorizontal;
      }
      return false;
    };

    return {
      ImportDeclaration(node) {
        components.onImportDeclaration(node);
        if (node.importKind === "type" || getStringValue(node.source) !== REACT_NATIVE) return;
        for (const specifier of node.specifiers ?? []) {
          if (specifier.importKind !== "type") reportBridge(specifier, getIdentifierName(specifier.imported));
        }
      },
      VariableDeclarator(node) {
        if (node.id?.type !== "ObjectPattern" || getDynamicImportOrRequireSource(node.init) !== REACT_NATIVE) return;
        for (const property of node.id.properties ?? []) {
          reportBridge(property, getPropertyName(property.key, property.computed));
        }
      },
      MemberExpression(node) {
        const name = getMemberPropertyName(node);
        if (nativeModules === undefined || name === undefined || !LEGACY_BRIDGE.has(name)) return;
        const imported = importedName(node, context);
        // `RN.NativeModules` after `import * as RN`. A named import is reported where it stands.
        if (imported?.from === REACT_NATIVE && imported.name === name) reportBridge(node, name);
      },
      JSXElement(node) {
        const component = components.of(node);
        if (component === undefined) return;
        if (VIEWS.has(component.name) && VIEW_PACKAGES.has(component.from)) {
          for (const child of textChildren(node, context, isFragment)) {
            context.report({ node: child, messageId: "bareText", data: { view: component.name } });
          }
        }
        if (!isList(component) || hasSpreadProps(node)) return;
        const isHorizontal = isPropOn(node, "horizontal", context);
        const scrolls = attributeOf(node, "scrollEnabled") === undefined || isPropOn(node, "scrollEnabled", context);
        if (isHorizontal === undefined || scrolls !== true || !isInScrollView(node, isHorizontal)) return;
        context.report({
          node: node.openingElement ?? node,
          messageId: "nestedList",
          data: { list: component.name },
        });
      },
    };
  },
};
