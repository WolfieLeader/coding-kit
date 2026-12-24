# Attack lists against the bench

Every name on nine public lists, and what the kits' checks reported on the [samples](samples.md) that stand for it. Lists read and samples run on 2026-12-23, and on 2026-12-24 with the TypeScript rules.

- "3 of 6" means that the checks named the problem in 3 of the 6 samples that this row has in that language. Which check, and which sample was missed, is in [bench.md](bench.md).
- `·` means that the bench has no sample in that language: the language can't write it, or none was written.
- A sample is one shape of an attack. "6 of 6" doesn't mean that the attack is impossible.
- "Elsewhere" names a check of this repository that isn't about application code, or says why no check of a repository can see the attack.

## OWASP Top 10:2025

Source: [top10.owasp.org](https://top10.owasp.org/2025).

| Name on the list | Samples | TypeScript | Go | Blood | Elsewhere |
| --- | --- | --- | --- | --- | --- |
| A01 Broken Access Control | [14 of A01](bench.md#a01-broken-access-control) | 10 of 13 | 10 of 13 | 8 of 11 | — |
| A02 Security Misconfiguration | [7 of A02](bench.md#a02-security-misconfiguration) | 6 of 7 | 3 of 5 | 2 of 3 | [Configuration](#checks-outside-application-code) |
| A03 Software Supply Chain Failures | — | · | · | · | [Supply chain](#checks-outside-application-code) |
| A04 Cryptographic Failures | [6 of A04](bench.md#a04-cryptographic-failures) | 6 of 6 | 6 of 6 | 5 of 6 | — |
| A05 Injection | [24 of A05](bench.md#a05-injection) | 21 of 22 | 17 of 18 | 12 of 14 | — |
| A06 Insecure Design | [3 of A06](bench.md#a06-insecure-design) | 1 of 3 | 1 of 2 | 1 of 2 | — |
| A07 Authentication Failures | [8 of A07](bench.md#a07-authentication-failures) | 6 of 8 | 4 of 6 | 3 of 4 | — |
| A08 Software or Data Integrity Failures | [3 of A08](bench.md#a08-software-and-data-integrity-failures) | 3 of 3 | 2 of 2 | 1 of 1 | — |
| A09 Security Logging and Alerting Failures | [2 of A09](bench.md#a09-logging-failures) | 2 of 2 | 2 of 2 | 1 of 1 | — |
| A10 Mishandling of Exceptional Conditions | [4 of A10](bench.md#a10-mishandled-errors-and-limits) | 3 of 4 | 3 of 3 | 2 of 2 | — |

## OWASP API Security Top 10 2023

Source: [api-security.owasp.org](https://api-security.owasp.org/editions/2023/en/0x11-t10).

| Name on the list | Samples | TypeScript | Go | Blood | Elsewhere |
| --- | --- | --- | --- | --- | --- |
| API1 Broken Object Level Authorization | [owner](samples.md#owner) | 0 of 1 | 0 of 1 | 0 of 1 | — |
| API2 Broken Authentication | [brute-force](samples.md#brute-force), [user-enumeration](samples.md#user-enumeration), [fast-hash](samples.md#fast-hash), [jwt-no-expiry](samples.md#jwt-no-expiry), [jwt-unverified](samples.md#jwt-unverified), [oauth-state](samples.md#oauth-state), [secret-literal](samples.md#secret-literal), [secret-fallback](samples.md#secret-fallback) | 6 of 8 | 5 of 7 | 4 of 5 | — |
| API3 Broken Object Property Level Authorization | [mass-assign](samples.md#mass-assign) | 1 of 1 | 1 of 1 | 1 of 1 | — |
| API4 Unrestricted Resource Consumption | [body-limit](samples.md#body-limit), [redos](samples.md#redos), [graphql](samples.md#graphql) | 1 of 3 | 1 of 1 | · | — |
| API5 Broken Function Level Authorization | [no-auth](samples.md#no-auth), [no-return](samples.md#no-return) | 1 of 2 | 1 of 2 | 1 of 2 | — |
| API6 Unrestricted Access to Sensitive Business Flows | [brute-force](samples.md#brute-force), [race](samples.md#race) | 1 of 2 | 1 of 2 | 1 of 1 | — |
| API7 Server Side Request Forgery | [ssrf](samples.md#ssrf) | 1 of 1 | 1 of 1 | 1 of 1 | — |
| API8 Security Misconfiguration | [7 of A02](bench.md#a02-security-misconfiguration) | 6 of 7 | 3 of 5 | 2 of 3 | [Configuration](#checks-outside-application-code) |
| API9 Improper Inventory Management | — | · | · | · | [`routes.go`](../../kits/go/templates/routes/routes.go) lists every route of a Go service, and its test knocks on each one |
| API10 Unsafe Consumption of APIs | [tls-off](samples.md#tls-off), [plain-http](samples.md#plain-http), [deserialize](samples.md#deserialize) | 3 of 3 | 3 of 3 | 0 of 1 | — |

## OWASP Top 10 for Agentic Applications 2026

Source: [genai.owasp.org](https://genai.owasp.org/wp-content/uploads/2026/11/OWASP-Top-10-for-Agentic-Applications-2026-12.6-1-1.pdf). Names read from search excerpts of the PDF.

| Name on the list | Samples | TypeScript | Go | Blood | Elsewhere |
| --- | --- | --- | --- | --- | --- |
| ASI01 Agent Goal Hijack | [prompt-injection](samples.md#prompt-injection) | 0 of 1 | 0 of 1 | 0 of 1 | — |
| ASI02 Tool Misuse and Exploitation | [mcp-tool](samples.md#mcp-tool), [model-output](samples.md#model-output) | 2 of 2 | 2 of 2 | 0 of 1 | — |
| ASI03 Identity and Privilege Abuse | — | · | · | · | [`settings.json`](../../kits/repo/claude/settings.json) (commands that an agent may not run) |
| ASI04 Agentic Supply Chain Vulnerabilities | — | · | · | · | [Supply chain](#checks-outside-application-code) |
| ASI05 Unexpected Code Execution (RCE) | [mcp-tool](samples.md#mcp-tool), [model-output](samples.md#model-output), [eval](samples.md#eval), [dynamic-import](samples.md#dynamic-import) | 4 of 4 | 3 of 3 | 0 of 1 | — |
| ASI06 Memory and Context Poisoning | — | · | · | · | [Hidden text](#checks-outside-application-code) |
| ASI07 Insecure Inter-Agent Communication | — | · | · | · | Not covered |
| ASI08 Cascading Failures | — | · | · | · | Not covered |
| ASI09 Human-Agent Trust Exploitation | — | · | · | · | Not covered |
| ASI10 Rogue Agents | — | · | · | · | [Weakened checks](#checks-outside-application-code) |

## CWE Top 25 2026

Source: [cwe.mitre.org](https://cwe.mitre.org/top25/archive/2026/2026_cwe_top25.html). In rank order.

| Name on the list | Samples | TypeScript | Go | Blood | Elsewhere |
| --- | --- | --- | --- | --- | --- |
| CWE-79 Cross-site scripting | [html](samples.md#html), [html-escape-hatch](samples.md#html-escape-hatch), [dom-xss](samples.md#dom-xss), [react-html](samples.md#react-html), [js-url](samples.md#js-url) | 5 of 5 | 2 of 2 | 2 of 2 | — |
| CWE-78 OS command injection | [shell](samples.md#shell), [option](samples.md#option), [model-output](samples.md#model-output), [mcp-tool](samples.md#mcp-tool) | 4 of 4 | 4 of 4 | 2 of 3 | — |
| CWE-89 SQL injection | [sql-request](samples.md#sql-request), [sql-direct](samples.md#sql-direct), [sql-append](samples.md#sql-append), [sql-helper](samples.md#sql-helper), [sql-wrapper](samples.md#sql-wrapper), [sql-order](samples.md#sql-order) | 6 of 6 | 6 of 6 | 6 of 6 | — |
| CWE-306 Missing authentication for a critical function | [no-auth](samples.md#no-auth), [debug-route](samples.md#debug-route) | 1 of 2 | 0 of 2 | 0 of 1 | — |
| CWE-284 Improper access control | [no-auth](samples.md#no-auth), [owner](samples.md#owner), [no-return](samples.md#no-return), [mass-assign](samples.md#mass-assign) | 2 of 4 | 2 of 4 | 2 of 4 | — |
| CWE-94 Code injection | [eval](samples.md#eval), [template](samples.md#template), [dynamic-import](samples.md#dynamic-import) | 2 of 2 | 2 of 2 | · | — |
| CWE-22 Path traversal | [path](samples.md#path), [upload](samples.md#upload), [zip-slip](samples.md#zip-slip) | 2 of 2 | 3 of 3 | 2 of 2 | — |
| CWE-502 Deserialization of untrusted data | [deserialize](samples.md#deserialize) | 1 of 1 | 1 of 1 | · | — |
| CWE-416 Use after free | [memory](samples.md#memory) | · | 1 of 1 | · | — |
| CWE-862 Missing authorization | [no-auth](samples.md#no-auth), [owner](samples.md#owner) | 0 of 2 | 0 of 2 | 0 of 2 | — |
| CWE-20 Improper input validation | [operator](samples.md#operator), [nosql](samples.md#nosql), [mass-assign](samples.md#mass-assign), [negative-amount](samples.md#negative-amount) | 3 of 4 | 1 of 2 | 1 of 2 | — |
| CWE-787 Out-of-bounds write | [memory](samples.md#memory) | · | 1 of 1 | · | — |
| CWE-918 Server-side request forgery | [ssrf](samples.md#ssrf) | 1 of 1 | 1 of 1 | 1 of 1 | — |
| CWE-287 Improper authentication | [jwt-no-expiry](samples.md#jwt-no-expiry), [jwt-unverified](samples.md#jwt-unverified), [oauth-state](samples.md#oauth-state), [dropped-check](samples.md#dropped-check) | 4 of 4 | 3 of 3 | 2 of 2 | — |
| CWE-434 Upload of a dangerous file | [upload](samples.md#upload) | 1 of 1 | 1 of 1 | 1 of 1 | — |
| CWE-122 Heap-based buffer overflow | [memory](samples.md#memory) | · | 1 of 1 | · | — |
| CWE-288 Authentication bypass by another path | [no-return](samples.md#no-return), [fail-open](samples.md#fail-open) | 2 of 2 | 2 of 2 | 2 of 2 | — |
| CWE-269 Improper privilege management | [mass-assign](samples.md#mass-assign) | 1 of 1 | 1 of 1 | 1 of 1 | Also [`roles.sql`](../../kits/sql/templates/roles.sql) and [`final-user`](../../kits/docker/RULES.md#final-user) |
| CWE-121 Stack-based buffer overflow | [memory](samples.md#memory) | · | 1 of 1 | · | — |
| CWE-125 Out-of-bounds read | [memory](samples.md#memory) | · | 1 of 1 | · | — |
| CWE-200 Exposure of sensitive information | [error-text](samples.md#error-text), [log-secret](samples.md#log-secret), [debug-route](samples.md#debug-route), [user-enumeration](samples.md#user-enumeration) | 3 of 4 | 2 of 4 | 2 of 3 | — |
| CWE-863 Incorrect authorization | [owner](samples.md#owner), [origin](samples.md#origin) | 1 of 2 | 1 of 2 | 1 of 2 | — |
| CWE-693 Protection mechanism failure | [tls-off](samples.md#tls-off), [headers](samples.md#headers), [clickjacking](samples.md#clickjacking), [dropped-check](samples.md#dropped-check), [fail-open](samples.md#fail-open) | 4 of 5 | 4 of 5 | 3 of 4 | — |
| CWE-77 Command injection | [shell](samples.md#shell), [option](samples.md#option), [model-output](samples.md#model-output), [mcp-tool](samples.md#mcp-tool) | 4 of 4 | 4 of 4 | 2 of 3 | — |
| CWE-98 PHP file inclusion | [dynamic-import](samples.md#dynamic-import) | 1 of 1 | 1 of 1 | · | PHP by name; the sample loads a module that the caller names |

## PortSwigger Web Security Academy, all topics

Source: [portswigger.net](https://portswigger.net/web-security/all-topics). The page also lists "Essential skills", which is no attack.

| Name on the list | Samples | TypeScript | Go | Blood | Elsewhere |
| --- | --- | --- | --- | --- | --- |
| SQL injection | [sql-request](samples.md#sql-request), [sql-direct](samples.md#sql-direct), [sql-append](samples.md#sql-append), [sql-helper](samples.md#sql-helper), [sql-wrapper](samples.md#sql-wrapper), [sql-order](samples.md#sql-order) | 6 of 6 | 6 of 6 | 6 of 6 | — |
| Authentication | [brute-force](samples.md#brute-force), [user-enumeration](samples.md#user-enumeration), [fast-hash](samples.md#fast-hash) | 1 of 3 | 1 of 3 | 1 of 2 | — |
| Path traversal | [path](samples.md#path), [zip-slip](samples.md#zip-slip) | 1 of 1 | 2 of 2 | 1 of 1 | — |
| Command injection | [shell](samples.md#shell), [option](samples.md#option) | 2 of 2 | 2 of 2 | 2 of 2 | — |
| Business logic vulnerabilities | [negative-amount](samples.md#negative-amount) | 0 of 1 | 0 of 1 | 0 of 1 | — |
| Information disclosure | [error-text](samples.md#error-text), [debug-route](samples.md#debug-route), [log-secret](samples.md#log-secret) | 3 of 3 | 2 of 3 | 2 of 2 | — |
| Access control | [no-auth](samples.md#no-auth), [owner](samples.md#owner), [no-return](samples.md#no-return) | 1 of 3 | 1 of 3 | 1 of 3 | — |
| File upload vulnerabilities | [upload](samples.md#upload), [body-limit](samples.md#body-limit) | 1 of 2 | 2 of 2 | 1 of 1 | — |
| Race conditions | [race](samples.md#race) | 1 of 1 | 1 of 1 | 1 of 1 | — |
| Server-side request forgery (SSRF) | [ssrf](samples.md#ssrf) | 1 of 1 | 1 of 1 | 1 of 1 | — |
| XXE injection | [xxe](samples.md#xxe) | 1 of 1 | · | · | — |
| NoSQL injection | [nosql](samples.md#nosql), [operator](samples.md#operator) | 2 of 2 | · | · | — |
| API testing | [mass-assign](samples.md#mass-assign) | 1 of 1 | 1 of 1 | 1 of 1 | — |
| Web cache deception | [cache](samples.md#cache) | 1 of 1 | 1 of 1 | 1 of 1 | — |
| Cross-site scripting (XSS) | [html](samples.md#html), [html-escape-hatch](samples.md#html-escape-hatch), [dom-xss](samples.md#dom-xss), [react-html](samples.md#react-html), [js-url](samples.md#js-url) | 5 of 5 | 2 of 2 | 2 of 2 | — |
| Cross-site request forgery (CSRF) | [csrf](samples.md#csrf) | 0 of 1 | 0 of 1 | 0 of 1 | — |
| Cross-origin resource sharing (CORS) | [cors](samples.md#cors), [origin](samples.md#origin) | 2 of 2 | 2 of 2 | 2 of 2 | — |
| Clickjacking | [clickjacking](samples.md#clickjacking) | 0 of 1 | 0 of 1 | 0 of 1 | — |
| DOM-based vulnerabilities | [dom-xss](samples.md#dom-xss), [js-url](samples.md#js-url), [post-message](samples.md#post-message) | 3 of 3 | · | · | — |
| WebSockets | [websocket](samples.md#websocket) | 1 of 1 | 1 of 1 | · | — |
| Insecure deserialization | [deserialize](samples.md#deserialize) | 1 of 1 | 1 of 1 | · | — |
| MCP server vulnerabilities | [mcp-tool](samples.md#mcp-tool) | 1 of 1 | 1 of 1 | · | — |
| Web LLM attacks | [prompt-injection](samples.md#prompt-injection), [model-output](samples.md#model-output) | 1 of 2 | 1 of 2 | 0 of 2 | — |
| GraphQL API vulnerabilities | [graphql](samples.md#graphql) | 0 of 1 | · | · | — |
| Server-side template injection | [template](samples.md#template) | · | 1 of 1 | · | — |
| Web cache poisoning | [cache-poisoning](samples.md#cache-poisoning) | 1 of 1 | 1 of 1 | 1 of 1 | — |
| HTTP Host header attacks | [host-header](samples.md#host-header) | 1 of 1 | 1 of 1 | 1 of 1 | — |
| HTTP request smuggling | [smuggling](samples.md#smuggling) | 1 of 1 | · | · | — |
| OAuth authentication | [oauth-state](samples.md#oauth-state) | 1 of 1 | · | · | — |
| JWT attacks | [jwt-no-expiry](samples.md#jwt-no-expiry), [jwt-unverified](samples.md#jwt-unverified), [secret-literal](samples.md#secret-literal) | 3 of 3 | 3 of 3 | 2 of 2 | — |
| Prototype pollution | [proto](samples.md#proto) | 1 of 1 | · | · | — |

## Fortinet, types of cyber attacks

Source: [fortinet.com](https://www.fortinet.com/resources/cyberglossary/types-of-cyber-attacks).

| Name on the list | Samples | TypeScript | Go | Blood | Elsewhere |
| --- | --- | --- | --- | --- | --- |
| DoS and DDoS attacks | [body-limit](samples.md#body-limit), [redos](samples.md#redos), [graphql](samples.md#graphql) | 1 of 3 | 1 of 1 | · | The samples are one request that costs too much. A flood is stopped in front of the service |
| MITM attacks | [tls-off](samples.md#tls-off), [plain-http](samples.md#plain-http) | 2 of 2 | 2 of 2 | 0 of 1 | — |
| Phishing attacks | — | · | · | · | Aimed at a person. No check of a repository sees it |
| Whale-phishing attacks | — | · | · | · | Aimed at a person. No check of a repository sees it |
| Spear-phishing attacks | — | · | · | · | Aimed at a person. No check of a repository sees it |
| Ransomware | — | · | · | · | Runs on a device. No check of a repository sees it |
| Password attacks | [brute-force](samples.md#brute-force), [fast-hash](samples.md#fast-hash) | 1 of 2 | 1 of 2 | 1 of 1 | — |
| SQL injection attacks | [sql-request](samples.md#sql-request), [sql-direct](samples.md#sql-direct), [sql-append](samples.md#sql-append), [sql-helper](samples.md#sql-helper), [sql-wrapper](samples.md#sql-wrapper), [sql-order](samples.md#sql-order) | 6 of 6 | 6 of 6 | 6 of 6 | — |
| URL interpretation | [no-auth](samples.md#no-auth), [owner](samples.md#owner) | 0 of 2 | 0 of 2 | 0 of 2 | — |
| DNS spoofing | [tls-off](samples.md#tls-off) | 1 of 1 | 1 of 1 | · | Happens in the network. The certificate check is what notices it |
| Session hijacking | [headers](samples.md#headers), [token-storage](samples.md#token-storage) | 2 of 2 | 1 of 1 | 1 of 1 | — |
| Brute force attacks | [brute-force](samples.md#brute-force), [weak-random](samples.md#weak-random) | 1 of 2 | 1 of 2 | 1 of 1 | — |
| Web attacks | [csrf](samples.md#csrf), [mass-assign](samples.md#mass-assign) | 1 of 2 | 1 of 2 | 1 of 2 | The page names CSRF and parameter tampering |
| Insider threats | — | · | · | · | [Weakened checks](#checks-outside-application-code) |
| Trojan horses | — | · | · | · | [Supply chain](#checks-outside-application-code) |
| Drive-by attacks | [html](samples.md#html), [html-escape-hatch](samples.md#html-escape-hatch), [dom-xss](samples.md#dom-xss), [react-html](samples.md#react-html), [js-url](samples.md#js-url) | 5 of 5 | 2 of 2 | 2 of 2 | Runs on the visitor's device. The samples are how a script gets into the page |
| XSS attacks | [html](samples.md#html), [html-escape-hatch](samples.md#html-escape-hatch), [dom-xss](samples.md#dom-xss), [react-html](samples.md#react-html), [js-url](samples.md#js-url) | 5 of 5 | 2 of 2 | 2 of 2 | — |
| Eavesdropping attacks | [tls-off](samples.md#tls-off), [plain-http](samples.md#plain-http) | 2 of 2 | 2 of 2 | 0 of 1 | — |
| Birthday attack | [weak-hash](samples.md#weak-hash) | 1 of 1 | 1 of 1 | 1 of 1 | — |
| Malware attack | — | · | · | · | [Supply chain](#checks-outside-application-code) |

## Trend, types of cyber attacks

Source: [trendaisecurity.com](https://www.trendaisecurity.com/en/what-is/cyber-attack/types-of-cyber-attacks).

| Name on the list | Samples | TypeScript | Go | Blood | Elsewhere |
| --- | --- | --- | --- | --- | --- |
| Malware attacks | — | · | · | · | [Supply chain](#checks-outside-application-code) |
| Phishing and spear phishing | — | · | · | · | Aimed at a person. No check of a repository sees it |
| Denial of Service (DoS) and Distributed Denial of Service (DDoS) | [body-limit](samples.md#body-limit), [redos](samples.md#redos), [graphql](samples.md#graphql) | 1 of 3 | 1 of 1 | · | The samples are one request that costs too much. A flood is stopped in front of the service |
| Man-in-the-Middle (MitM) attacks | [tls-off](samples.md#tls-off), [plain-http](samples.md#plain-http) | 2 of 2 | 2 of 2 | 0 of 1 | — |
| SQL Injection | [sql-request](samples.md#sql-request), [sql-direct](samples.md#sql-direct), [sql-append](samples.md#sql-append), [sql-helper](samples.md#sql-helper), [sql-wrapper](samples.md#sql-wrapper), [sql-order](samples.md#sql-order) | 6 of 6 | 6 of 6 | 6 of 6 | — |
| Zero-day exploits | — | · | · | · | Unknown by definition, so no list of known flaws has it |
| Ransomware attacks | — | · | · | · | Runs on a device. No check of a repository sees it |
| Supply chain attack | — | · | · | · | [Supply chain](#checks-outside-application-code) |
| Cross-Site Scripting (XSS) | [html](samples.md#html), [html-escape-hatch](samples.md#html-escape-hatch), [dom-xss](samples.md#dom-xss), [react-html](samples.md#react-html), [js-url](samples.md#js-url) | 5 of 5 | 2 of 2 | 2 of 2 | — |
| Social engineering attacks | — | · | · | · | Aimed at a person. No check of a repository sees it |
| Whaling attacks | — | · | · | · | Aimed at a person. No check of a repository sees it |
| Trojan horses | — | · | · | · | [Supply chain](#checks-outside-application-code) |
| Watering hole attack | — | · | · | · | Aimed at a site that the victim visits. No check of the victim's repository sees it |
| Advanced Persistent Threats (APTs) | — | · | · | · | A group with many attacks, not one attack |
| IoT-based attacks | — | · | · | · | Runs on a device. No check of a repository sees it |

## Cloudflare, common cyber attacks

Source: [cloudflare.com](https://www.cloudflare.com/learning/security/threats/common-cyber-attacks/). The page answers 403 to a program. Its ten headings come from a search excerpt.

| Name on the list | Samples | TypeScript | Go | Blood | Elsewhere |
| --- | --- | --- | --- | --- | --- |
| Phishing | — | · | · | · | Aimed at a person. No check of a repository sees it |
| DoS/DDoS | [body-limit](samples.md#body-limit), [redos](samples.md#redos), [graphql](samples.md#graphql) | 1 of 3 | 1 of 1 | · | The samples are one request that costs too much. A flood is stopped in front of the service |
| Ransomware | — | · | · | · | Runs on a device. No check of a repository sees it |
| Account takeover | [brute-force](samples.md#brute-force), [user-enumeration](samples.md#user-enumeration), [fast-hash](samples.md#fast-hash), [headers](samples.md#headers), [token-storage](samples.md#token-storage), [oauth-state](samples.md#oauth-state) | 4 of 6 | 2 of 4 | 2 of 3 | — |
| SQL injection | [sql-request](samples.md#sql-request), [sql-direct](samples.md#sql-direct), [sql-append](samples.md#sql-append), [sql-helper](samples.md#sql-helper), [sql-wrapper](samples.md#sql-wrapper), [sql-order](samples.md#sql-order) | 6 of 6 | 6 of 6 | 6 of 6 | — |
| XSS and CSRF | [html](samples.md#html), [html-escape-hatch](samples.md#html-escape-hatch), [dom-xss](samples.md#dom-xss), [react-html](samples.md#react-html), [js-url](samples.md#js-url), [csrf](samples.md#csrf) | 5 of 6 | 2 of 3 | 2 of 3 | — |
| Insider threats | — | · | · | · | [Weakened checks](#checks-outside-application-code) |
| Supply chain attacks | — | · | · | · | [Supply chain](#checks-outside-application-code) |
| Vulnerability exploits | — | · | · | · | [Supply chain](#checks-outside-application-code) |
| On-path attacks | [tls-off](samples.md#tls-off), [plain-http](samples.md#plain-http) | 2 of 2 | 2 of 2 | 0 of 1 | — |

## Security Attacks like CSRF, XSS, SQL Injection (Medium)

Source: [medium.com](https://medium.com/@raushan1156/security-attacks-like-csrf-xss-sql-injection-41435a6f8338). The page answers 403 to a program. Its three attacks come from its title and a search excerpt.

| Name on the list | Samples | TypeScript | Go | Blood | Elsewhere |
| --- | --- | --- | --- | --- | --- |
| CSRF | [csrf](samples.md#csrf) | 0 of 1 | 0 of 1 | 0 of 1 | — |
| XSS | [html](samples.md#html), [html-escape-hatch](samples.md#html-escape-hatch), [dom-xss](samples.md#dom-xss), [react-html](samples.md#react-html), [js-url](samples.md#js-url) | 5 of 5 | 2 of 2 | 2 of 2 | — |
| SQL Injection | [sql-request](samples.md#sql-request), [sql-direct](samples.md#sql-direct), [sql-append](samples.md#sql-append), [sql-helper](samples.md#sql-helper), [sql-wrapper](samples.md#sql-wrapper), [sql-order](samples.md#sql-order) | 6 of 6 | 6 of 6 | 6 of 6 | — |

## Checks outside application code

| Name | What there is |
| --- | --- |
| Supply chain | [`check-deps.ts`](../../kits/repo/verify/check-deps.ts) admits registry versions only. [`pnpm-workspace.yaml`](../../kits/typescript/templates/pnpm-workspace.yaml) waits a day before it takes a new release and runs no build scripts. [`security.yml`](../../kits/github-actions/templates/security.yml) runs `osv-scanner` and `pnpm audit signatures`. Pins: [`pin-parity`](../../kits/github-actions/RULES.md#pin-parity) for actions, [`pinned-image`](../../kits/docker/RULES.md#pinned-image) for images, [`module-source-pin`](../../kits/terraform/RULES.md#module-source-pin) for modules |
| Configuration | The rules for [Docker](../../kits/docker/RULES.md), [Kubernetes](../../kits/kubernetes/RULES.md), [Terraform](../../kits/terraform/RULES.md), [SQL](../../kits/sql/RULES.md) and [GitHub Actions](../../kits/github-actions/RULES.md) |
| Weakened checks | [`check-diff-integrity.ts`](../../kits/repo/verify/check-diff-integrity.ts) lists what a branch takes away from its own checks. The [`pre-push` and `commit-msg` hooks](../../kits/repo/githooks) read what is about to leave the machine |
| Hidden text | [`check-unicode.ts`](../../kits/repo/verify/check-unicode.ts) refuses characters that a reviewer can't see |
