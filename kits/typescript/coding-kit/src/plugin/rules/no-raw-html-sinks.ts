import {
  closest,
  findVariable,
  getIdentifierName,
  functionOf,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  importedName,
  isAstNode,
  resolveAllStaticStringValues,
  resolveConstExpr,
  returnedValues,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { nuxtName } from "../nuxt.ts";

// Properties whose setter parses the value as HTML into the page.
const HTML_PROPERTIES = new Set(["innerHTML", "outerHTML", "srcdoc"]);
// Methods that parse an argument as HTML, and which argument it is. `setHTML` and `parseHTML` sanitize first.
const HTML_METHOD_ARGUMENT: ReadonlyMap<string, number> = new Map([
  ["insertAdjacentHTML", 1],
  ["createContextualFragment", 0],
  ["setHTMLUnsafe", 0],
  ["parseHTMLUnsafe", 0],
]);
const DOCUMENT_WRITES = new Set(["write", "writeln"]);
const DOCUMENT_PROPERTIES = new Set(["document", "contentDocument"]);

/** Vue's functions that make an element from a tag and its properties. */
const VUE_ELEMENTS = new Set(["createVNode", "h"]);
/** Nuxt imports them by itself, so a file of JSX may name Vue only here. */
const VUE_COMPONENTS = new Set(["defineComponent", "defineNuxtComponent"]);

/** `new Intl.NumberFormat("en-US").format(price)`: digits, signs and the name of a currency, and never markup. */
function isNumberText(node: AstNode, context: RuleContext): boolean {
  const callee = node.type === "CallExpression" ? unwrapExpression(node.callee) : undefined;
  const maker = getMemberPropertyName(callee) === "format" ? resolveConstExpr(callee?.object, context) : undefined;
  const made = maker?.type === "NewExpression" ? unwrapExpression(maker.callee) : undefined;
  return getMemberPropertyName(made) === "NumberFormat" && getIdentifierName(unwrapExpression(made?.object)) === "Intl";
}

function isStatic(
  node: AstNode | null | undefined,
  context: RuleContext,
  seen = new Set<AstNode>(),
  isPlain: (part: AstNode) => boolean = () => false,
): boolean {
  const target = resolveConstExpr(node, context);
  // `const html = `<p>${html}</p>`` leads back to itself, and adds nothing to what the rest says.
  if (target !== undefined && seen.has(target)) return true;
  // `<p>${isOpen ? "<b></b>" : ""}</p>`: every part of it is written in the code.
  if (target?.type === "TemplateLiteral") {
    seen.add(target);
    return target.expressions?.every((part) => isStatic(part, context, seen, isPlain)) === true;
  }
  if (target !== undefined && isPlain(target)) return true;
  return resolveAllStaticStringValues(target, context) !== undefined;
}

/** `document`, `window.document`, `frame.contentWindow.document` or `frame.contentDocument`. */
function isDocument(node: AstNode | null | undefined): boolean {
  const target = unwrapExpression(node);
  if (getIdentifierName(target) === "document") return true;
  return DOCUMENT_PROPERTIES.has(getMemberPropertyName(target) ?? "");
}

/** Each use of a variable made with `document.createElement(tag)`: `frame.sandbox = ""`, `template.content`. */
function usesOfElement(target: AstNode | null | undefined, tag: string, context: RuleContext): readonly AstNode[] {
  const made = resolveConstExpr(target, context);
  const callee = made?.type === "CallExpression" ? unwrapExpression(made.callee) : undefined;
  if (getMemberPropertyName(callee) !== "createElement" || target == null) return [];
  if (getStringValue(made?.arguments?.[0])?.toLowerCase() !== tag) return [];
  const uses = (findVariable(target, context)?.references ?? []).filter(({ init }) => init !== true);
  return uses.map(({ identifier }) => {
    let use = identifier;
    while (use.parent?.type === "MemberExpression" && use.parent.object === use) use = use.parent;
    const { parent } = use;
    const isActedOn =
      parent?.type === "CallExpression" ? parent.callee === use : parent?.type === "AssignmentExpression";
    return isActedOn ? (parent ?? use) : use;
  });
}

/** `frame.sandbox = ""`, `frame.setAttribute("sandbox", "")` or `frame.sandbox.add("allow-forms")`, with no scripts. */
function forbidsScripts(use: AstNode, context: RuleContext): boolean {
  const callee = unwrapExpression(use.callee);
  const [first, second] = use.arguments ?? [];
  const isAdded = getMemberPropertyName(callee) === "add";
  const isSet = getMemberPropertyName(callee) === "setAttribute";
  const values = use.type === "AssignmentExpression" ? [use.right] : isAdded ? use.arguments : isSet ? [second] : [];
  return (
    first?.type !== "SpreadElement" &&
    values !== undefined &&
    values.length > 0 &&
    values.every((value) => {
      const texts = resolveAllStaticStringValues(value, context);
      return texts !== undefined && texts.every((text) => !text.toLowerCase().includes("allow-scripts"));
    })
  );
}

/**
 * A `<template>` that the code only reads the text of (its content is in no page), or a frame with a `sandbox` that
 * allows no scripts.
 */
function runsNothing(target: AstNode | null | undefined, context: RuleContext): boolean {
  const template = usesOfElement(target, "template", context);
  const textOf = (use: AstNode): string => context.sourceCode.getText(use);
  if (template.length > 0) return template.every((use) => /\.innerHTML\b|\.textContent$/.test(textOf(use)));
  const sandbox = usesOfElement(target, "iframe", context).filter((use) => /\bsandbox\b/.test(textOf(use)));
  const made = closest(resolveConstExpr(target, context), ({ type }) => type === "VariableDeclaration")?.parent;
  // One that is set in an `if` can be missing.
  const isAlwaysSet = sandbox.some((use) => use.parent?.parent === made);
  return isAlwaysSet && sandbox.every((use) => forbidsScripts(use, context));
}

export const noRawHtmlSinks: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse DOM APIs that parse a string as HTML (`innerHTML`, `outerHTML`, `srcdoc`, `insertAdjacentHTML`, `document.write`, `createContextualFragment`, `setHTMLUnsafe`, `parseHTMLUnsafe`), those properties in Vue's `h()`, and what the `render` of Svelte's `createRawSnippet` returns, unless the string is static.",
    },
    messages: {
      rawHtml:
        "`{{name}}` parses its value as HTML, so markup or script in a dynamic value runs in the page (XSS). Set text with `textContent` and build elements with `createElement` and `append`; HTML you must render goes through DOMPurify in one module, which lifts this rule with `override({ files, rules, reason })`.",
    },
    schema: [],
  },
  create(context) {
    let isVue = context.filename.endsWith(".vue");
    // A Nuxt file may name Vue only below these.
    const unsafeJsx: (readonly [node: AstNode, name: string])[] = [];
    const report = (node: AstNode, name: string): void => {
      context.report({ node, messageId: "rawHtml", data: { name } });
    };

    /** `h("p", { innerHTML: text })`. */
    const checkVueElement = (props: AstNode | undefined): void => {
      for (const property of resolveConstExpr(props, context)?.properties ?? []) {
        const name = getPropertyName(property.key, property.computed) ?? "";
        if (HTML_PROPERTIES.has(name) && isAstNode(property.value) && !isStatic(property.value, context)) {
          report(property, name);
        }
      }
    };

    /** `createRawSnippet((text) => ({ render: () => `<b>${text()}</b>` }))`. */
    const checkRawSnippet = (make: AstNode | undefined): void => {
      const made = functionOf(make, context);
      for (const snippet of made === undefined ? [] : returnedValues(made)) {
        const render = getObjectProperty(resolveConstExpr(snippet, context), "render");
        const run = isAstNode(render?.value) ? functionOf(render.value, context) : undefined;
        const isPlain = (part: AstNode): boolean => isNumberText(part, context);
        const isDynamic =
          run !== undefined && returnedValues(run).some((html) => !isStatic(html, context, new Set(), isPlain));
        if (render !== undefined && isDynamic) report(render, "createRawSnippet()");
      }
    };

    return {
      ImportDeclaration(node) {
        isVue ||= getStringValue(node.source) === "vue";
      },
      /** `<p innerHTML={text} />` in Vue. React gives the page no such property. */
      JSXAttribute(node) {
        const name = isAstNode(node.name) ? String(node.name.name) : "";
        const value = isAstNode(node.value) ? node.value : undefined;
        const html = value?.type === "JSXExpressionContainer" ? value.expression : value;
        if (HTML_PROPERTIES.has(name) && isAstNode(html) && !isStatic(html, context)) unsafeJsx.push([node, name]);
      },
      "Program:exit"() {
        if (isVue) for (const [node, name] of unsafeJsx) report(node, name);
      },
      AssignmentExpression(node) {
        const target = unwrapExpression(node.left);
        const name = getMemberPropertyName(target);
        if (name === undefined || !HTML_PROPERTIES.has(name)) return;
        // `el.innerHTML += "<hr>"` appends static markup; the existing content was parsed before.
        if (!isStatic(node.right, context) && !runsNothing(target?.object, context)) report(node, name);
      },
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        const vueName = nuxtName(callee, context) ?? "";
        isVue ||= VUE_COMPONENTS.has(vueName);
        if (VUE_ELEMENTS.has(vueName)) checkVueElement(node.arguments?.[1]);
        const { from, name } = importedName(callee, context) ?? {};
        if (from === "svelte" && name === "createRawSnippet") checkRawSnippet(node.arguments?.[0]);
        if (callee?.type !== "MemberExpression") return;
        const method = getMemberPropertyName(callee);
        if (method === undefined) return;
        const args = node.arguments ?? [];

        const index = HTML_METHOD_ARGUMENT.get(method);
        if (index !== undefined) {
          const html = args[index];
          if (html !== undefined && !isStatic(html, context)) report(node, `${method}()`);
          return;
        }
        if (DOCUMENT_WRITES.has(method)) {
          if (isDocument(callee.object) && args.some((arg) => !isStatic(arg, context))) {
            report(node, `document.${method}()`);
          }
          return;
        }
        if (
          method === "setAttribute" &&
          getStringValue(resolveConstExpr(args[0], context))?.toLowerCase() === "srcdoc"
        ) {
          const isSafe = isStatic(args[1], context) || runsNothing(callee.object, context);
          if (args[1] !== undefined && !isSafe) report(node, "srcdoc");
        }
      },
    };
  },
};
