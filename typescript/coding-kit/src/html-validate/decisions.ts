export interface HtmlValidateOptionDecision {
  readonly value: unknown;
  readonly why: string;
}

export interface EnabledHtmlValidateRule {
  readonly on: readonly ["base"];
  readonly why: string;
  readonly options?: Readonly<Record<string, HtmlValidateOptionDecision>>;
  readonly source?: string;
}

export interface DisabledHtmlValidateRule {
  readonly off: string;
  readonly source?: string;
}

export type HtmlValidateRuleDecision = EnabledHtmlValidateRule | DisabledHtmlValidateRule;

export const htmlValidateDecisions: Readonly<Record<string, HtmlValidateRuleDecision>> = {
  "allowed-links": {
    off: "An allowed list of link types is a project's own choice, and no list is right for every project.",
  },
  "area-alt": {
    on: ["base"],
    why: "An `<area>` with an `href` and no `alt` is a link screen readers announce without a name (WCAG H24).",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/area-alt.md",
  },
  "area-coords": {
    on: ["base"],
    why: "Coordinates that do not match the `shape` make the browser drop the clickable area.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/area-coords.md",
  },
  "aria-allowed-attr": {
    on: ["base"],
    why: "An ARIA attribute the element's role does not support is ignored by assistive technology, so the state it claims is never announced.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/aria-allowed-attr.md",
  },
  "aria-hidden-body": {
    on: ["base"],
    why: "`aria-hidden` on `<body>` hides the whole page from assistive technology.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/aria-hidden-body.md",
  },
  "aria-hidden-html": {
    on: ["base"],
    why: "`aria-hidden` on `<html>` hides the whole document from assistive technology.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/aria-hidden-html.md",
  },
  "aria-label-misuse": {
    on: ["base"],
    why: "`aria-label` on an element that is not interactive, labelable or a landmark is ignored by most assistive technology, so the label is never read.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/aria-label-misuse.md",
  },
  "attr-case": {
    off: "HTML attribute names are case-insensitive, so case is oxfmt's or taste.",
  },
  "attr-delimiter": {
    off: "Whitespace around `=` is valid HTML and oxfmt removes it.",
  },
  "attr-pattern": {
    off: "Naming is taste.",
  },
  "attr-quotes": {
    off: "Quote style is oxfmt's to set.",
  },
  "attr-spacing": {
    on: ["base"],
    why: "Attributes with no whitespace between them are a parse error in the HTML standard (missing-whitespace-between-attributes).",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/attr-spacing.md",
  },
  "attribute-allowed-values": {
    on: ["base"],
    why: 'An attribute value the HTML standard does not allow, such as `<input type="txt">`, falls back to the default and silently changes the control.',
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/attribute-allowed-values.md",
  },
  "attribute-boolean-style": {
    off: '`disabled` and `disabled=""` mean the same, so the style is taste.',
  },
  "attribute-empty-style": {
    off: '`alt` and `alt=""` mean the same, so the style is taste.',
  },
  "attribute-misuse": {
    on: ["base"],
    why: "An attribute used outside the context it needs, such as `target` on an `<a>` without `href`, does nothing.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/attribute-misuse.md",
  },
  "autocomplete-password": {
    on: ["base"],
    why: 'A password field without `autocomplete`, or with `autocomplete="off"`, makes password managers guess, and browsers ignore `off` and autofill it anyway.',
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/autocomplete-password.md",
  },
  "class-pattern": {
    off: "Naming is taste.",
  },
  "close-attr": {
    on: ["base"],
    why: "Attributes on an end tag are a parse error in the HTML standard and are dropped.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/close-attr.md",
  },
  "close-order": {
    on: ["base"],
    why: "Elements closed out of order make the parser rebuild the tree, so the page structure differs from the source.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/close-order.md",
  },
  deprecated: {
    on: ["base"],
    why: "Obsolete elements such as `<center>`, `<font>` and `<marquee>` are not conforming HTML and have CSS or semantic replacements.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/deprecated.md",
  },
  "deprecated-class": {
    off: "A deprecated class list is a project's own choice, and no list is right for every project.",
  },
  "deprecated-rule": {
    off: "No rule is deprecated in html-validate 11.29.0, and the kit names only rules it decided, so the rule has nothing to report; the completeness test catches what an upgrade changes.",
  },
  "dialog-name": {
    on: ["base"],
    why: "A `<dialog>` without an accessible name is announced as an unnamed dialog.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/dialog-name.md",
  },
  "doctype-html": {
    on: ["base"],
    why: "Any doctype other than `<!doctype html>` can put the browser in quirks or limited-quirks mode, which changes layout.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/doctype-html.md",
  },
  "doctype-style": {
    off: "The doctype is case-insensitive, so case is taste.",
  },
  "element-case": {
    off: "HTML element names are case-insensitive, so case is oxfmt's or taste.",
  },
  "element-name": {
    on: ["base"],
    why: "A custom element name must start with a letter and contain a dash, or `customElements.define` throws.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/element-name.md",
  },
  "element-permitted-content": {
    on: ["base"],
    why: "Content the element does not permit, such as a `<div>` in a `<p>`, makes the parser close the element early, so the tree differs from the source.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/element-permitted-content.md",
  },
  "element-permitted-occurrences": {
    on: ["base"],
    why: "An element allowed once, such as `<tfoot>` in a table, written twice is not conforming HTML, and only one takes effect.",
    source:
      "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/element-permitted-occurrences.md",
  },
  "element-permitted-order": {
    on: ["base"],
    why: "Children in an order the element does not permit, such as `<caption>` after `<tr>`, are not conforming HTML.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/element-permitted-order.md",
  },
  "element-permitted-parent": {
    on: ["base"],
    why: "An element under a parent it may not have, such as `<li>` outside a list, loses its meaning to assistive technology.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/element-permitted-parent.md",
  },
  "element-required-ancestor": {
    on: ["base"],
    why: "An element without the ancestor it needs, such as `<dd>` outside `<dl>`, is not conforming HTML and loses its meaning.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/element-required-ancestor.md",
  },
  "element-required-attributes": {
    on: ["base"],
    why: "An element without an attribute the standard requires, such as `<img>` without `src`, does not work.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/element-required-attributes.md",
  },
  "element-required-content": {
    on: ["base"],
    why: "An element without the children it needs, such as `<head>` without `<title>`, is not conforming HTML.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/element-required-content.md",
  },
  "empty-heading": {
    on: ["base"],
    why: "An empty heading is announced as a heading with no name and breaks navigation by headings.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/empty-heading.md",
  },
  "empty-title": {
    on: ["base"],
    why: "An empty `<title>` leaves the tab, history and screen reader announcement without a name (WCAG 2.4.2).",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/empty-title.md",
  },
  "form-dup-name": {
    on: ["base"],
    why: "Two text controls with the same name submit one field twice, which a server reading a single value gets wrong.",
    options: {
      shared: {
        value: ["radio", "checkbox", "submit", "button", "reset"],
        why: "Radio groups, checkbox groups read with `FormData.getAll`, and buttons that name the action share a name on purpose.",
      },
    },
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/form-dup-name.md",
  },
  "heading-level": {
    on: ["base"],
    why: "A skipped heading level breaks the outline that screen reader users navigate by (WCAG 1.3.1).",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/heading-level.md",
  },
  "hidden-focusable": {
    on: ["base"],
    why: "A focusable element under `aria-hidden` takes keyboard focus but is not announced, so a screen reader user lands on nothing.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/hidden-focusable.md",
  },
  "id-pattern": {
    off: "Naming is taste.",
  },
  "input-attributes": {
    on: ["base"],
    why: 'An attribute the input\'s type ignores, such as `step` on `type="text"`, does nothing, so the constraint it seems to set is not enforced.',
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/input-attributes.md",
  },
  "input-missing-label": {
    on: ["base"],
    why: "A form control without a label has no accessible name, so a screen reader announces only its type (WCAG 1.3.1 and 4.1.2).",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/input-missing-label.md",
  },
  "long-title": {
    off: "Title length is a search-ranking heuristic, not a defect, and GOV.UK turns it off because its suffix makes most titles long.",
    source: "atlases/html-css/repos.md:186",
  },
  "map-dup-name": {
    on: ["base"],
    why: "Two `<map>` elements with one name make `usemap` pick the first, so the second map never applies.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/map-dup-name.md",
  },
  "map-id-name": {
    on: ["base"],
    why: "The HTML standard requires a `<map>` with both `id` and `name` to give them the same value.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/map-id-name.md",
  },
  "meta-refresh": {
    on: ["base"],
    why: "A timed refresh or redirect can move the page before a user has read it (WCAG 2.2.1, technique H76).",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/meta-refresh.md",
  },
  "missing-doctype": {
    on: ["base"],
    why: "A document without a doctype renders in quirks mode, which changes the box model and layout.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/missing-doctype.md",
  },
  "multiple-labeled-controls": {
    on: ["base"],
    why: "A `<label>` can name one control, so the other controls it wraps or points to stay unnamed.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/multiple-labeled-controls.md",
  },
  "name-pattern": {
    off: "Naming is taste.",
  },
  "no-abstract-role": {
    on: ["base"],
    why: "Abstract ARIA roles such as `widget` are for the specification only, and assistive technology ignores them.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/no-abstract-role.md",
  },
  "no-autoplay": {
    off: "It reports every `autoplay`, including a muted video with `controls`, which meets WCAG 1.4.2 and 2.2.2.",
  },
  "no-conditional-comment": {
    on: ["base"],
    why: "Conditional comments were read only by Internet Explorer, so the markup inside them is dead.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/no-conditional-comment.md",
  },
  "no-deprecated-aria-attr": {
    on: ["base"],
    why: "An ARIA attribute deprecated on the element's role, such as `aria-invalid` on a radio button, may not be announced.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/no-deprecated-aria-attr.md",
  },
  "no-deprecated-attr": {
    on: ["base"],
    why: "Obsolete attributes such as `align` and `bgcolor` are not conforming HTML and have CSS replacements.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/no-deprecated-attr.md",
  },
  "no-dup-attr": {
    on: ["base"],
    why: "The parser keeps the first of two attributes with the same name and drops the second, a parse error in the HTML standard.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/no-dup-attr.md",
  },
  "no-dup-class": {
    off: "A class listed twice changes nothing a browser does, so removing it is churn.",
  },
  "no-dup-id": {
    on: ["base"],
    why: "Duplicate IDs make `getElementById`, `for`, `aria-labelledby` and fragment links pick the first element only.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/no-dup-id.md",
  },
  "no-implicit-button-type": {
    on: ["base"],
    why: "A `<button>` without `type` is a submit button, so a button inside a form meant to open a menu submits the form.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/no-implicit-button-type.md",
  },
  "no-implicit-close": {
    off: "Omitting an optional end tag is valid HTML, and oxfmt decides how tags print.",
  },
  "no-implicit-input-type": {
    off: "An `<input>` without `type` is a text input by the standard, so the attribute is taste.",
  },
  "no-inline-style": {
    off: "Surveyed html-validate configs turn it off more than any other rule, 5 of 12, and a style attribute is how markup passes a custom property value.",
    source: "atlases/html-css/repos.md:200",
  },
  "no-missing-references": {
    on: ["base"],
    why: "A `for`, `aria-labelledby`, `aria-describedby` or `aria-controls` that names a missing ID leaves the control unlabelled or undescribed.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/no-missing-references.md",
  },
  "no-multiple-main": {
    on: ["base"],
    why: "The HTML standard allows one visible `<main>`, and a second makes the main landmark ambiguous.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/no-multiple-main.md",
  },
  "no-raw-characters": {
    on: ["base"],
    why: "A raw `<` or an ambiguous `&` is parsed as markup or a character reference, so the text shown differs from the source.",
    options: {
      relaxed: {
        value: true,
        why: "The HTML standard lets an `&` stand unescaped where it cannot start a character reference, as in `Fred & Barney`.",
      },
    },
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/no-raw-characters.md",
  },
  "no-redundant-aria-label": {
    off: "An `aria-label` that repeats the label text is announced the same, so it is redundant, not broken.",
  },
  "no-redundant-for": {
    off: "A `for` on a label that wraps its control is redundant but correct.",
  },
  "no-redundant-role": {
    off: '`<ul role="list">` looks redundant but restores list semantics that Safari drops when `list-style: none` is set, so the fix breaks correct code.',
  },
  "no-self-closing": {
    on: ["base"],
    why: "HTML ignores the slash in `<div />`, so the element stays open and swallows the content after it.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/no-self-closing.md",
  },
  "no-style-tag": {
    off: "A `<style>` element is valid HTML, and critical CSS inlined in the head is a common performance technique.",
  },
  "no-trailing-whitespace": {
    off: "Trailing whitespace is oxfmt's to remove.",
  },
  "no-unknown-attributes": {
    off: "It is experimental and in no preset of html-validate 11.29.0, and it reports htmx `hx-*` attributes.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/src/rules/no-unknown-attributes.ts#L18",
  },
  "no-unknown-elements": {
    off: "It reports every custom element until the project writes element metadata for it.",
  },
  "no-unused-disable": {
    on: ["base"],
    why: "An inline html-validate disable comment that no longer suppresses any finding is stale suppression debt and must be removed.",
  },
  "no-utf8-bom": {
    off: "Browsers read a UTF-8 byte order mark as the encoding and render the page the same.",
  },
  "prefer-button": {
    off: '`<input type="submit">` is valid and accessible when its `value` names it, so the choice is taste.',
  },
  "prefer-native-element": {
    on: ["base"],
    why: "A native element such as `<button>` brings keyboard handling, focus and semantics that an ARIA role on a `<div>` only claims (the first rule of ARIA use).",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/prefer-native-element.md",
  },
  "prefer-tbody": {
    off: "The parser inserts `<tbody>` when it is left out, so writing it is taste.",
  },
  "presentation-role-style": {
    off: '`role="presentation"` and `role="none"` mean the same, and GOV.UK turns the rule off over that choice.',
    source: "atlases/html-css/repos.md:188",
  },
  "require-csp-nonce": {
    off: "Only a project that serves a nonce-based Content-Security-Policy can satisfy it, and the kit cannot see the policy.",
  },
  "require-sri": {
    on: ["base"],
    why: "A script or stylesheet from another origin without `integrity` runs whatever that origin serves, so a compromised CDN runs code in the page.",
    options: {
      target: {
        value: "crossorigin",
        why: "A resource from the page's own origin is as trusted as the page, so only cross-origin resources need a hash.",
      },
    },
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/require-sri.md",
  },
  "script-element": {
    on: ["base"],
    why: "A `<script>` without its end tag swallows the markup after it as script text.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/script-element.md",
  },
  "script-type": {
    off: '`type="text/javascript"` is redundant but runs the same, so removing it is churn.',
  },
  "svg-focusable": {
    off: "The `focusable` attribute mattered only to Internet Explorer, and html-validate's own presets turn the rule off.",
  },
  "tel-non-breaking": {
    off: "A line break inside a phone number is a typographic nit, not a defect.",
  },
  "text-content": {
    on: ["base"],
    why: "A `<button>` with no text and no `aria-label` is announced as an unnamed button (WCAG 4.1.2).",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/text-content.md",
  },
  "unique-landmark": {
    on: ["base"],
    why: "Two landmarks of one kind without distinct names, such as two `<nav>` elements, cannot be told apart by a screen reader user.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/unique-landmark.md",
  },
  "unrecognized-char-ref": {
    on: ["base"],
    why: "A misspelt character reference such as `&nbps;` is shown as literal text.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/unrecognized-char-ref.md",
  },
  "valid-autocomplete": {
    on: ["base"],
    why: "An invalid `autocomplete` token is ignored, so autofill and the input purpose WCAG 1.3.5 asks for are lost.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/valid-autocomplete.md",
  },
  "valid-for": {
    on: ["base"],
    why: "A `<label for>` that points at an element that is not a labelable control names nothing.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/valid-for.md",
  },
  "valid-id": {
    on: ["base"],
    why: "An empty ID, or one with whitespace, is not a valid ID in the HTML standard and cannot be referenced.",
    options: {
      relaxed: {
        value: true,
        why: "The HTML standard allows any ID without whitespace, and the stricter default is a selector-friendliness preference.",
      },
    },
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/valid-id.md",
  },
  "valid-table-headers": {
    on: ["base"],
    why: "A cell `headers` attribute that names no header cell in the same table leaves the cell without its header for screen readers.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/valid-table-headers.md",
  },
  "void-content": {
    on: ["base"],
    why: "A void element such as `<br>` cannot have content, so `<br>text</br>` is a parse error.",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/void-content.md",
  },
  "void-style": {
    off: "`<br>` and `<br />` parse the same, so the style is oxfmt's.",
  },
  "wcag/h30": {
    on: ["base"],
    why: "A link with no text and no text alternative is announced as an unnamed link (WCAG 2.4.4, technique H30).",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/wcag/h30.md",
  },
  "wcag/h32": {
    off: "H32 is one technique, not a requirement; forms that submit through script meet WCAG 3.2.2 without a submit button, and 3 of 12 surveyed configs turn it off.",
    source: "atlases/html-css/repos.md:202",
  },
  "wcag/h36": {
    on: ["base"],
    why: "An image used as a submit button without `alt` is announced as an unnamed button (WCAG 1.1.1, technique H36).",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/wcag/h36.md",
  },
  "wcag/h37": {
    on: ["base"],
    why: "An `<img>` without `alt` is announced by its file name, and a missing alt is on 53.1% of home pages in the WebAIM Million (WCAG 1.1.1).",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/wcag/h37.md",
  },
  "wcag/h63": {
    on: ["base"],
    why: "In a table with both row and column headers, a header cell without `scope` leaves screen readers guessing which cells it heads (WCAG 1.3.1).",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/wcag/h63.md",
  },
  "wcag/h67": {
    on: ["base"],
    why: 'A decorative image with `alt=""` and a `title` is announced by its title, which defeats the empty alt (technique H67).',
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/wcag/h67.md",
  },
  "wcag/h71": {
    on: ["base"],
    why: "A `<fieldset>` without a `<legend>` leaves its group of controls without a name (WCAG 1.3.1, technique H71).",
    source: "https://gitlab.com/html-validate/html-validate/-/blob/v11.29.0/docs/rules/wcag/h71.md",
  },
};
