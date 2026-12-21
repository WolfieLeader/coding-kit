import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";

import { codingKitRules } from "../../src/plugin/index.ts";

RuleTester.describe = describe;
RuleTester.it = it;

const tsTester = new RuleTester({
  languageOptions: {
    parserOptions: {
      lang: "ts",
    },
  },
});

function getRule(name: string) {
  const rule = codingKitRules[name];
  if (rule === undefined) {
    throw new Error(`Missing coding-kit rule: ${name}`);
  }
  return rule as unknown as Parameters<RuleTester["run"]>[1];
}

const DOM = "declare const el: HTMLElement;\ndeclare const frame: HTMLIFrameElement;\ndeclare const html: string;\n";

tsTester.run("no-raw-html-sinks", getRule("no-raw-html-sinks"), {
  valid: [
    // Static markup: a string literal, a template literal with no expressions, a `const` of one, or both branches.
    `${DOM}el.innerHTML = "<b>Saved</b>";`,
    `${DOM}el.innerHTML = \`<ul>
  <li>One</li>
</ul>\`;`,
    `${DOM}el.innerHTML = "";`,
    `${DOM}const EMPTY_ROW = "<tr><td>None</td></tr>";\nel.outerHTML = EMPTY_ROW;`,
    `${DOM}el.innerHTML = open ? "<b>Open</b>" : "";`,
    `${DOM}el.insertAdjacentHTML("beforeend", "<hr>");`,
    `${DOM}document.write("<p>Loading</p>");`,
    `${DOM}frame.srcdoc = "<p>Preview</p>";`,
    // Text and nodes are not parsed as HTML.
    `${DOM}el.textContent = html;`,
    `${DOM}el.innerText = html;`,
    `${DOM}el.append(document.createTextNode(html));`,
    // The Sanitizer API sanitizes before it inserts.
    `${DOM}el.setHTML(html);`,
    `${DOM}const doc = Document.parseHTML(html);`,
    // Reading the sinks is fine.
    `${DOM}const markup = el.innerHTML + el.outerHTML;`,
    // Near misses: other objects' \`write\`, other insertAdjacent methods, an attribute that is not srcdoc.
    "declare const stream: WritableStream;\ndeclare const res: any;\ndeclare const html: string;\nres.write(html);\nstream.getWriter().write(html);",
    `${DOM}el.insertAdjacentText("beforeend", html);`,
    `${DOM}el.insertAdjacentElement("beforeend", document.createElement("p"));`,
    `${DOM}frame.setAttribute("title", html);`,
    `${DOM}frame.setAttribute("srcdoc", "<p>Preview</p>");`,
    // A computed key is no-dynamic-member-write's to report.
    `${DOM}declare const key: string;\n(el as any)[key] = html;`,
    // Effect UI's .prop("innerHTML", …) is effect-ui-security's to report, so the two never double up.
    `import { Html } from "effect/ui/html";\ndeclare const h: any;\ndeclare const html: string;\nexport const v = h.div.prop("innerHTML", html).attr("srcdoc", html);\nvoid Html;`,
    // An object property named innerHTML is not an assignment to an element.
    `${DOM}const props = { innerHTML: html };`,
  ],
  invalid: [
    {
      code: `${DOM}el.innerHTML = html;`,
      errors: [{ messageId: "rawHtml", data: { name: "innerHTML" } }],
    },
    {
      // The shape a community Semgrep rule found in a real codebase.
      code: `${DOM}declare const user: { name: string };\nel.innerHTML = \`<p>Hello \${user.name}</p>\`;`,
      errors: [{ messageId: "rawHtml" }],
    },
    {
      code: `${DOM}el.innerHTML += "<li>" + html + "</li>";`,
      errors: [{ messageId: "rawHtml" }],
    },
    {
      code: `${DOM}el.outerHTML = html;`,
      errors: [{ messageId: "rawHtml", data: { name: "outerHTML" } }],
    },
    {
      code: `${DOM}el["innerHTML"] = html;`,
      errors: [{ messageId: "rawHtml", data: { name: "innerHTML" } }],
    },
    {
      code: `${DOM}(el as HTMLDivElement).innerHTML = html;`,
      errors: [{ messageId: "rawHtml" }],
    },
    {
      code: `${DOM}el.shadowRoot!.innerHTML = html;`,
      errors: [{ messageId: "rawHtml" }],
    },
    {
      code: `${DOM}el.innerHTML = open ? html : "";`,
      errors: [{ messageId: "rawHtml" }],
    },
    {
      // A sanitizer is the one module's job, lifted there with override(), as react/no-danger is.
      code: `${DOM}declare const DOMPurify: { sanitize(s: string): string };\nel.innerHTML = DOMPurify.sanitize(html);`,
      errors: [{ messageId: "rawHtml" }],
    },
    {
      code: `${DOM}frame.srcdoc = html;`,
      errors: [{ messageId: "rawHtml", data: { name: "srcdoc" } }],
    },
    {
      code: `${DOM}frame.setAttribute("srcdoc", html);`,
      errors: [{ messageId: "rawHtml", data: { name: "srcdoc" } }],
    },
    {
      code: `${DOM}const ATTRIBUTE = "srcdoc";\nframe.setAttribute(ATTRIBUTE, html);`,
      errors: [{ messageId: "rawHtml", data: { name: "srcdoc" } }],
    },
    {
      code: `${DOM}el.insertAdjacentHTML("afterbegin", html);`,
      errors: [{ messageId: "rawHtml", data: { name: "insertAdjacentHTML()" } }],
    },
    {
      code: `${DOM}el?.insertAdjacentHTML("afterbegin", \`<b>\${html}</b>\`);`,
      errors: [{ messageId: "rawHtml" }],
    },
    {
      code: `${DOM}document.write(html);`,
      errors: [{ messageId: "rawHtml", data: { name: "document.write()" } }],
    },
    {
      code: `${DOM}window.document.writeln("<p>", html, "</p>");`,
      errors: [{ messageId: "rawHtml", data: { name: "document.writeln()" } }],
    },
    {
      code: `${DOM}frame.contentDocument!.write(html);`,
      errors: [{ messageId: "rawHtml", data: { name: "document.write()" } }],
    },
    {
      code: `${DOM}const fragment = document.createRange().createContextualFragment(html);`,
      errors: [{ messageId: "rawHtml", data: { name: "createContextualFragment()" } }],
    },
    {
      code: `${DOM}el.setHTMLUnsafe(html);`,
      errors: [{ messageId: "rawHtml", data: { name: "setHTMLUnsafe()" } }],
    },
    {
      code: `${DOM}el.shadowRoot?.setHTMLUnsafe(html);`,
      errors: [{ messageId: "rawHtml", data: { name: "setHTMLUnsafe()" } }],
    },
    {
      code: `${DOM}const doc = Document.parseHTMLUnsafe(html);`,
      errors: [{ messageId: "rawHtml", data: { name: "parseHTMLUnsafe()" } }],
    },
    {
      // An escaped name is still the sink.
      code: `${DOM}el["inner\\x48TML"] = html;`,
      errors: [{ messageId: "rawHtml", data: { name: "innerHTML" } }],
    },
  ],
});
