<!-- Generated: pnpm --filter coding-kit exec vitest run test/docs.test.ts -u -->

# Oxlint: accessibility

The kit has **29** of these rules on and **7** off. A rule's name opens its own docs, with examples.

## ✅ On

| Rule | Runs in | Why it is on |
| --- | --- | --- |
| [alt-text](https://oxc.rs/docs/guide/usage/linter/rules/jsx_a11y/alt-text) | `react` | An image, area or input of type image without alt text is announced as its file name or not at all (WCAG 1.1.1). |
| [anchor-has-content](https://oxc.rs/docs/guide/usage/linter/rules/jsx_a11y/anchor-has-content) | `react` | A link with no accessible content is announced as "link" with nothing to say where it goes (WCAG 2.4.4). |
| [anchor-is-valid](https://oxc.rs/docs/guide/usage/linter/rules/jsx_a11y/anchor-is-valid) | `react` | An &lt;a> without a real href, or with href="#" and an onClick, is not a link to the keyboard or to assistive technology; a button is the element for an action. |
| [aria-activedescendant-has-tabindex](https://oxc.rs/docs/guide/usage/linter/rules/jsx_a11y/aria-activedescendant-has-tabindex) | `react` | An element with aria-activedescendant that cannot take focus never gets keyboard input, so the active item it points to cannot be reached. |
| [aria-props](https://oxc.rs/docs/guide/usage/linter/rules/jsx_a11y/aria-props) | `react` | A misspelled aria-* attribute passes tsc, which allows any hyphenated name, and assistive technology ignores it. |
| [aria-proptypes](https://oxc.rs/docs/guide/usage/linter/rules/jsx_a11y/aria-proptypes) | `react` | An ARIA attribute with a value outside its allowed tokens is ignored or misread by assistive technology, and @types/react types several of them as plain strings. |
| [aria-role](https://oxc.rs/docs/guide/usage/linter/rules/jsx_a11y/aria-role) | `react` | React types role as any string, so a misspelled or abstract role passes tsc and assistive technology falls back to no role (WCAG 4.1.2). |
| [aria-unsupported-elements](https://oxc.rs/docs/guide/usage/linter/rules/jsx_a11y/aria-unsupported-elements) | `react` | ARIA on elements that are never rendered, such as meta, script or style, does nothing and hides a mistake. |
| [autocomplete-valid](https://oxc.rs/docs/guide/usage/linter/rules/jsx_a11y/autocomplete-valid) | `react` | React types autoComplete as any string, so a misspelled token passes tsc and the browser cannot fill the field (WCAG 1.3.5). |
| [click-events-have-key-events](https://oxc.rs/docs/guide/usage/linter/rules/jsx_a11y/click-events-have-key-events) | `react` | A non-interactive element with onClick and no key handler cannot be used from the keyboard (WCAG 2.1.1). |
| [heading-has-content](https://oxc.rs/docs/guide/usage/linter/rules/jsx_a11y/heading-has-content) | `react` | An empty heading is announced as a heading with no text and breaks navigation by headings (WCAG 2.4.6). |
| [html-has-lang](https://oxc.rs/docs/guide/usage/linter/rules/jsx_a11y/html-has-lang) | `react` | Without lang on &lt;html>, a screen reader reads the page in the user's default language, whatever the page is in (WCAG 3.1.1); a TanStack Start root route renders &lt;html> in JSX. |
| [iframe-has-title](https://oxc.rs/docs/guide/usage/linter/rules/jsx_a11y/iframe-has-title) | `react` | A screen reader announces an iframe by its title, so an untitled frame cannot be told apart from others (WCAG 4.1.2). |
| [interactive-supports-focus](https://oxc.rs/docs/guide/usage/linter/rules/jsx_a11y/interactive-supports-focus) | `react` | An element with an interactive role and a click or key handler that cannot take focus cannot be reached with the keyboard (WCAG 2.1.1). |
| [label-has-associated-control](https://oxc.rs/docs/guide/usage/linter/rules/jsx_a11y/label-has-associated-control) | `react` | A label tied to no control, through nesting or htmlFor, names nothing, and clicking it does not focus the field (WCAG 1.3.1). |
| [lang](https://oxc.rs/docs/guide/usage/linter/rules/jsx_a11y/lang) | `react` | A lang value that is not a BCP 47 tag is ignored, so the screen reader falls back to the user's default language (WCAG 3.1.1). |
| [media-has-caption](https://oxc.rs/docs/guide/usage/linter/rules/jsx_a11y/media-has-caption) | `react` | Audio or video without a captions track shuts out deaf users (WCAG 1.2.2); muted video is exempt, so a decorative loop does not trip it. |
| [mouse-events-have-key-events](https://oxc.rs/docs/guide/usage/linter/rules/jsx_a11y/mouse-events-have-key-events) | `react` | Content shown on mouseover with no focus handler never appears for keyboard users (WCAG 2.1.1). |
| [no-access-key](https://oxc.rs/docs/guide/usage/linter/rules/jsx_a11y/no-access-key) | `react` | `accessKey` shortcuts collide with screen reader and browser shortcuts, and differ by browser. |
| [no-aria-hidden-on-focusable](https://oxc.rs/docs/guide/usage/linter/rules/jsx_a11y/no-aria-hidden-on-focusable) | `react` | A focusable element with aria-hidden="true" takes keyboard focus but is silent to a screen reader, which then announces nothing. |
| [no-autofocus](https://oxc.rs/docs/guide/usage/linter/rules/jsx_a11y/no-autofocus) | `react` | `autoFocus` moves focus without user input and skips a screen reader past the content before it; dialogs and popovers are exempt. |
| [no-distracting-elements](https://oxc.rs/docs/guide/usage/linter/rules/jsx_a11y/no-distracting-elements) | `react` | `<marquee>` and `<blink>` move or flash content the user cannot pause (WCAG 2.2.2), and browsers have dropped blink. |
| [no-interactive-element-to-noninteractive-role](https://oxc.rs/docs/guide/usage/linter/rules/jsx_a11y/no-interactive-element-to-noninteractive-role) | `react` | A non-interactive role on a button, link or input hides the control from assistive technology while it still works by mouse. |
| [no-noninteractive-element-to-interactive-role](https://oxc.rs/docs/guide/usage/linter/rules/jsx_a11y/no-noninteractive-element-to-interactive-role) | `react` | An interactive role on content such as &lt;li> or &lt;h2> promises keyboard behavior the element does not have; use the real control. |
| [no-static-element-interactions](https://oxc.rs/docs/guide/usage/linter/rules/jsx_a11y/no-static-element-interactions) | `react` | A &lt;div> or &lt;span> with a click handler and no role is invisible to assistive technology as a control (WCAG 4.1.2). |
| [role-has-required-aria-props](https://oxc.rs/docs/guide/usage/linter/rules/jsx_a11y/role-has-required-aria-props) | `react` | A role without its required state, such as checkbox without aria-checked, is announced with no state (WCAG 4.1.2). |
| [role-supports-aria-props](https://oxc.rs/docs/guide/usage/linter/rules/jsx_a11y/role-supports-aria-props) | `react` | An ARIA attribute the element's role does not support is ignored, so the state it was meant to convey is lost. |
| [scope](https://oxc.rs/docs/guide/usage/linter/rules/jsx_a11y/scope) | `react` | `scope` on anything but &lt;th> misleads screen readers about which cells a header covers. |
| [tabindex-no-positive](https://oxc.rs/docs/guide/usage/linter/rules/jsx_a11y/tabindex-no-positive) | `react` | A positive tabIndex moves the element ahead of the page's order, so keyboard focus jumps around the page (WCAG 2.4.3). |

## Off

| Rule | Why it is off |
| --- | --- |
| [anchor-ambiguous-text](https://oxc.rs/docs/guide/usage/linter/rules/jsx_a11y/anchor-ambiguous-text) | It matches a fixed English word list ("click here", "learn more"), so it misses every other language, and WCAG 2.4.4 accepts link text whose purpose comes from its context. |
| [control-has-associated-label](https://oxc.rs/docs/guide/usage/linter/rules/jsx_a11y/control-has-associated-label) | On five public React apps 122 of its 221 findings were elements passed as a render prop (render={&lt;a href="#" />}), which get their text from the component, and it missed text inside nested components; the aria-label its message asks for would override the visible text (WCAG 2.5.3). |
| [img-redundant-alt](https://oxc.rs/docs/guide/usage/linter/rules/jsx_a11y/img-redundant-alt) | It reports credits such as alt="Photo by &lt;author> on Unsplash" (found on a public React app), where dropping the word breaks the sentence, and the gain is one repeated word. |
| [no-noninteractive-element-interactions](https://oxc.rs/docs/guide/usage/linter/rules/jsx_a11y/no-noninteractive-element-interactions) | On public React apps it reported an onKeyDown on &lt;form> that cancels on Escape and an onClick on an input group that focuses its input, both correct; no-static-element-interactions and click-events-have-key-events cover clicks on divs and spans. |
| [no-noninteractive-tabindex](https://oxc.rs/docs/guide/usage/linter/rules/jsx_a11y/no-noninteractive-tabindex) | Its fix removes tabIndex={0} from scrolling regions such as &lt;pre> code blocks, which keyboard users need to scroll them (axe-core 4.14.1 rule scrollable-region-focusable, WCAG 2.1.1), and from articles in an ARIA feed, which the feed pattern makes focusable. |
| [no-redundant-roles](https://oxc.rs/docs/guide/usage/linter/rules/jsx_a11y/no-redundant-roles) | It reports &lt;ul role="list">, which restores list semantics that Safari's VoiceOver drops when CSS sets list-style none (WebKit bug 170179), so its fix breaks lists for those users. |
| [prefer-tag-over-role](https://oxc.rs/docs/guide/usage/linter/rules/jsx_a11y/prefer-tag-over-role) | It asks for &lt;output> in place of every role="status" live region and &lt;section> for every role="region" (oxlint 1.99.0 on a probe file), rewrites that change no behavior for the user. |
