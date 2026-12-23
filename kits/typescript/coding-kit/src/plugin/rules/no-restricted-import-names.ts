import {
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  getStringValue,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

interface RestrictedImportNames {
  readonly name: string;
  readonly importNames: readonly string[];
  readonly message: string;
}

interface NoRestrictedImportNamesOptions {
  readonly paths?: readonly RestrictedImportNames[];
}

/**
 * Some of a module's exports, banned where they are read: a named import or re-export, or a member read or
 * destructured from a namespace or default import, `import()` (awaited or through `.then`) or `require()`. Oxlint's `no-restricted-imports` with `importNames` also rejects
 * every namespace import of the module (`import * as React from "react"`), which this rule allows.
 */
export const noRestrictedImportNames: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow some of a module's exports, imported by name or read through a namespace or default import, while allowing the namespace import itself.",
    },
    messages: {
      restricted: "'{{importName}}' from '{{source}}' is not allowed here. {{message}}",
    },
    schema: [
      {
        type: "object",
        properties: {
          paths: {
            type: "array",
            items: {
              type: "object",
              properties: {
                name: { type: "string" },
                importNames: { type: "array", items: { type: "string" } },
                message: { type: "string" },
              },
              required: ["name", "importNames", "message"],
              additionalProperties: false,
            },
          },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options?.[0] ?? {}) as NoRestrictedImportNamesOptions;
    // Module, then each banned name with its message.
    const banned = new Map<string, Map<string, string>>();
    for (const entry of options.paths ?? []) {
      const names = banned.get(entry.name) ?? new Map<string, string>();
      for (const importName of entry.importNames) {
        if (!names.has(importName)) names.set(importName, entry.message);
      }
      banned.set(entry.name, names);
    }
    if (banned.size === 0) return {};

    // Namespace and default bindings of a module with banned names: local name, then the start of each
    // declaring identifier with its module. A read resolves its name through scope to tell bindings apart.
    const bindings = new Map<string, Map<number, string>>();

    // A `.ts` file can't hold the JSX that replaces `createElement`.
    const isPlainTs = /\.[cm]?ts$/.test(context.filename ?? "");
    const check = (node: AstNode, source: string, importName: string | undefined): void => {
      if (isPlainTs && source === "react" && importName === "createElement") return;
      const message = importName === undefined ? undefined : banned.get(source)?.get(importName);
      if (importName !== undefined && message !== undefined) {
        context.report({ node, messageId: "restricted", data: { importName, source, message } });
      }
    };

    const bannedSource = (node: AstNode | null | undefined): string | undefined => {
      const source = getStringValue(node);
      return source !== undefined && banned.has(source) ? source : undefined;
    };

    // The banned module an expression loads: `import("m")`, `await import("m")` or `require("m")`.
    const loadedModule = (node: AstNode | null | undefined): string | undefined => {
      let target = unwrapExpression(node);
      if (target?.type === "AwaitExpression") target = unwrapExpression(target.argument);
      if (target?.type === "ImportExpression") return bannedSource(target.source);
      if (target?.type === "CallExpression" && getIdentifierName(target.callee) === "require") {
        return target.arguments?.length === 1 ? bannedSource(target.arguments[0]) : undefined;
      }
      return undefined;
    };

    const bind = (id: AstNode | null | undefined, source: string): void => {
      const name = getIdentifierName(id);
      if (id === null || id === undefined || name === undefined) return;
      const starts = bindings.get(name) ?? new Map<number, string>();
      starts.set(id.range[0], source);
      bindings.set(name, starts);
    };

    // The module behind a namespace or default binding that `node` reads, when it bans one of `importNames`.
    const boundModule = (
      node: AstNode | null | undefined,
      importNames: readonly (string | undefined)[],
    ): string | undefined => {
      const target = unwrapExpression(node);
      const name = getIdentifierName(target);
      const starts = name === undefined ? undefined : bindings.get(name);
      if (target === undefined || starts === undefined) return undefined;
      const bansOne = (source: string): boolean =>
        importNames.some((importName) => importName !== undefined && banned.get(source)?.has(importName) === true);
      if (![...starts.values()].some(bansOne)) return undefined;
      for (
        let scope = context.sourceCode.getScope?.(target);
        scope !== null && scope !== undefined;
        scope = scope.upper
      ) {
        const variable = scope.variables.find((v) => v.name === name);
        if (variable !== undefined) {
          const start = variable.defs?.[0]?.name?.range[0];
          return start === undefined ? undefined : starts.get(start);
        }
      }
      return undefined;
    };

    const patternNames = (pattern: AstNode): (string | undefined)[] =>
      (pattern.properties ?? []).map((prop) =>
        prop.type === "Property" ? getPropertyName(prop.key, Boolean(prop.computed)) : undefined,
      );

    const checkPattern = (pattern: AstNode, source: string): void => {
      for (const prop of pattern.properties ?? []) {
        if (prop.type === "Property") check(prop, source, getPropertyName(prop.key, Boolean(prop.computed)));
      }
    };

    return {
      ImportDeclaration(node) {
        const source = bannedSource(node.source);
        if (source === undefined) return;
        for (const spec of node.specifiers ?? []) {
          const imported = spec.type === "ImportSpecifier" ? getPropertyName(spec.imported) : "default";
          if (imported === "default") bind(spec.local, source);
          else check(spec, source, imported);
        }
      },
      ExportNamedDeclaration(node) {
        const source = bannedSource(node.source);
        if (source === undefined) return;
        for (const spec of node.specifiers ?? []) {
          check(spec, source, getPropertyName(spec.local));
        }
      },
      ExportAllDeclaration(node) {
        // `export * as React from "react"` re-exports the namespace, as an import of it would bind it.
        const source = node.exported === null || node.exported === undefined ? bannedSource(node.source) : undefined;
        if (source === undefined) return;
        for (const importName of banned.get(source)?.keys() ?? []) {
          check(node, source, importName);
        }
      },
      CallExpression(node) {
        // `import("m").then((m) => m.name)` or `.then(({ name }) => name)`.
        const callee = unwrapExpression(node.callee);
        if (callee?.type !== "MemberExpression" || getMemberPropertyName(callee) !== "then") return;
        const source = loadedModule(callee.object);
        const param = source === undefined ? undefined : unwrapExpression(node.arguments?.[0])?.params?.[0];
        if (source === undefined || param === undefined) return;
        if (param.type === "Identifier") bind(param, source);
        else if (param.type === "ObjectPattern") checkPattern(param, source);
      },
      MemberExpression(node) {
        const importName = getMemberPropertyName(node);
        const source = loadedModule(node.object) ?? boundModule(node.object, [importName]);
        if (source !== undefined) check(node, source, importName);
      },
      VariableDeclarator(node) {
        const loaded = loadedModule(node.init);
        if (loaded !== undefined && node.id?.type === "Identifier") {
          bind(node.id, loaded);
          return;
        }
        if (node.id?.type !== "ObjectPattern") return;
        const source = loaded ?? boundModule(node.init, patternNames(node.id));
        if (source !== undefined) checkPattern(node.id, source);
      },
    };
  },
};
