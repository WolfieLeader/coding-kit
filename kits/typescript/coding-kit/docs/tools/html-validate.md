<!-- Generated: pnpm --filter coding-kit exec vitest run test/docs.test.ts -u -->

# html-validate (HTML)

The kit has **64** of these rules on and **37** off. A rule's name opens its own docs, with examples.

## ✅ On

| Rule | Runs in | Why it is on |
| --- | --- | --- |
| [area-alt](https://html-validate.org/rules/area-alt.html) | Everywhere | An `<area>` with an `href` and no `alt` is a link screen readers announce without a name (WCAG H24). |
| [area-coords](https://html-validate.org/rules/area-coords.html) | Everywhere | Coordinates that do not match the `shape` make the browser drop the clickable area. |
| [aria-allowed-attr](https://html-validate.org/rules/aria-allowed-attr.html) | Everywhere | An ARIA attribute the element's role does not support is ignored by assistive technology, so the state it claims is never announced. |
| [aria-hidden-body](https://html-validate.org/rules/aria-hidden-body.html) | Everywhere | `aria-hidden` on `<body>` hides the whole page from assistive technology. |
| [aria-hidden-html](https://html-validate.org/rules/aria-hidden-html.html) | Everywhere | `aria-hidden` on `<html>` hides the whole document from assistive technology. |
| [aria-label-misuse](https://html-validate.org/rules/aria-label-misuse.html) | Everywhere | `aria-label` on an element that is not interactive, labelable or a landmark is ignored by most assistive technology, so the label is never read. |
| [attr-spacing](https://html-validate.org/rules/attr-spacing.html) | Everywhere | Attributes with no whitespace between them are a parse error in the HTML standard (missing-whitespace-between-attributes). |
| [attribute-allowed-values](https://html-validate.org/rules/attribute-allowed-values.html) | Everywhere | An attribute value the HTML standard does not allow, such as `<input type="txt">`, falls back to the default and silently changes the control. |
| [attribute-misuse](https://html-validate.org/rules/attribute-misuse.html) | Everywhere | An attribute used outside the context it needs, such as `target` on an `<a>` without `href`, does nothing. |
| [autocomplete-password](https://html-validate.org/rules/autocomplete-password.html) | Everywhere | A password field without `autocomplete`, or with `autocomplete="off"`, makes password managers guess, and browsers ignore `off` and autofill it anyway. |
| [close-attr](https://html-validate.org/rules/close-attr.html) | Everywhere | Attributes on an end tag are a parse error in the HTML standard and are dropped. |
| [close-order](https://html-validate.org/rules/close-order.html) | Everywhere | Elements closed out of order make the parser rebuild the tree, so the page structure differs from the source. |
| [deprecated](https://html-validate.org/rules/deprecated.html) | Everywhere | Obsolete elements such as `<center>`, `<font>` and `<marquee>` are not conforming HTML and have CSS or semantic replacements. |
| [dialog-name](https://html-validate.org/rules/dialog-name.html) | Everywhere | A `<dialog>` without an accessible name is announced as an unnamed dialog. |
| [doctype-html](https://html-validate.org/rules/doctype-html.html) | Everywhere | Any doctype other than `<!doctype html>` can put the browser in quirks or limited-quirks mode, which changes layout. |
| [element-name](https://html-validate.org/rules/element-name.html) | Everywhere | A custom element name must start with a letter and contain a dash, or `customElements.define` throws. |
| [element-permitted-content](https://html-validate.org/rules/element-permitted-content.html) | Everywhere | Content the element does not permit, such as a `<div>` in a `<p>`, makes the parser close the element early, so the tree differs from the source. |
| [element-permitted-occurrences](https://html-validate.org/rules/element-permitted-occurrences.html) | Everywhere | An element allowed once, such as `<tfoot>` in a table, written twice is not conforming HTML, and only one takes effect. |
| [element-permitted-order](https://html-validate.org/rules/element-permitted-order.html) | Everywhere | Children in an order the element does not permit, such as `<caption>` after `<tr>`, are not conforming HTML. |
| [element-permitted-parent](https://html-validate.org/rules/element-permitted-parent.html) | Everywhere | An element under a parent it may not have, such as `<li>` outside a list, loses its meaning to assistive technology. |
| [element-required-ancestor](https://html-validate.org/rules/element-required-ancestor.html) | Everywhere | An element without the ancestor it needs, such as `<dd>` outside `<dl>`, is not conforming HTML and loses its meaning. |
| [element-required-attributes](https://html-validate.org/rules/element-required-attributes.html) | Everywhere | An element without an attribute the standard requires, such as `<img>` without `src`, does not work. |
| [element-required-content](https://html-validate.org/rules/element-required-content.html) | Everywhere | An element without the children it needs, such as `<head>` without `<title>`, is not conforming HTML. |
| [empty-heading](https://html-validate.org/rules/empty-heading.html) | Everywhere | An empty heading is announced as a heading with no name and breaks navigation by headings. |
| [empty-title](https://html-validate.org/rules/empty-title.html) | Everywhere | An empty `<title>` leaves the tab, history and screen reader announcement without a name (WCAG 2.4.2). |
| [form-dup-name](https://html-validate.org/rules/form-dup-name.html) | Everywhere | Two text controls with the same name submit one field twice, which a server reading a single value gets wrong. |
| [heading-level](https://html-validate.org/rules/heading-level.html) | Everywhere | A skipped heading level breaks the outline that screen reader users navigate by (WCAG 1.3.1). |
| [hidden-focusable](https://html-validate.org/rules/hidden-focusable.html) | Everywhere | A focusable element under `aria-hidden` takes keyboard focus but is not announced, so a screen reader user lands on nothing. |
| [input-attributes](https://html-validate.org/rules/input-attributes.html) | Everywhere | An attribute the input's type ignores, such as `step` on `type="text"`, does nothing, so the constraint it seems to set is not enforced. |
| [input-missing-label](https://html-validate.org/rules/input-missing-label.html) | Everywhere | A form control without a label has no accessible name, so a screen reader announces only its type (WCAG 1.3.1 and 4.1.2). |
| [map-dup-name](https://html-validate.org/rules/map-dup-name.html) | Everywhere | Two `<map>` elements with one name make `usemap` pick the first, so the second map never applies. |
| [map-id-name](https://html-validate.org/rules/map-id-name.html) | Everywhere | The HTML standard requires a `<map>` with both `id` and `name` to give them the same value. |
| [meta-refresh](https://html-validate.org/rules/meta-refresh.html) | Everywhere | A timed refresh or redirect can move the page before a user has read it (WCAG 2.2.1, technique H76). |
| [missing-doctype](https://html-validate.org/rules/missing-doctype.html) | Everywhere | A document without a doctype renders in quirks mode, which changes the box model and layout. |
| [multiple-labeled-controls](https://html-validate.org/rules/multiple-labeled-controls.html) | Everywhere | A `<label>` can name one control, so the other controls it wraps or points to stay unnamed. |
| [no-abstract-role](https://html-validate.org/rules/no-abstract-role.html) | Everywhere | Abstract ARIA roles such as `widget` are for the specification only, and assistive technology ignores them. |
| [no-conditional-comment](https://html-validate.org/rules/no-conditional-comment.html) | Everywhere | Conditional comments were read only by Internet Explorer, so the markup inside them is dead. |
| [no-deprecated-aria-attr](https://html-validate.org/rules/no-deprecated-aria-attr.html) | Everywhere | An ARIA attribute deprecated on the element's role, such as `aria-invalid` on a radio button, may not be announced. |
| [no-deprecated-attr](https://html-validate.org/rules/no-deprecated-attr.html) | Everywhere | Obsolete attributes such as `align` and `bgcolor` are not conforming HTML and have CSS replacements. |
| [no-dup-attr](https://html-validate.org/rules/no-dup-attr.html) | Everywhere | The parser keeps the first of two attributes with the same name and drops the second, a parse error in the HTML standard. |
| [no-dup-id](https://html-validate.org/rules/no-dup-id.html) | Everywhere | Duplicate IDs make `getElementById`, `for`, `aria-labelledby` and fragment links pick the first element only. |
| [no-implicit-button-type](https://html-validate.org/rules/no-implicit-button-type.html) | Everywhere | A `<button>` without `type` is a submit button, so a button inside a form meant to open a menu submits the form. |
| [no-missing-references](https://html-validate.org/rules/no-missing-references.html) | Everywhere | A `for`, `aria-labelledby`, `aria-describedby` or `aria-controls` that names a missing ID leaves the control unlabelled or undescribed. |
| [no-multiple-main](https://html-validate.org/rules/no-multiple-main.html) | Everywhere | The HTML standard allows one visible `<main>`, and a second makes the main landmark ambiguous. |
| [no-raw-characters](https://html-validate.org/rules/no-raw-characters.html) | Everywhere | A raw `<` or an ambiguous `&` is parsed as markup or a character reference, so the text shown differs from the source. |
| [no-self-closing](https://html-validate.org/rules/no-self-closing.html) | Everywhere | HTML ignores the slash in `<div />`, so the element stays open and swallows the content after it. |
| [no-unused-disable](https://html-validate.org/rules/no-unused-disable.html) | Everywhere | An inline html-validate disable comment that no longer suppresses any finding is stale suppression debt and must be removed. |
| [prefer-native-element](https://html-validate.org/rules/prefer-native-element.html) | Everywhere | A native element such as `<button>` brings keyboard handling, focus and semantics that an ARIA role on a `<div>` only claims (the first rule of ARIA use). |
| [require-sri](https://html-validate.org/rules/require-sri.html) | Everywhere | A script or stylesheet from another origin without `integrity` runs whatever that origin serves, so a compromised CDN runs code in the page. |
| [script-element](https://html-validate.org/rules/script-element.html) | Everywhere | A `<script>` without its end tag swallows the markup after it as script text. |
| [text-content](https://html-validate.org/rules/text-content.html) | Everywhere | A `<button>` with no text and no `aria-label` is announced as an unnamed button (WCAG 4.1.2). |
| [unique-landmark](https://html-validate.org/rules/unique-landmark.html) | Everywhere | Two landmarks of one kind without distinct names, such as two `<nav>` elements, cannot be told apart by a screen reader user. |
| [unrecognized-char-ref](https://html-validate.org/rules/unrecognized-char-ref.html) | Everywhere | A misspelt character reference such as `&nbps;` is shown as literal text. |
| [valid-autocomplete](https://html-validate.org/rules/valid-autocomplete.html) | Everywhere | An invalid `autocomplete` token is ignored, so autofill and the input purpose WCAG 1.3.5 asks for are lost. |
| [valid-for](https://html-validate.org/rules/valid-for.html) | Everywhere | A `<label for>` that points at an element that is not a labelable control names nothing. |
| [valid-id](https://html-validate.org/rules/valid-id.html) | Everywhere | An empty ID, or one with whitespace, is not a valid ID in the HTML standard and cannot be referenced. |
| [valid-table-headers](https://html-validate.org/rules/valid-table-headers.html) | Everywhere | A cell `headers` attribute that names no header cell in the same table leaves the cell without its header for screen readers. |
| [void-content](https://html-validate.org/rules/void-content.html) | Everywhere | A void element such as `<br>` cannot have content, so `<br>text</br>` is a parse error. |
| [wcag/h30](https://html-validate.org/rules/wcag/h30.html) | Everywhere | A link with no text and no text alternative is announced as an unnamed link (WCAG 2.4.4, technique H30). |
| [wcag/h36](https://html-validate.org/rules/wcag/h36.html) | Everywhere | An image used as a submit button without `alt` is announced as an unnamed button (WCAG 1.1.1, technique H36). |
| [wcag/h37](https://html-validate.org/rules/wcag/h37.html) | Everywhere | An `<img>` without `alt` is announced by its file name, and a missing alt is on 53.1% of home pages in the WebAIM Million (WCAG 1.1.1). |
| [wcag/h63](https://html-validate.org/rules/wcag/h63.html) | Everywhere | In a table with both row and column headers, a header cell without `scope` leaves screen readers guessing which cells it heads (WCAG 1.3.1). |
| [wcag/h67](https://html-validate.org/rules/wcag/h67.html) | Everywhere | A decorative image with `alt=""` and a `title` is announced by its title, which defeats the empty alt (technique H67). |
| [wcag/h71](https://html-validate.org/rules/wcag/h71.html) | Everywhere | A `<fieldset>` without a `<legend>` leaves its group of controls without a name (WCAG 1.3.1, technique H71). |

## Off

| Rule | Why it is off |
| --- | --- |
| [allowed-links](https://html-validate.org/rules/allowed-links.html) | An allowed list of link types is a project's own choice, and no list is right for every project. |
| [attr-case](https://html-validate.org/rules/attr-case.html) | HTML attribute names are case-insensitive, so case is oxfmt's or taste. |
| [attr-delimiter](https://html-validate.org/rules/attr-delimiter.html) | Whitespace around `=` is valid HTML and oxfmt removes it. |
| [attr-pattern](https://html-validate.org/rules/attr-pattern.html) | Naming is taste. |
| [attr-quotes](https://html-validate.org/rules/attr-quotes.html) | Quote style is oxfmt's to set. |
| [attribute-boolean-style](https://html-validate.org/rules/attribute-boolean-style.html) | `disabled` and `disabled=""` mean the same, so the style is taste. |
| [attribute-empty-style](https://html-validate.org/rules/attribute-empty-style.html) | `alt` and `alt=""` mean the same, so the style is taste. |
| [class-pattern](https://html-validate.org/rules/class-pattern.html) | Naming is taste. |
| [deprecated-class](https://html-validate.org/rules/deprecated-class.html) | A deprecated class list is a project's own choice, and no list is right for every project. |
| [deprecated-rule](https://html-validate.org/rules/deprecated-rule.html) | No rule is deprecated in html-validate 11.30.0, and the kit names only rules it decided, so the rule has nothing to report; the completeness test catches what an upgrade changes. |
| [doctype-style](https://html-validate.org/rules/doctype-style.html) | The doctype is case-insensitive, so case is taste. |
| [element-case](https://html-validate.org/rules/element-case.html) | HTML element names are case-insensitive, so case is oxfmt's or taste. |
| [id-pattern](https://html-validate.org/rules/id-pattern.html) | Naming is taste. |
| [long-title](https://html-validate.org/rules/long-title.html) | Title length is a search-ranking heuristic, not a defect, and GOV.UK turns it off because its suffix makes most titles long. |
| [name-pattern](https://html-validate.org/rules/name-pattern.html) | Naming is taste. |
| [no-autoplay](https://html-validate.org/rules/no-autoplay.html) | It reports every `autoplay`, including a muted video with `controls`, which meets WCAG 1.4.2 and 2.2.2. |
| [no-dup-class](https://html-validate.org/rules/no-dup-class.html) | A class listed twice changes nothing a browser does, so removing it is churn. |
| [no-implicit-close](https://html-validate.org/rules/no-implicit-close.html) | Omitting an optional end tag is valid HTML, and oxfmt decides how tags print. |
| [no-implicit-input-type](https://html-validate.org/rules/no-implicit-input-type.html) | An `<input>` without `type` is a text input by the standard, so the attribute is taste. |
| [no-inline-style](https://html-validate.org/rules/no-inline-style.html) | Surveyed html-validate configs turn it off more than any other rule, 5 of 12, and a style attribute is how markup passes a custom property value. |
| [no-redundant-aria-label](https://html-validate.org/rules/no-redundant-aria-label.html) | An `aria-label` that repeats the label text is announced the same, so it is redundant, not broken. |
| [no-redundant-for](https://html-validate.org/rules/no-redundant-for.html) | A `for` on a label that wraps its control is redundant but correct. |
| [no-redundant-role](https://html-validate.org/rules/no-redundant-role.html) | `<ul role="list">` looks redundant but restores list semantics that Safari drops when `list-style: none` is set, so the fix breaks correct code. |
| [no-style-tag](https://html-validate.org/rules/no-style-tag.html) | A `<style>` element is valid HTML, and critical CSS inlined in the head is a common performance technique. |
| [no-trailing-whitespace](https://html-validate.org/rules/no-trailing-whitespace.html) | Trailing whitespace is oxfmt's to remove. |
| [no-unknown-attributes](https://html-validate.org/rules/no-unknown-attributes.html) | It is experimental and in no preset of html-validate 11.30.0, and it reports htmx `hx-*` attributes. |
| [no-unknown-elements](https://html-validate.org/rules/no-unknown-elements.html) | It reports every custom element until the project writes element metadata for it. |
| [no-utf8-bom](https://html-validate.org/rules/no-utf8-bom.html) | Browsers read a UTF-8 byte order mark as the encoding and render the page the same. |
| [prefer-button](https://html-validate.org/rules/prefer-button.html) | `<input type="submit">` is valid and accessible when its `value` names it, so the choice is taste. |
| [prefer-tbody](https://html-validate.org/rules/prefer-tbody.html) | The parser inserts `<tbody>` when it is left out, so writing it is taste. |
| [presentation-role-style](https://html-validate.org/rules/presentation-role-style.html) | `role="presentation"` and `role="none"` mean the same, and GOV.UK turns the rule off over that choice. |
| [require-csp-nonce](https://html-validate.org/rules/require-csp-nonce.html) | Only a project that serves a nonce-based Content-Security-Policy can satisfy it, and the kit cannot see the policy. |
| [script-type](https://html-validate.org/rules/script-type.html) | `type="text/javascript"` is redundant but runs the same, so removing it is churn. |
| [svg-focusable](https://html-validate.org/rules/svg-focusable.html) | The `focusable` attribute mattered only to Internet Explorer, and html-validate's own presets turn the rule off. |
| [tel-non-breaking](https://html-validate.org/rules/tel-non-breaking.html) | A line break inside a phone number is a typographic nit, not a defect. |
| [void-style](https://html-validate.org/rules/void-style.html) | `<br>` and `<br />` parse the same, so the style is oxfmt's. |
| [wcag/h32](https://html-validate.org/rules/wcag/h32.html) | H32 is one technique, not a requirement; forms that submit through script meet WCAG 3.2.2 without a submit button, and 3 of 12 surveyed configs turn it off. |
