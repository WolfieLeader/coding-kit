import { createTester, getRule } from "./rule-tester.ts";

const tester = createTester("tsx");

const STORE = 'import AsyncStorage from "@react-native-async-storage/async-storage";';
const MMKV = 'import { createMMKV } from "react-native-mmkv";';

tester.run("react-native-security", getRule("react-native-security"), {
  valid: [
    `${STORE} await AsyncStorage.setItem("theme", theme);`,
    // Neither opens an account: what a phone gets notifications by, and whether there is a token.
    `${STORE} await AsyncStorage.setItem("push_token", token);`,
    `${STORE} await AsyncStorage.setItem("devicePushToken", deviceToken);`,
    `${STORE} await AsyncStorage.setItem(PUSH_NOTIFICATION_TOKEN, token);`,
    `${STORE} await AsyncStorage.setItem("hasToken", String(Boolean(token)));`,
    `${STORE} await AsyncStorage.setItem("session", JSON.stringify({ user, token: null }));`,
    `${STORE} await AsyncStorage.removeItem("accessToken");`,
    `${STORE} await AsyncStorage.multiSet([["theme", theme], ["locale", locale]]);`,
    'import * as SecureStore from "expo-secure-store"; await SecureStore.setItemAsync("accessToken", accessToken);',
    // Encrypted, or in a store that another file makes.
    `${MMKV} const storage = createMMKV({ id: "auth", encryptionKey: key }); storage.set("accessToken", accessToken);`,
    `${MMKV} const storage = createMMKV(options); storage.set("accessToken", accessToken);`,
    `${MMKV} const storage = createMMKV({ ...options }); storage.set("accessToken", accessToken);`,
    'import { storage } from "./storage"; storage.set("accessToken", accessToken);',
    `${MMKV} const storage = createMMKV(); storage.set("theme", theme); new Map().set("accessToken", accessToken);`,
    // A store of the same name.
    'import { AsyncStorage } from "./encrypted"; AsyncStorage.setItem("accessToken", accessToken);',
    `${STORE} function save(AsyncStorage: Store) { AsyncStorage.setItem("accessToken", accessToken); }`,
    `${MMKV} function open(encryptionKey: string) { const storage = createMMKV({ id: "auth", encryptionKey }); storage.set("accessToken", accessToken); }`,
    `${MMKV} const storage = createMMKV({ encryptionKey: "", ...options }); storage.set("accessToken", accessToken);`,
    // A hook on a store that another file makes, and one on a key that opens no account.
    'import { useMMKVString } from "react-native-mmkv"; import { storage } from "./storage"; function A() { return useMMKVString("accessToken", storage); }',
    'import { useMMKVString } from "react-native-mmkv"; function A() { return useMMKVString("theme"); }',
    'import { useAsyncStorage } from "@react-native-async-storage/async-storage"; function A() { return useAsyncStorage("theme"); }',
    `${STORE} const payload = { user, token: undefined }; await AsyncStorage.setItem("session", JSON.stringify(payload));`,
    // Whether there is a token, and not which.
    `${STORE} const isLoggedIn = accessToken !== null; await AsyncStorage.setItem("loggedIn", String(isLoggedIn));`,
    `${STORE} const isLoggedIn = !!accessToken; await AsyncStorage.setItem("loggedIn", String(isLoggedIn));`,
    `${STORE} const kind = typeof accessToken; await AsyncStorage.setItem("kind", kind);`,
    `${STORE} const state = accessToken ? "in" : "out"; await AsyncStorage.setItem("state", state);`,
    `${STORE} await AsyncStorage.setItem("state", accessToken && user.id);`,
    `${STORE} await AsyncStorage.setItem("session", JSON.stringify({ user, token: accessToken !== null }));`,
    `${STORE} const digest = hash(accessToken); await AsyncStorage.setItem("session", JSON.stringify(digest));`,
  ],
  invalid: [
    `${STORE} await AsyncStorage.setItem("accessToken", token);`,
    `${STORE} await AsyncStorage.setItem("session", accessToken);`,
    `${STORE} await AsyncStorage.setItem("session", JSON.stringify({ user, refreshToken }));`,
    `${STORE} const KEY = "refresh_token"; await AsyncStorage.mergeItem(KEY, value);`,
    `${STORE} await AsyncStorage.multiSet([["theme", theme], ["password", password]]);`,
    'import { createAsyncStorage } from "@react-native-async-storage/async-storage"; const db = createAsyncStorage("app"); await db.setMany({ theme, jwt });',
    'import { createAsyncStorage } from "@react-native-async-storage/async-storage"; createAsyncStorage("app").setItem("jwt", jwt);',
    `${MMKV} const storage = createMMKV(); storage.set("accessToken", accessToken);`,
    `${MMKV} const storage = createMMKV({ id: "auth" }); storage.set("session", refreshToken);`,
    'import { MMKV } from "react-native-mmkv"; export const storage = new MMKV(); storage.set("jwt", jwt);',
    // An empty key is none: MMKV asks for its length.
    `${MMKV} const storage = createMMKV({ id: "auth", encryptionKey: "" }); storage.set("accessToken", accessToken);`,
    `${MMKV} const storage = createMMKV({ id: "auth", encryptionKey: undefined }); storage.set("accessToken", accessToken);`,
    `${MMKV} const KEY = ""; const storage = createMMKV({ ...options, encryptionKey: KEY }); storage.set("accessToken", accessToken);`,
    `${STORE} const payload = { user, accessToken }; await AsyncStorage.setItem("session", JSON.stringify(payload));`,
    `${STORE} const text = JSON.stringify({ user, accessToken }); await AsyncStorage.setItem("session", text);`,
    `${STORE} const text = isNew ? accessToken : ""; await AsyncStorage.setItem("session", text);`,
    `${STORE} const text = "Bearer " + accessToken; await AsyncStorage.setItem("session", text);`,
    `${STORE} const text = accessToken ?? ""; await AsyncStorage.setItem("session", text);`,
    `${STORE} const pair = ["password", password]; await AsyncStorage.multiSet([...others, pair]);`,
    `${STORE} const secrets = [["password", password]]; await AsyncStorage.multiSet([["theme", theme], ...secrets]);`,
    'import { createAsyncStorage } from "@react-native-async-storage/async-storage"; const session = { jwt }; await createAsyncStorage("app").setMany({ theme, ...session });',
    'import * as AS from "@react-native-async-storage/async-storage"; await AS.default.setItem("accessToken", accessToken);',
    'import { useAsyncStorage } from "@react-native-async-storage/async-storage"; function A() { const { setItem } = useAsyncStorage("accessToken"); }',
    'import { useMMKVString } from "react-native-mmkv"; function A() { const [token, setToken] = useMMKVString("accessToken"); }',
    'import { createMMKV, useMMKVObject } from "react-native-mmkv"; const storage = createMMKV(); function A() { return useMMKVObject("refresh_token", storage); }',
  ].map((code) => ({ code, errors: [{ messageId: "tokenInStorage" }] })),
});

tester.run("react-native-security (a key that ships with the app)", getRule("react-native-security"), {
  valid: [`${MMKV} const storage = createMMKV({ encryptionKey: "k-4821" }); storage.set("theme", theme);`],
  invalid: [
    `${MMKV} const storage = createMMKV({ id: "auth", encryptionKey: "k-4821" }); storage.set("accessToken", accessToken);`,
    `${MMKV} const KEY = "k-4821"; const storage = createMMKV({ encryptionKey: KEY }); storage.set("accessToken", accessToken);`,
    `${MMKV} const storage = createMMKV({ encryptionKey: isDev ? "k-1" : "k-2" }); storage.set("accessToken", accessToken);`,
    'import { MMKV, useMMKVString } from "react-native-mmkv"; const storage = new MMKV({ id: "auth", encryptionKey: `k-4821` }); function A() { return useMMKVString("accessToken", storage); }',
  ].map((code) => ({ code, errors: [{ messageId: "shippedKey" }] })),
});

const LINKING = 'import { Linking } from "react-native";';
const PARAMS = 'import { useLocalSearchParams } from "expo-router";';
/** A URL from outside that opens when a pattern lets it through. */
const opensWhen = (pattern: string): string =>
  `${LINKING} ${PARAMS} function A() { const { url } = useLocalSearchParams(); if (${pattern}.test(url)) Linking.openURL(url); }`;

tester.run("react-native-security (patterns that pin a scheme)", getRule("react-native-security"), {
  valid: [
    String.raw`/^(https?:\/\/(www\.)?example\.com)/`,
    String.raw`/^((http|https):\/\/)/`,
    String.raw`/^(http(s)?:\/\/)/`,
    "/^[hH]ttps:/",
    "/^(?:https?|mailto|tel):/i",
    String.raw`/^(?<scheme>https)\:/`,
    "/^(?=https:)/",
    "/^h{1}t{2}ps?:/",
    "/^$|^https:/",
    "/^(?:web[+-])*https:/",
    String.raw`/^\/settings/`,
  ].map(opensWhen),
  invalid: [
    String.raw`/^(https?:\/\/)?[\w.-]+/`,
    "/^(https:|[a-z]+:)/",
    "/^(?:https:|.*)/",
    "/^(?:https:)*/",
    "/^(?:https:){0,1}/",
    "/^(?:|https:)/",
    "/^(?!javascript:)/",
    "/^[^:]+:/",
    "/^[a-z]+:/",
    String.raw`/^\w+:/`,
    "/(?:^|x)https:/",
    "/^https:/m",
    "/^https?/",
  ].map((pattern) => ({ code: opensWhen(pattern), errors: [{ messageId: "openedUrl" }] })),
});

tester.run("react-native-security (opened URLs)", getRule("react-native-security"), {
  valid: [
    `${LINKING} Linking.openURL("https://example.com");`,
    `${LINKING} Linking.openURL(HELP_URL);`,
    `${LINKING} Linking.openSettings();`,
    // The code picks the scheme.
    `${LINKING} ${PARAMS} function A() { const { phone } = useLocalSearchParams(); Linking.openURL(\`tel:\${phone}\`); }`,
    `${LINKING} ${PARAMS} function A() { const { id } = useLocalSearchParams(); Linking.openURL("https://example.com/" + id); }`,
    `${LINKING} ${PARAMS} function A() { const { phone } = useLocalSearchParams(); const url = "tel:" + phone; Linking.openURL(url); }`,
    // Another file decides about it.
    `${LINKING} function open(item: Item) { Linking.openURL(item.url); }`,
    // The scheme was checked.
    `${LINKING} ${PARAMS} function A() { const { url } = useLocalSearchParams(); if (!url.startsWith("https://")) return; Linking.openURL(url); }`,
    `${LINKING} ${PARAMS} function A() { const { url } = useLocalSearchParams(); if (/^https?:/.test(url)) Linking.openURL(url); }`,
    `${LINKING} ${PARAMS} function A() { const { url } = useLocalSearchParams(); if (url.match(/^https:/)) Linking.openURL(url); }`,
    `${LINKING} ${PARAMS} function A() { const { url } = useLocalSearchParams(); const parsed = new URL(url); if (parsed.protocol !== "https:") return; Linking.openURL(url); }`,
    `${LINKING} ${PARAMS} function A() { const { url } = useLocalSearchParams(); const { protocol } = new URL(url); if (SCHEMES.has(protocol)) Linking.openURL(url); }`,
    `${LINKING} ${PARAMS} function A() { const { url } = useLocalSearchParams(); return isHttpUrl(url) ? Linking.openURL(url) : null; }`,
    `${LINKING} ${PARAMS} function A() { const { url } = useLocalSearchParams(); Linking.openURL(safeUrl(url)); }`,
    `${LINKING} ${PARAMS} function A() { const { next } = useLocalSearchParams(); Linking.openURL(next === "terms" ? TERMS : PRIVACY); }`,
    `${LINKING} import { WebView } from "react-native-webview"; const a = <WebView source={{ uri }} onShouldStartLoadWithRequest={(request) => { if (request.url.startsWith("https://")) Linking.openURL(request.url); return false; }} />;`,
    // The URL that was parsed for the check is the one that opens.
    `${LINKING} ${PARAMS} function A() { const { url } = useLocalSearchParams(); const parsed = new URL(url); if (parsed.protocol !== "https:") return; Linking.openURL(parsed.href); }`,
    `${LINKING} ${PARAMS} function A() { const { url } = useLocalSearchParams(); const parsed = new URL(url); if (parsed.protocol !== "https:") return; Linking.openURL(parsed.toString()); }`,
    `${LINKING} ${PARAMS} function A() { const { url } = useLocalSearchParams(); if (!url.startsWith("https://")) return; Linking.openURL(new URL(url).href); }`,
    `${LINKING} ${PARAMS} function A() { const { url } = useLocalSearchParams(); const parsed = new URL(url); if (parsed.origin === "https://example.com") Linking.openURL(url); }`,
    `${LINKING} ${PARAMS} function A() { const { url } = useLocalSearchParams(); const parsed = new URL(url); switch (parsed.protocol) { case "https:": Linking.openURL(url); break; default: } }`,
    // Other ways to ask for the scheme.
    `${LINKING} ${PARAMS} function A() { const { url } = useLocalSearchParams(); if (url.toLowerCase().startsWith("https:")) Linking.openURL(url); }`,
    `${LINKING} ${PARAMS} function A() { const { url } = useLocalSearchParams(); if (url.indexOf("https://") === 0) Linking.openURL(url); }`,
    `${LINKING} ${PARAMS} function A() { const { url } = useLocalSearchParams(); if (url.slice(0, 8) === "https://") Linking.openURL(url); }`,
    `${LINKING} ${PARAMS} function A() { const { url } = useLocalSearchParams(); if (/^(?:https?|mailto):/i.test(url)) Linking.openURL(url); }`,
    `${LINKING} ${PARAMS} function A() { const { url } = useLocalSearchParams(); if (/^https:|^mailto:/.test(url)) Linking.openURL(url); }`,
    `${LINKING} ${PARAMS} function A() { const { url } = useLocalSearchParams(); if (PREFIXES.some((prefix) => url.startsWith(prefix))) Linking.openURL(url); }`,
    `${LINKING} ${PARAMS} function A() { const { url } = useLocalSearchParams(); if (url.startsWith(SITE)) Linking.openURL(url); }`,
    `${LINKING} ${PARAMS} function A() { const { url } = useLocalSearchParams(); if (url.match(WEB_URL)) Linking.openURL(url); }`,
    `${LINKING} Linking.addEventListener("url", ({ url }) => { if (url.startsWith("https://")) Linking.openURL(url); });`,
    `${LINKING} Linking.addEventListener("url", ({ url }) => router.push(parse(url)));`,
    `${LINKING} Linking.getInitialURL().then((url) => { if (url?.startsWith("https://")) Linking.openURL(url); });`,
    // Another event, and another promise.
    `${LINKING} button.addEventListener("click", ({ url }) => Linking.openURL(url));`,
    `${LINKING} loadLink().then((url) => Linking.openURL(url));`,
    // Not the phone's.
    `${PARAMS} function A() { const { url } = useLocalSearchParams(); player.openURL(url); }`,
    `import { Linking } from "./linking"; ${PARAMS} function A() { const { url } = useLocalSearchParams(); Linking.openURL(url); }`,
  ],
  invalid: [
    `${LINKING} ${PARAMS} function A() { const { url } = useLocalSearchParams(); Linking.openURL(url); }`,
    `${LINKING} ${PARAMS} function A() { const params = useLocalSearchParams<{ url: string }>(); Linking.openURL(params.url); }`,
    `${LINKING} ${PARAMS} function A() { const { url } = useLocalSearchParams(); Linking.openURL(decodeURIComponent(String(url))); }`,
    `${LINKING} ${PARAMS} function A() { const { url = HOME } = useLocalSearchParams(); Linking.openURL(url ?? HOME); }`,
    `import * as Linking from "expo-linking"; import { useGlobalSearchParams } from "expo-router"; function A() { const { url } = useGlobalSearchParams(); Linking.openURL(\`\${url}\`); }`,
    `import { openURL } from "expo-linking"; ${PARAMS} function A() { const { url } = useLocalSearchParams(); openURL(url); }`,
    // It says whether an app would open the URL, and not whether that is safe.
    `${LINKING} ${PARAMS} async function A() { const { url } = useLocalSearchParams(); if (await Linking.canOpenURL(url)) Linking.openURL(url); }`,
    `${LINKING} ${PARAMS} async function A() { const { url } = useLocalSearchParams(); const isSupported = await Linking.canOpenURL(url); if (isSupported) await Linking.openURL(url); }`,
    `${LINKING} ${PARAMS} function A() { const { url } = useLocalSearchParams(); if (!url) return; Linking.openURL(url); }`,
    `${LINKING} ${PARAMS} function A() { const { url } = useLocalSearchParams(); if (typeof url === "string") Linking.openURL(url); }`,
    // Every scheme but one.
    `${LINKING} ${PARAMS} function A() { const { url } = useLocalSearchParams(); if (url.startsWith("tel:")) return; Linking.openURL(url); }`,
    `${LINKING} import { WebView } from "react-native-webview"; const a = <WebView source={{ uri }} onShouldStartLoadWithRequest={(request) => { if (request.url.startsWith(SITE)) return true; Linking.openURL(request.url); return false; }} />;`,
    `${LINKING} import { WebView } from "react-native-webview"; function A() { const onMessage = (event) => { const { url } = JSON.parse(event.nativeEvent.data); Linking.openURL(url); }; return <WebView source={{ uri }} onMessage={onMessage} />; }`,
    `${LINKING} import { CameraView } from "expo-camera"; const a = <CameraView onBarcodeScanned={({ data }) => { Linking.openURL(data); }} />;`,
    // None of these asks what the URL starts with.
    ...[
      'url.includes("https://")',
      'url.endsWith(".com")',
      "url.trim()",
      "url.length > 0",
      'url.startsWith("http")',
      "/https:/.test(url)",
      "/^https/.test(url)",
      "/^[a-z]+:/.test(url)",
      "/^https:|mailto/.test(url)",
      "Boolean(url)",
      "Array.isArray(url)",
      "URL.canParse(url)",
      'new URL(url).hostname === "example.com"',
      'kind === "string"',
    ].map(
      (check) =>
        `${LINKING} ${PARAMS} function A() { const { url } = useLocalSearchParams(); const kind = typeof url; if (${check}) Linking.openURL(url); }`,
    ),
    `${LINKING} ${PARAMS} function A() { const params = useLocalSearchParams(); if (params.id.startsWith("a:")) Linking.openURL(params.href); }`,
    `${LINKING} ${PARAMS} function A() { const { url } = useLocalSearchParams(); const parsed = new URL(url); Linking.openURL(parsed.href); }`,
    `${LINKING} ${PARAMS} function A() { const { url } = useLocalSearchParams(); switch (kind) { case "https:": Linking.openURL(url); } }`,
    // Links that arrive as an event or a promise.
    `${LINKING} Linking.addEventListener("url", ({ url }) => Linking.openURL(url));`,
    `${LINKING} const open = (event) => { Linking.openURL(event.url); }; Linking.addEventListener("url", open);`,
    `${LINKING} Linking.getInitialURL().then((url) => { if (url) Linking.openURL(url); });`,
    // The same function under another name.
    `import { openURL as go } from "expo-linking"; ${PARAMS} function A() { const { url } = useLocalSearchParams(); go(url); }`,
    `import * as RN from "react-native"; ${PARAMS} function A() { const { url } = useLocalSearchParams(); RN.Linking.openURL(url); }`,
    // The text still starts as someone else says.
    `${LINKING} ${PARAMS} function A() { const { url } = useLocalSearchParams(); Linking.openURL(url.toLowerCase()); }`,
    `${LINKING} ${PARAMS} function A() { const { url } = useLocalSearchParams(); Linking.openURL(url.slice(0, 200)); }`,
  ].map((code) => ({ code, errors: [{ messageId: "openedUrl" }] })),
});

const WEB = 'import { WebView } from "react-native-webview";';

tester.run("react-native-security (WebView)", getRule("react-native-security"), {
  valid: [
    `${WEB} const a = <WebView source={{ uri }} />;`,
    `${WEB} const a = <WebView source={{ uri }} originWhitelist={["https://*"]} />;`,
    `${WEB} const a = <WebView source={{ uri }} originWhitelist={ORIGINS} />;`,
    // The library's guide asks for it with HTML of your own.
    `${WEB} const a = <WebView source={{ html }} originWhitelist={["*"]} />;`,
    `${WEB} const source = { html, baseUrl: "" }; const a = <WebView source={source} originWhitelist={["*"]} />;`,
    `${WEB} const a = <WebView source={require("./page.html")} originWhitelist={["*"]} />;`,
    `${WEB} const a = <WebView {...props} originWhitelist={["*"]} />;`,
    `${WEB} const a = <WebView source={{ uri }} allowFileAccess={false} />;`,
    // Android refuses a local page without it.
    `${WEB} const a = <WebView source={{ uri: "file:///android_asset/page.html" }} allowFileAccess />;`,
    `${WEB} const a = <WebView source={{ uri }} injectedJavaScript="window.ready = true;" />;`,
    `${WEB} const SCRIPT = \`window.ready = true;\`; const a = <WebView source={{ uri }} injectedJavaScript={SCRIPT} />;`,
    `${WEB} const a = <WebView source={{ uri }} injectedJavaScript={buildScript(theme)} />;`,
    // Data, and not code.
    `${WEB} function A({ name }: { name: string }) { return <WebView source={{ uri }} injectedJavaScript={\`window.name = \${JSON.stringify(name)};\`} />; }`,
    `${WEB} function A({ name }: { name: string }) { return <WebView source={{ uri }} injectedJavaScriptObject={{ name }} />; }`,
    `${WEB} function A({ width }: { width: number }) { return <WebView source={{ uri }} injectedJavaScript={\`resize(\${width});\`} />; }`,
    `${WEB} const a = <WebView source={{ uri }} injectedJavaScript={\`setTheme(\${isDark ? "1" : "0"});\`} />;`,
    `${WEB} function A({ name }: { name: string }) { const safe = JSON.stringify(name); return <WebView source={{ uri }} injectedJavaScript={\`window.name = \${safe};\`} />; }`,
    `${WEB} function A({ name }: { name: string }) { const safe = JSON.stringify(name).replace(/</g, "\\\\u003c"); return <WebView source={{ uri }} injectedJavaScript={"window.name = " + safe} />; }`,
    `${WEB} const a = <WebView source={{ uri }} injectedJavaScript={isDark ? "setDark()" : undefined} />;`,
    `${WEB} const a = <WebView source={{ uri }} originWhitelist={["https://*.example.com", "*.example.org"]} />;`,
    `${WEB} const a = <WebView source={{ uri: "file:///android_asset/page.html" }} allowFileAccess originWhitelist={["file://*"]} />;`,
    `${WEB} const script = isOpen ? script + script : script + script; const a = <WebView source={{ uri }} injectedJavaScript={script} />;`,
    `${WEB} const a = <WebView source={{ uri }} mixedContentMode="never" />;`,
    `${WEB} const a = <WebView source={{ uri }} mixedContentMode="compatibility" />;`,
    // Another component.
    'import { WebView } from "./web-view"; const a = <WebView source={{ uri }} originWhitelist={["*"]} allowFileAccess />;',
  ],
  invalid: [
    { code: `${WEB} const a = <WebView source={{ uri }} originWhitelist={["*"]} />;`, id: "openWhitelist" },
    { code: `${WEB} const a = <WebView source={source} originWhitelist={["https://*", "*"]} />;`, id: "openWhitelist" },
    {
      code: `import WebView from "react-native-webview"; const ALL = ["*"]; const a = <WebView source={{ uri }} originWhitelist={ALL} />;`,
      id: "openWhitelist",
    },
    { code: `${WEB} const a = <WebView source={{ uri }} allowFileAccess />;`, id: "fileAccess" },
    { code: `${WEB} const a = <WebView source={{ uri }} allowFileAccess={true} />;`, id: "fileAccess" },
    {
      code: `${WEB} const a = <WebView source={{ uri: "file:///android_asset/page.html" }} allowUniversalAccessFromFileURLs />;`,
      id: "fileAccess",
    },
    { code: `${WEB} const a = <WebView source={{ html }} allowFileAccessFromFileURLs />;`, id: "fileAccess" },
    {
      code: `${WEB} function A({ name }: { name: string }) { return <WebView source={{ uri }} injectedJavaScript={\`window.name = "\${name}";\`} />; }`,
      id: "injectedText",
    },
    {
      code: `${WEB} function A({ name }: { name: string }) { const script = 'window.name = "' + name + '";'; return <WebView source={{ uri }} injectedJavaScriptBeforeContentLoaded={script} />; }`,
      id: "injectedText",
    },
    {
      code: `${WEB} ${PARAMS} function A() { const { id } = useLocalSearchParams(); return <WebView source={{ uri }} injectedJavaScript={\`open("\${id}")\`} />; }`,
      id: "injectedText",
    },
    {
      code: `${WEB} function A() { const ref = useRef<WebView>(null); const say = (text: string) => { ref.current?.injectJavaScript(\`say("\${text}")\`); }; return <WebView ref={ref} source={{ uri }} />; }`,
      id: "injectedText",
    },
    ...["*://*", "**", "*:*", "file://*", "file:*", "javascript:*"].map((origin) => ({
      code: `${WEB} const a = <WebView source={{ uri }} originWhitelist={["https://*", "${origin}"]} />;`,
      id: "openWhitelist",
    })),
    // Only `require` shows that the page is one of the app.
    { code: `${WEB} const a = <WebView source={buildSource(uri)} originWhitelist={["*"]} />;`, id: "openWhitelist" },
    { code: `${WEB} const a = <WebView source={{ uri }} mixedContentMode="always" />;`, id: "mixedContent" },
    { code: `${WEB} const a = <WebView source={{ uri }} mixedContentMode={"always"} />;`, id: "mixedContent" },
    ...[
      '{ok ? `greet("${name}")` : undefined}',
      '{ok && `greet("${name}")`}',
      '{"start();" + (ok ? "greet(\'" + name + "\')" : "")}',
      '{`load("${qs.stringify({ name })}")`}',
      '{`load("${qs.stringify(name)}")`}',
    ].map((script) => ({
      code: `${WEB} function A({ name }: { name: string }) { return <WebView source={{ uri }} injectedJavaScript=${script} />; }`,
      id: "injectedText",
    })),
  ].map(({ code, id }) => ({ code, errors: [{ messageId: id }] })),
});

const CONFIG = "app.config.ts";

tester.run("react-native-security (cleartext HTTP)", getRule("react-native-security"), {
  valid: [
    { code: "export default { android: { usesCleartextTraffic: false } };", filename: CONFIG },
    { code: "export default { android: { usesCleartextTraffic: isDev } };", filename: CONFIG },
    {
      code: 'export default { android: { usesCleartextTraffic: process.env.APP_ENV === "development" } };',
      filename: CONFIG,
    },
    // Only in a build that a developer runs.
    { code: "export default { ...(isDev ? { usesCleartextTraffic: true } : {}) };", filename: CONFIG },
    { code: "export default { ...(isDev && { usesCleartextTraffic: true }) };", filename: CONFIG },
    { code: "const ats = {}; if (isDev) { config.ats = { NSAllowsArbitraryLoads: true }; }", filename: CONFIG },
    {
      code: 'export default { ios: { infoPlist: { NSAppTransportSecurity: { NSExceptionDomains: { "localhost": { NSExceptionAllowsInsecureHTTPLoads: true } } } } } };',
      filename: CONFIG,
    },
    { code: "if (isDev) { config.android.usesCleartextTraffic = true; }", filename: CONFIG },
    { code: "config.android.usesCleartextTraffic = false;", filename: CONFIG },
    { code: "config.android.usesCleartextTraffic ||= isDev;", filename: CONFIG },
  ],
  invalid: [
    'export default { plugins: [["expo-build-properties", { android: { usesCleartextTraffic: true } }]] };',
    "export default { ios: { infoPlist: { NSAppTransportSecurity: { NSAllowsArbitraryLoads: true } } } };",
    'export default ({ config }) => ({ ...config, ios: { infoPlist: { NSAppTransportSecurity: { "NSAllowsArbitraryLoads": !0 } } } });',
    "export default { ios: { infoPlist: { NSAppTransportSecurity: { NSAllowsArbitraryLoadsInWebContent: true } } } };",
    "export default ({ config }) => { config.android.usesCleartextTraffic = true; return config; };",
    'export default ({ config }) => { config.ios.infoPlist["NSAppTransportSecurity"]["NSAllowsArbitraryLoads"] = true; return config; };',
  ].map((code) => ({ code, filename: CONFIG, errors: [{ messageId: "cleartext" }] })),
});

const RN = 'import { FlatList, Pressable, ScrollView, SectionList, Text, TouchableOpacity, View } from "react-native";';

tester.run("react-native-footguns", getRule("react-native-footguns"), {
  valid: [
    `${RN} const a = <View><Text>Hello</Text></View>;`,
    `${RN} const a = <View>\n  <Text>Hello</Text>\n  <Text>World</Text>\n</View>;`,
    `${RN} const a = <View>{children}</View>;`,
    `${RN} const a = <View>{isOpen && <Text>Hello</Text>}</View>;`,
    `${RN} const a = <View>{isOpen ? <Text>Hello</Text> : null}</View>;`,
    `${RN} const a = <View>{""}{/* Hello */}</View>;`,
    `${RN} const a = <View accessibilityLabel="Hello">{renderTitle("Hello")}</View>;`,
    `${RN} const a = <Text>{"Hello"} {name}</Text>;`,
    `${RN} function A({ icon }: { icon: ReactNode }) { return <View>{icon}</View>; }`,
    `${RN} function A({ icon }: { icon: string | ReactNode }) { return <View>{icon}</View>; }`,
    // A component of the app decides itself what it does with its children.
    `${RN} const a = <Button>Save</Button>;`,
    'import { View } from "./view"; const a = <View>Hello</View>;',
    'import { Text, View } from "react-native"; const a = <Text><Bold>Hello</Bold></Text>;',
    'import Animated from "react-native-reanimated"; const a = <Animated.Text>Hello</Animated.Text>;',
    `${RN} const a = <Pressable>{({ pressed }) => <Text>{pressed ? "Down" : "Up"}</Text>}</Pressable>;`,
    'import { Fragment } from "react"; import { Text } from "react-native"; const a = <Text><Fragment>Hello</Fragment></Text>;',
    `${RN} import React from "react"; const a = <View><React.Fragment><Text>Hello</Text></React.Fragment></View>;`,
    `${RN} type Icon = ReactNode; function A({ icon }: { icon: Icon }) { return <View>{icon}</View>; }`,
    `${RN} type Shown = true | null; function A({ shown }: { shown: Shown }) { return <View>{shown}</View>; }`,
    'import * as RN from "react-native"; const a = <RN.Animated.Text>Hello</RN.Animated.Text>;',
  ],
  invalid: [
    `${RN} const a = <View>Hello</View>;`,
    `${RN} const a = <View>\n  Hello\n  <Text>World</Text>\n</View>;`,
    // A stray `;`, and the space between two elements on one line.
    `${RN} const a = <View><Text>Hello</Text>;</View>;`,
    `${RN} const a = <View><Text>Hello</Text> <Text>World</Text></View>;`,
    `${RN} const a = <View>{" "}<Text>Hello</Text></View>;`,
    `${RN} const a = <Pressable onPress={save}>{"Save"}</Pressable>;`,
    `${RN} const a = <TouchableOpacity>{\`Save \${name}\`}</TouchableOpacity>;`,
    `${RN} const a = <View>{"Hello " + name}</View>;`,
    `${RN} const a = <View>{isOpen ? "Close" : <Text>Open</Text>}</View>;`,
    `${RN} const a = <View>{isOpen && "Close"}</View>;`,
    `${RN} const a = <View>{items.length}</View>;`,
    `${RN} const a = <View>{price.toFixed(2)}</View>;`,
    `${RN} const a = <ScrollView><>Hello</></ScrollView>;`,
    `${RN} const LABEL = "Save"; const a = <View>{LABEL}</View>;`,
    `${RN} function A({ title }: { title: string }) { return <View>{title}</View>; }`,
    `${RN} interface Props { readonly title?: string } function A(props: Props) { return <View>{props.title}</View>; }`,
    `${RN} const a = <Pressable>{({ pressed }) => (pressed ? "Down" : "Up")}</Pressable>;`,
    'import Animated from "react-native-reanimated"; const a = <Animated.View>Hello</Animated.View>;',
    'import * as RN from "react-native"; const a = <RN.View>Hello</RN.View>;',
    'import { View as Box } from "react-native"; const a = <Box>Hello</Box>;',
    'import { SafeAreaView } from "react-native-safe-area-context"; const a = <SafeAreaView>Hello</SafeAreaView>;',
    `${RN} import React from "react"; const a = <View><React.Fragment>Hello</React.Fragment></View>;`,
    `${RN} import { Fragment } from "react"; const a = <View><Fragment key="a">Hello</Fragment></View>;`,
    `${RN} type Label = string; function A({ label }: { label: Label }) { return <View>{label}</View>; }`,
    `${RN} type Size = "small" | "large"; interface Props { size?: Size } function A({ size }: Props) { return <View>{size}</View>; }`,
    `${RN} function A({ label }: { label: string | false }) { return <View>{label}</View>; }`,
    'import * as RN from "react-native"; const a = <RN.Animated.View>Hello</RN.Animated.View>;',
    'import { TouchableWithoutFeedback } from "react-native"; const a = <TouchableWithoutFeedback>Hello</TouchableWithoutFeedback>;',
  ].map((code) => ({ code, errors: [{ messageId: "bareText" }] })),
});

tester.run("react-native-footguns (lists in a ScrollView)", getRule("react-native-footguns"), {
  valid: [
    `${RN} const a = <FlatList data={items} renderItem={renderItem} />;`,
    `${RN} const a = <View><ScrollView /><FlatList data={items} renderItem={renderItem} /></View>;`,
    // React Native allows these: another direction, no scrolling, and a list in a list.
    `${RN} const a = <ScrollView><FlatList horizontal data={items} renderItem={renderItem} /></ScrollView>;`,
    `${RN} const a = <ScrollView horizontal><FlatList data={items} renderItem={renderItem} /></ScrollView>;`,
    `${RN} const a = <ScrollView><FlatList horizontal={isRow} data={items} renderItem={renderItem} /></ScrollView>;`,
    `${RN} const a = <ScrollView><FlatList scrollEnabled={false} data={items} renderItem={renderItem} /></ScrollView>;`,
    `${RN} const a = <ScrollView><FlatList {...props} /></ScrollView>;`,
    // A modal is a screen of its own, and starts a new list context.
    `${RN} import { Modal } from "react-native"; const a = <ScrollView><Modal><FlatList data={items} renderItem={renderItem} /></Modal></ScrollView>;`,
    // The list draws the ScrollView, or a prop does.
    `${RN} const a = <FlatList data={items} renderItem={() => <ScrollView horizontal><Tag /></ScrollView>} />;`,
    `${RN} const a = <ScrollView refreshControl={<FlatList data={items} renderItem={renderItem} />} />;`,
    `${RN} const a = <ScrollView>{items.map((item) => <Text key={item.id}>{item.name}</Text>)}</ScrollView>;`,
    'import { ScrollView } from "./scroll-view"; import { FlatList } from "react-native"; const a = <ScrollView><FlatList data={items} renderItem={renderItem} /></ScrollView>;',
  ],
  invalid: [
    `${RN} const a = <ScrollView><FlatList data={items} renderItem={renderItem} /></ScrollView>;`,
    `${RN} const a = <ScrollView><View>{isOpen && <SectionList sections={sections} renderItem={renderItem} />}</View></ScrollView>;`,
    `${RN} const a = <ScrollView>{groups.map((group) => <FlatList key={group.id} data={group.items} renderItem={renderItem} />)}</ScrollView>;`,
    `${RN} const a = <ScrollView horizontal><FlatList horizontal={true} data={items} renderItem={renderItem} /></ScrollView>;`,
    'import { FlashList } from "@shopify/flash-list"; import { ScrollView } from "react-native-gesture-handler"; const a = <ScrollView><FlashList data={items} renderItem={renderItem} /></ScrollView>;',
    'import { LegendList } from "@legendapp/list/react-native"; import { ScrollView } from "react-native"; const a = <ScrollView><LegendList data={items} renderItem={renderItem} /></ScrollView>;',
    'import Animated from "react-native-reanimated"; const a = <Animated.ScrollView><Animated.FlatList data={items} renderItem={renderItem} /></Animated.ScrollView>;',
    `${RN} import { Modal } from "react-native"; const a = <Modal><ScrollView><FlatList data={items} renderItem={renderItem} /></ScrollView></Modal>;`,
    `${RN} import { Modal } from "./modal"; const a = <ScrollView><Modal><FlatList data={items} renderItem={renderItem} /></Modal></ScrollView>;`,
  ].map((code) => ({ code, errors: [{ messageId: "nestedList" }] })),
});

const EXPO = [{ nativeModules: "expo" }];

tester.run("react-native-footguns (the legacy bridge)", getRule("react-native-footguns"), {
  valid: [
    // A package without modules of its own can still talk to an old library.
    'import { NativeModules } from "react-native"; NativeModules.Battery.level();',
    { code: 'import { Platform } from "react-native"; Platform.OS;', options: EXPO },
    { code: 'import { requireNativeModule } from "expo"; requireNativeModule("Battery");', options: EXPO },
    { code: 'import { NativeModules } from "./native-modules"; NativeModules.Battery.level();', options: EXPO },
    { code: 'import type { NativeModules } from "react-native"; type A = NativeModules;', options: EXPO },
  ],
  invalid: [
    { code: 'import { NativeModules } from "react-native"; NativeModules.Battery.level();', options: EXPO },
    {
      code: 'import { NativeEventEmitter } from "react-native"; new NativeEventEmitter(Battery);',
      options: [{ nativeModules: "nitro" }],
    },
    {
      code: 'import { requireNativeComponent } from "react-native"; requireNativeComponent("Chart");',
      options: [{ nativeModules: "turbo" }],
    },
    { code: 'import * as RN from "react-native"; RN.NativeModules.Battery.level();', options: EXPO },
    { code: 'const { NativeModules } = require("react-native"); NativeModules.Battery.level();', options: EXPO },
    { code: 'const { NativeModules } = await import("react-native"); NativeModules.Battery.level();', options: EXPO },
    { code: 'const RN = await import("react-native"); RN.NativeModules.Battery.level();', options: EXPO },
  ].map((given) => ({ ...given, errors: [{ messageId: "legacyBridge" }] })),
});

/** An Expo config, which ships in the app with everything in `extra`. */
const appConfig = (extra: string): string =>
  `import type { ConfigContext } from "expo/config"; export default ({ config }: ConfigContext) => ({ ...config, extra: ${extra} });`;

tester.run("no-public-env-secret (Expo's `extra`)", getRule("no-public-env-secret"), {
  invalid: [
    { code: appConfig("{ apiSecret: process.env.API_SECRET }"), errors: [{ messageId: "shippedSecret" }] },
    {
      code: appConfig("{ ...config.extra, api: { key: process.env.PRIVATE_KEY } }"),
      errors: [{ messageId: "shippedSecret" }],
    },
    {
      code: appConfig("{ env: process.env }"),
      errors: [{ messageId: "shippedSecret", data: { name: "process.env" } }],
    },
    {
      code: "module.exports = { expo: { extra: { apiSecret: process.env.API_SECRET } } };",
      filename: "app.config.js",
      errors: [{ messageId: "shippedSecret", data: { name: "API_SECRET" } }],
    },
    ...[
      ["{ ...process.env }", "process.env"],
      ["process.env", "process.env"],
      ["{ ...config.extra, ...secrets }", "API_SECRET"],
      ["secrets", "API_SECRET"],
      ["isProd ? { apiSecret: process.env.API_SECRET } : {}", "API_SECRET"],
      ["{ ...(isProd && { apiSecret: process.env.API_SECRET }) }", "API_SECRET"],
      ["Object.assign({}, config.extra, { apiSecret: process.env.API_SECRET })", "API_SECRET"],
      ["Object.fromEntries(Object.entries(process.env))", "process.env"],
    ].map(([extra = "", name = ""]) => ({
      code: `const secrets = { apiSecret: process.env.API_SECRET }; ${appConfig(extra)}`,
      errors: [{ messageId: "shippedSecret", data: { name } }],
    })),
  ],
  valid: [
    appConfig("{ eas: { projectId: process.env.EAS_PROJECT_ID } }"),
    appConfig("{ hasSecret: Boolean(process.env.API_SECRET) }"),
    // Expo leaves `ios.config` out of what it ships.
    'import type { ExpoConfig } from "expo/config"; const config: ExpoConfig = { name: "a", slug: "a", ios: { config: { googleMapsApiKey: process.env.MAPS_SECRET } } }; export default config;',
    ...["ios", "android"].map(
      (platform) =>
        `import type { ExpoConfig } from "expo/config"; const config: ExpoConfig = { name: "a", slug: "a", ${platform}: { config: { extra: { secret: process.env.BUILD_SECRET } } } }; export default config;`,
    ),
    appConfig("{ ...config.extra, ...(isProd ? { site: process.env.SITE } : {}) }"),
    // Another function decides what it takes.
    appConfig("publicValues(process.env)"),
    appConfig("{ ...extra }").replace("extra: {", "extra: { site,"),
    // Another object that has an `extra`.
    "export const request = { extra: { apiSecret: process.env.API_SECRET } };",
  ],
});
