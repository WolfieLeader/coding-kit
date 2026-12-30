import path from "node:path";

import type {
  AttributeEvent,
  ConfigReadyEvent,
  EventHandler,
  HtmlElement,
  ListenEventMap,
  Location,
  Plugin,
  RuleDocumentation,
  Source,
  SourceReadyEvent,
  TagEndEvent,
  TagReadyEvent,
} from "html-validate";

export interface ScopedHtmlValidateException {
  readonly rule: string;
  readonly files: readonly string[];
}

export const CODING_KIT_HTML_VALIDATE_RULES = [
  "coding-kit/no-zoom-lock",
  "coding-kit/no-positive-tabindex",
  "coding-kit/no-target-blank-opener",
  "coding-kit/no-javascript-url",
  "coding-kit/no-unsafe-iframe-sandbox",
] as const;

export type CodingKitHtmlValidateRuleId = (typeof CODING_KIT_HTML_VALIDATE_RULES)[number];

interface RuntimeNode extends HtmlElement {
  readonly ruleEnabled?: (ruleId: string) => boolean;
  readonly ruleBlockers?: (ruleId: string) => readonly unknown[];
}

interface RuntimeParser {
  readonly on: <K extends keyof ListenEventMap>(
    event: K,
    listener: (eventName: string, data: ListenEventMap[K]) => void,
  ) => () => void;
  readonly trigger: (event: string, data: unknown) => void;
}

interface RuntimeReporter {
  readonly add: (entry: {
    readonly rule: unknown;
    readonly message: string;
    readonly severity: number;
    readonly node: HtmlElement | null;
    readonly location: Location;
  }) => void;
}

interface RuntimeTracker {
  readonly trackRule: (name: string, duration: number) => void;
}

interface RuntimeRuleControl {
  readonly setEnabled?: (enabled: boolean) => void;
}

interface RuleReportInput {
  readonly node: HtmlElement;
  readonly message: string;
  readonly location: Location;
}

const JAVASCRIPT_URL_ATTRS = new Set(["href", "xlink:href", "action", "formaction"]);
/** A link and its address, in the text of an `<svg>`. */
const SVG_LINK_RE = /(?<=[\s"'/])((?:xlink:)?href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+))/giu;
const MAX_SCHEME_SCAN_LENGTH = 11;

const NAMED_HTML_ENTITIES: ReadonlyMap<string, string> = new Map([
  ["Tab", "\t"],
  ["NewLine", "\n"],
  ["colon", ":"],
  ["semi", ";"],
  ["comma", ","],
  ["equals", "="],
  ["plus", "+"],
  ["period", "."],
  ["lowbar", "_"],
  ["UnderBar", "_"],
  ["sol", "/"],
  ["nbsp", "\u00a0"],
  ["amp", "&"],
  ["AMP", "&"],
  ["lt", "<"],
  ["LT", "<"],
  ["gt", ">"],
  ["GT", ">"],
  ["quot", '"'],
  ["QUOT", '"'],
  ["apos", "'"],
]);

const HTML_ENTITY_RE = /&(?:#[xX]([0-9a-fA-F]+);?|#([0-9]+);?|([a-zA-Z]+);)/gu;
const ASCII_WHITESPACE_RE = /[\t\n\f\r ]+/u;
// One key and its value, split as Blink's `HTMLMetaElement::ParseViewportContentAttribute` splits them.
const VIEWPORT_PAIR_RE = /([^\t\n\r =,]+)[^=,]*[\t\n\r =]*([^\t\n\r =,]*)/gu;

function decodeCodePoint(raw: string, radix: number): string {
  const cp = Number.parseInt(raw, radix);
  if (!Number.isFinite(cp) || cp <= 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
    return "\uFFFD";
  }
  return String.fromCodePoint(cp);
}

/**
 * Decodes numeric character references, and the named ones of `NAMED_HTML_ENTITIES`, inside raw attribute text.
 * HTML has over 2,000 names; these are the ones that can spell a scheme, a token or a separator.
 * html-validate exposes raw attribute values without entity decoding, so browsers
 * decode entities such as `&#106;`, `&colon;`, `&Tab;`, or `&#32;` before parsing URLs or tokens.
 */
function decodeHtmlEntities(value: string): string {
  return value.replaceAll(HTML_ENTITY_RE, (match: string, hex?: string, dec?: string, named?: string): string => {
    if (hex !== undefined) return decodeCodePoint(hex, 16);
    if (dec !== undefined) return decodeCodePoint(dec, 10);
    return NAMED_HTML_ENTITIES.get(named ?? "") ?? match;
  });
}

/**
 * Minimal, zero-dependency implementation of html-validate 11.x's Rule contract.
 * Importing `Rule` at runtime from `html-validate` would break consumers who install
 * `coding-kit` without the optional `html-validate` peer dependency.
 */
abstract class HtmlValidateRuleBase {
  public static readonly fixable = false;

  public static schema(): null {
    return null;
  }

  public name = "";
  public readonly options: unknown;

  #reporter: RuntimeReporter | null = null;
  #parser: RuntimeParser | null = null;
  #enabled = true;
  #blockers: unknown[] = [];
  #severity = 0;

  public constructor(options?: unknown) {
    this.options = options;
  }

  public getSeverity(): number {
    return this.#severity;
  }

  // Upstream html-validate 11.x spells this method `setServerity` in Engine#processEnableDirective.
  public setServerity(severity: number): void {
    this.#severity = severity;
  }

  public setEnabled(enabled: boolean): void {
    this.#enabled = enabled;
  }

  public block(id: unknown): void {
    this.#blockers.push(id);
  }

  public unblock(id: unknown): void {
    this.#blockers = this.#blockers.filter((entry) => entry !== id);
  }

  public isEnabled(node?: HtmlElement | null): boolean {
    if (!this.#enabled || this.#severity < 1) {
      return false;
    }
    const runtimeNode = node as RuntimeNode | null | undefined;
    return runtimeNode?.ruleEnabled === undefined ? true : runtimeNode.ruleEnabled(this.name);
  }

  public isBlocked(node?: HtmlElement | null): boolean {
    if (this.#blockers.length > 0) {
      return true;
    }
    const runtimeNode = node as RuntimeNode | null | undefined;
    return runtimeNode?.ruleBlockers !== undefined && runtimeNode.ruleBlockers(this.name).length > 0;
  }

  public getBlockers(node?: HtmlElement | null): unknown[] {
    const runtimeNode = node as RuntimeNode | null | undefined;
    const nodeBlockers = runtimeNode?.ruleBlockers === undefined ? [] : runtimeNode.ruleBlockers(this.name);
    return [...this.#blockers, ...nodeBlockers];
  }

  public init(parser: RuntimeParser, reporter: RuntimeReporter, severity: number): void {
    this.#parser = parser;
    this.#reporter = reporter;
    this.#severity = severity;
  }

  public setTracker(_tracker: RuntimeTracker | null): void {
    // Performance tracking is optional in html-validate 11.x.
  }

  protected onAttr(callback: (event: AttributeEvent) => void): void {
    this.#listen("attr", callback);
  }

  protected onSourceReady(callback: (event: SourceReadyEvent) => void): void {
    this.#listen("source:ready", callback);
  }

  protected onTagEnd(callback: (event: TagEndEvent) => void): void {
    this.#listen("tag:end", callback);
  }

  protected onTagReady(callback: (event: TagReadyEvent) => void): void {
    this.#listen("tag:ready", callback);
  }

  protected report(error: RuleReportInput): void {
    const enabled = this.isEnabled(error.node);
    const blocked = this.isBlocked(error.node);
    this.#parser?.trigger("rule:error", {
      location: error.location,
      ruleId: this.name,
      enabled,
      blockers: this.getBlockers(error.node),
    });
    if (!enabled || blocked) {
      return;
    }
    this.#reporter?.add({
      rule: this,
      message: error.message,
      severity: this.#severity,
      node: error.node,
      location: error.location,
    });
  }

  public abstract setup(): void;

  public abstract documentation(): RuleDocumentation;

  #listen<K extends keyof ListenEventMap>(eventName: K, callback: (data: ListenEventMap[K]) => void): void {
    this.#parser?.on(eventName, (_event, data) => {
      if (!this.isEnabled()) {
        return;
      }
      callback(data);
    });
  }
}

/** Blink and WebKit read a number from the start of the value, and take any unknown value as 0. */
function parseViewportNumber(value: string): number {
  const parsed = Number.parseFloat(value);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function locksUserScalable(value: string): boolean {
  if (value === "yes" || value === "device-width" || value === "device-height") return false;
  return Math.abs(parseViewportNumber(value)) < 1;
}

const GECKO_USER_SCALABLE_LOCKS = new Set(["0", "no", "false"]);

function locksMaximumScale(value: string): boolean {
  if (value === "yes") return true;
  if (value === "device-width" || value === "device-height") return false;
  const scale = parseViewportNumber(value);
  // A negative scale is `auto`, which allows zooming.
  return scale >= 0 && scale < 2;
}

function findZoomLockDirective(content: string, locksUser: (value: string) => boolean): string | undefined {
  const directives = new Map<string, string>();
  for (const [, key = "", value = ""] of content.toLowerCase().matchAll(VIEWPORT_PAIR_RE)) {
    // The last value of a repeated key wins.
    directives.set(key, value);
  }
  const userScalable = directives.get("user-scalable");
  if (userScalable !== undefined && locksUser(userScalable)) return `user-scalable=${userScalable}`;
  const maximumScale = directives.get("maximum-scale");
  if (maximumScale !== undefined && locksMaximumScale(maximumScale)) return `maximum-scale=${maximumScale}`;
  return undefined;
}

/**
 * Follows `html_meta_element.cc` in Blink, which WebKit's `ViewportArguments.cpp` matches. Neither of them
 * separates at `;`, but Gecko's `ViewportMetaData.cpp` does, so a lock in either reading counts. Gecko
 * locks zooming on three values of `user-scalable` alone.
 */
function findViewportZoomLock(content: string): string | undefined {
  return (
    findZoomLockDirective(content, locksUserScalable) ??
    findZoomLockDirective(content.replaceAll(";", ","), (value) => GECKO_USER_SCALABLE_LOCKS.has(value))
  );
}

class NoZoomLockRule extends HtmlValidateRuleBase {
  public setup(): void {
    this.onTagReady((event) => {
      const { target } = event;
      if (target.tagName.toLowerCase() !== "meta") return;
      const nameAttr = target.getAttribute("name");
      if (
        typeof nameAttr?.value !== "string" ||
        decodeHtmlEntities(nameAttr.value).trim().toLowerCase() !== "viewport"
      ) {
        return;
      }
      const contentAttr = target.getAttribute("content");
      if (typeof contentAttr?.value !== "string") return;
      const directive = findViewportZoomLock(decodeHtmlEntities(contentAttr.value));
      if (directive === undefined) return;
      this.report({
        node: target,
        message: `Viewport directive "${directive}" restricts pinch-to-zoom (WCAG 1.4.4); allow scaling to at least 2x.`,
        location: contentAttr.valueLocation ?? contentAttr.location,
      });
    });
  }

  public documentation(): RuleDocumentation {
    return {
      description:
        'Disallow `<meta name="viewport">` directives (`maximum-scale` below 2, or a `user-scalable` other than `yes` or a number of at least 1) that prevent users from zooming to 200% (WCAG 1.4.4).',
    };
  }
}

class NoPositiveTabindexRule extends HtmlValidateRuleBase {
  public setup(): void {
    this.onAttr((event) => {
      if (event.key.toLowerCase() !== "tabindex" || typeof event.value !== "string") return;
      const decoded = decodeHtmlEntities(event.value).trim();
      const parsed = Number.parseInt(decoded, 10);
      if (!Number.isNaN(parsed) && parsed > 0) {
        this.report({
          node: event.target,
          message: `Avoid positive tabindex="${decoded}" (WCAG 2.4.3); rely on DOM order with tabindex="0" or "-1".`,
          location: event.valueLocation ?? event.location,
        });
      }
    });
  }

  public documentation(): RuleDocumentation {
    return {
      description:
        "Disallow positive `tabindex` values (`tabindex > 0`), which override natural DOM focus order and harm keyboard navigation (WCAG 2.4.3).",
    };
  }
}

class NoTargetBlankOpenerRule extends HtmlValidateRuleBase {
  public setup(): void {
    this.onTagReady((event) => {
      const { target } = event;
      const targetAttr = target.getAttribute("target");
      if (
        typeof targetAttr?.value !== "string" ||
        decodeHtmlEntities(targetAttr.value).trim().toLowerCase() !== "_blank"
      ) {
        return;
      }
      const relAttr = target.getAttribute("rel");
      if (typeof relAttr?.value !== "string") return;
      const hasOpener = decodeHtmlEntities(relAttr.value)
        .split(ASCII_WHITESPACE_RE)
        .some((token) => token.toLowerCase() === "opener");
      if (!hasOpener) return;
      this.report({
        node: target,
        message:
          'Avoid `rel="opener"` with `target="_blank"`; it exposes `window.opener` and re-enables reverse tabnabbing.',
        location: relAttr.valueLocation ?? relAttr.location,
      });
    });
  }

  public documentation(): RuleDocumentation {
    return {
      description:
        'Disallow `rel~="opener"` on `target="_blank"` elements, which overrides the browser default `noopener` and re-enables reverse tabnabbing.',
    };
  }
}

function isJavascriptUrl(value: string): boolean {
  let scheme = "";
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    // WHATWG URL parsing strips leading C0 controls/spaces and ignores ASCII tabs/newlines inside schemes.
    if (scheme.length === 0 && code <= 0x20) continue;
    if (code === 0x09 || code === 0x0a || code === 0x0d) continue;
    scheme += ch;
    if (scheme.length >= MAX_SCHEME_SCAN_LENGTH) break;
  }
  return scheme.endsWith(":") && scheme.slice(0, -1).toLowerCase() === "javascript";
}

class NoJavascriptUrlRule extends HtmlValidateRuleBase {
  #reportUrl(node: HtmlElement, key: string, location: Location): void {
    this.report({
      node,
      message: `Disallow \`javascript:\` URL in \`${key}\`; use a \`<button type="button">\` with an event listener instead.`,
      location,
    });
  }

  public setup(): void {
    this.onAttr((event) => {
      if (typeof event.value !== "string") return;
      const attrKey = event.key.toLowerCase();
      const isIframeSrc = attrKey === "src" && event.target.tagName.toLowerCase() === "iframe";
      if (!JAVASCRIPT_URL_ATTRS.has(attrKey) && !isIframeSrc) return;
      if (!isJavascriptUrl(decodeHtmlEntities(event.value))) return;
      this.#reportUrl(event.target, event.key, event.valueLocation ?? event.location);
    });
    // html-validate reads past what an `<svg>` holds, and a link in it runs too.
    let source: Source | undefined;
    this.onSourceReady((event) => {
      source = event.source;
    });
    this.onTagEnd(({ previous, location }) => {
      if (source === undefined || previous.tagName.toLowerCase() !== "svg") return;
      const inside = source.data.slice(previous.location.offset - source.offset, location.offset - source.offset);
      for (const [, key = "", double, single, bare] of inside.matchAll(SVG_LINK_RE)) {
        if (isJavascriptUrl(decodeHtmlEntities(double ?? single ?? bare ?? ""))) {
          this.#reportUrl(previous, key, previous.location);
        }
      }
    });
  }

  public documentation(): RuleDocumentation {
    return {
      description:
        "Disallow `javascript:` URLs in `href`, `action`, `formaction`, and `<iframe src>` attributes; they violate strict Content-Security-Policy and create XSS sinks.",
    };
  }
}

class NoUnsafeIframeSandboxRule extends HtmlValidateRuleBase {
  public setup(): void {
    this.onTagReady((event) => {
      const { target } = event;
      if (target.tagName.toLowerCase() !== "iframe") return;
      const sandboxAttr = target.getAttribute("sandbox");
      if (typeof sandboxAttr?.value !== "string") return;
      const tokens = new Set(
        decodeHtmlEntities(sandboxAttr.value)
          .split(ASCII_WHITESPACE_RE)
          .map((token) => token.toLowerCase()),
      );
      if (!tokens.has("allow-scripts") || !tokens.has("allow-same-origin")) return;
      this.report({
        node: target,
        message:
          "Avoid combining `allow-scripts` and `allow-same-origin` in `<iframe sandbox>`, which lets an embedded page escape its sandbox.",
        location: sandboxAttr.valueLocation ?? sandboxAttr.location,
      });
    });
  }

  public documentation(): RuleDocumentation {
    return {
      description:
        "Disallow combining `allow-scripts` and `allow-same-origin` on `<iframe sandbox>`, which allows same-origin embedded documents to remove the sandbox attribute.",
    };
  }
}

function normalizePosixPath(value: string): string {
  const posix = value.replaceAll("\\", "/");
  return posix.startsWith("./") ? posix.slice(2) : posix;
}

function matchesExceptionGlobs(filename: string, globs: readonly string[]): boolean {
  if (filename.length === 0) return false;
  const normalized = normalizePosixPath(filename);
  const basename = path.posix.basename(normalized);
  // Absolute paths (such as those emitted by the html-validate CLI) are also checked relative to process.cwd().
  const relative = path.isAbsolute(filename) ? normalizePosixPath(path.relative(process.cwd(), filename)) : undefined;
  return globs.some((glob) => {
    const pattern = normalizePosixPath(glob);
    if (!pattern.includes("/") && path.posix.matchesGlob(basename, pattern)) return true;
    if (path.posix.matchesGlob(normalized, pattern)) return true;
    return relative !== undefined && !relative.startsWith("..") && path.posix.matchesGlob(relative, pattern);
  });
}

export function createCodingKitHtmlValidatePlugin(
  scopedExceptions: readonly ScopedHtmlValidateException[] = [],
): Plugin {
  const plugin: Record<string, unknown> = {
    name: "coding-kit",
    rules: {
      "coding-kit/no-zoom-lock": NoZoomLockRule,
      "coding-kit/no-positive-tabindex": NoPositiveTabindexRule,
      "coding-kit/no-target-blank-opener": NoTargetBlankOpenerRule,
      "coding-kit/no-javascript-url": NoJavascriptUrlRule,
      "coding-kit/no-unsafe-iframe-sandbox": NoUnsafeIframeSandboxRule,
    },
  };

  if (scopedExceptions.length > 0) {
    plugin["setup"] = (source: Source, eventHandler: EventHandler): void => {
      eventHandler.on("config:ready", (_event, data: ConfigReadyEvent) => {
        for (const exception of scopedExceptions) {
          if (!matchesExceptionGlobs(source.filename, exception.files)) continue;
          const rule = data.rules[exception.rule] as RuntimeRuleControl | undefined;
          rule?.setEnabled?.(false);
        }
      });
    };
  }

  return plugin;
}
