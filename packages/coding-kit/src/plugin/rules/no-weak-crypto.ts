import {
  createBunTracker,
  createModuleImportTracker,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getStringValue,
  isAstNode,
  isGlobalOrBareIdentifier,
  type ModuleImportTracker,
  resolveBunApi,
  resolveConstExpr,
  resolveStaticString,
  resolveStaticStringValues,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

const CRYPTO_MODULES = new Set(["crypto", "node:crypto"]);
/** Bun's hashing classes: `CryptoHasher` takes the algorithm, and `MD5` / `SHA1` are one each. */
const BUN_HASH_CLASSES = new Set(["CryptoHasher", "MD5", "SHA1"]);
const WEAK_HASHES = new Set(["md4", "md5", "sha1", "sha-1", "ripemd160"]);
const WEAK_SIGN_PATTERN = /(?:^|-)(?:md4|md5|sha1|sha-1)$/i;
const WEAK_CIPHER_PATTERN = /(?:^|-)(?:ecb|des|rc2|rc4|bf)(?:$|-)/i;

function isWeakHashName(name: string | undefined): boolean {
  return name !== undefined && WEAK_HASHES.has(name.toLowerCase());
}

function getSubtleAlgorithmNames(arg: AstNode | undefined, context: RuleContext): readonly string[] {
  const direct = resolveStaticStringValues(arg, context);
  if (direct.length > 0) return direct;
  const target = resolveConstExpr(arg, context);
  if (target?.type !== "ObjectExpression") return [];
  const nameProp = getObjectProperty(target, "name");
  return isAstNode(nameProp?.value) ? resolveStaticStringValues(nameProp.value, context) : [];
}

function isLiteralByteArray(arg: AstNode | undefined, context: RuleContext): boolean {
  const target = resolveConstExpr(arg, context);
  if (target?.type !== "ArrayExpression") return false;
  const elements = target.elements ?? [];
  return elements.length > 0 && elements.every((el) => el !== null && unwrapExpression(el)?.type === "Literal");
}

function isStaticZeroOrLiteralIv(arg: AstNode | undefined, context: RuleContext): boolean {
  const target = resolveConstExpr(arg, context);
  if (target === undefined) return false;
  if (getStringValue(target) !== undefined) return true;
  if (target.type === "NewExpression" && getIdentifierName(unwrapExpression(target.callee)) === "Uint8Array") {
    const first = resolveConstExpr(target.arguments?.[0], context);
    if (first?.type === "Literal" && typeof first.value === "number") return true;
    if (isLiteralByteArray(first, context)) return true;
  }
  if (target.type === "CallExpression") {
    const callee = unwrapExpression(target.callee);
    const objName =
      callee?.type === "MemberExpression" ? getIdentifierName(unwrapExpression(callee.object)) : undefined;
    const method = callee?.type === "MemberExpression" ? getMemberPropertyName(callee) : undefined;
    if (objName === "Buffer") {
      if (method === "alloc") return true;
      if (
        method === "from" &&
        (resolveStaticString(target.arguments?.[0], context) !== undefined ||
          isLiteralByteArray(target.arguments?.[0], context))
      ) {
        return true;
      }
    }
    if (objName === "Uint8Array" && method === "from" && isLiteralByteArray(target.arguments?.[0], context)) {
      return true;
    }
  }
  return false;
}

function isSubtleCryptoObject(node: AstNode | null | undefined, subtleNames: ReadonlySet<string>): boolean {
  const target = unwrapExpression(node);
  if (target === undefined) return false;
  const directName = getIdentifierName(target);
  if (directName !== undefined && subtleNames.has(directName)) return true;
  if (target.type !== "MemberExpression") return false;
  if (getMemberPropertyName(target) !== "subtle") return false;
  return isGlobalOrBareIdentifier(target.object, "crypto") || isGlobalOrBareIdentifier(target.object, "webcrypto");
}

export const noWeakCrypto: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow broken cryptographic primitives: MD5/SHA-1 hashes, ECB/DES/RC4 ciphers, deprecated `createCipher`, and static literal/zero IVs.",
    },
    messages: {
      weakHash:
        "`{{algorithm}}` is cryptographically broken. Use `sha256` or `sha512` for integrity hashes and `crypto.argon2` / `scrypt` (`Bun.password` on Bun) for passwords.",
      weakCipher:
        "Cipher `{{algorithm}}` is insecure (ECB leaks patterns; DES/RC4 are broken). Use authenticated encryption such as `aes-256-gcm` or `chacha20-poly1305`.",
      deprecatedCreateCipher:
        "`createCipher()` derives keys unsafely without an IV. Use `createCipheriv('aes-256-gcm', key, randomBytes(12))`.",
      staticIv:
        "Reusing a static or zero-filled IV breaks confidentiality (and destroys authenticity in GCM/CTR). Generate a fresh random IV with `crypto.randomBytes()` per encryption.",
    },
    schema: [],
  },
  create(context) {
    const tracker = createModuleImportTracker(CRYPTO_MODULES);
    const bunTracker = createBunTracker();
    const subtleNames = new Set<string>();

    return {
      ImportDeclaration(node) {
        tracker.onImportDeclaration(node);
        bunTracker.onImportDeclaration(node);
        const src = getStringValue(node.source);
        if (src !== undefined && CRYPTO_MODULES.has(src)) {
          for (const spec of node.specifiers ?? []) {
            if (spec.type === "ImportSpecifier" && getIdentifierName(spec.imported) === "subtle") {
              const local = getIdentifierName(spec.local);
              if (local !== undefined) subtleNames.add(local);
            }
          }
        }
      },
      TSImportEqualsDeclaration(node) {
        tracker.onImportEqualsDeclaration(node);
        bunTracker.onImportEqualsDeclaration(node);
      },
      VariableDeclarator(node) {
        tracker.onVariableDeclarator(node);
        bunTracker.onVariableDeclarator(node);
      },
      // `new Bun.CryptoHasher("md5")`, `new Bun.SHA1()`
      NewExpression(node) {
        inspectBunHasher(node, bunHashClass(node.callee, bunTracker, context), node.arguments ?? [], context);
      },
      CallExpression(node) {
        // `Bun.CryptoHasher.hash("sha1", data)`, `Bun.MD5.hash(data)`
        const hashCallee = unwrapExpression(node.callee);
        if (hashCallee?.type === "MemberExpression" && getMemberPropertyName(hashCallee) === "hash") {
          const bunClass = bunHashClass(hashCallee.object, bunTracker, context);
          if (bunClass !== undefined) {
            inspectBunHasher(node, bunClass, node.arguments ?? [], context);
            return;
          }
        }
        const resolved = tracker.resolveCall(node, context);
        if (resolved !== undefined) {
          inspectNodeCryptoCall(node, resolved.name, resolved.args, context);
          return;
        }
        const args = node.arguments ?? [];
        const callee = unwrapExpression(node.callee);
        if (callee?.type === "MemberExpression" && isSubtleCryptoObject(callee.object, subtleNames)) {
          inspectSubtleCryptoCall(node, getMemberPropertyName(callee), args, context);
        }
      },
    };
  },
};

function bunHashClass(
  node: AstNode | null | undefined,
  bunTracker: ModuleImportTracker,
  context: RuleContext,
): string | undefined {
  const name = resolveBunApi(node, bunTracker, context);
  return name !== undefined && BUN_HASH_CLASSES.has(name) ? name : undefined;
}

function inspectBunHasher(
  node: AstNode,
  bunClass: string | undefined,
  args: readonly AstNode[],
  context: RuleContext,
): void {
  if (bunClass === undefined) return;
  const algorithm =
    bunClass === "CryptoHasher" ? resolveStaticStringValues(args[0], context).find((a) => isWeakHashName(a)) : bunClass;
  if (algorithm !== undefined) context.report({ node, messageId: "weakHash", data: { algorithm } });
}

function inspectNodeCryptoCall(node: AstNode, cryptoFn: string, args: readonly AstNode[], context: RuleContext): void {
  if (cryptoFn === "createHash" || cryptoFn === "createHmac" || cryptoFn === "hash") {
    const weak = resolveStaticStringValues(args[0], context).find((a) => isWeakHashName(a));
    if (weak !== undefined) {
      context.report({ node, messageId: "weakHash", data: { algorithm: weak } });
    }
    return;
  }
  if (cryptoFn === "pbkdf2" || cryptoFn === "pbkdf2Sync") {
    const weak = resolveStaticStringValues(args[4], context).find((a) => isWeakHashName(a));
    if (weak !== undefined) {
      context.report({ node, messageId: "weakHash", data: { algorithm: weak } });
    }
    return;
  }
  if (cryptoFn === "createSign" || cryptoFn === "createVerify") {
    const weak = resolveStaticStringValues(args[0], context).find((a) => WEAK_SIGN_PATTERN.test(a));
    if (weak !== undefined) {
      context.report({ node, messageId: "weakHash", data: { algorithm: weak } });
    }
    return;
  }
  if (cryptoFn === "createCipher" || cryptoFn === "createDecipher") {
    context.report({ node, messageId: "deprecatedCreateCipher" });
    return;
  }
  if (cryptoFn === "createCipheriv") {
    const weak = resolveStaticStringValues(args[0], context).find((a) => WEAK_CIPHER_PATTERN.test(a));
    if (weak !== undefined) {
      context.report({ node, messageId: "weakCipher", data: { algorithm: weak } });
      return;
    }
    if (isStaticZeroOrLiteralIv(args[2], context)) {
      context.report({ node: args[2] ?? node, messageId: "staticIv" });
    }
  }
}

function inspectSubtleCryptoCall(
  node: AstNode,
  method: string | undefined,
  args: readonly AstNode[],
  context: RuleContext,
): void {
  if (method === "digest") {
    const weak = getSubtleAlgorithmNames(args[0], context).find((a) => isWeakHashName(a));
    if (weak !== undefined) {
      context.report({ node, messageId: "weakHash", data: { algorithm: weak } });
    }
  } else if (method === "encrypt") {
    const algoObj = resolveConstExpr(args[0], context);
    if (algoObj?.type === "ObjectExpression") {
      const ivProp = getObjectProperty(algoObj, "iv") ?? getObjectProperty(algoObj, "counter");
      const ivVal = isAstNode(ivProp?.value) ? ivProp.value : undefined;
      if (isStaticZeroOrLiteralIv(ivVal, context)) {
        context.report({ node: ivVal ?? node, messageId: "staticIv" });
      }
    }
  }
}
