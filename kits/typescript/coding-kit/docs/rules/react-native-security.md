# react-native-security

Keeps tokens encrypted, checks what opens, and holds a WebView to your own pages.

**Severity:** 🟠 High · **Stack:** React Native, Security · **Runs:** React Native (prod)

## Why

AsyncStorage and MMKV write plain text to the phone's disk. `Linking.openURL` opens every scheme, so a link into your app can start a call or another app. A WebView with the wrong props lets a page read your app's files.

## ❌ Bad

```ts
import AsyncStorage from "@react-native-async-storage/async-storage";

await AsyncStorage.setItem("accessToken", accessToken);
```

```ts
import { createMMKV } from "react-native-mmkv";

const storage = createMMKV();
storage.set("refreshToken", refreshToken);
```

```ts
import { createMMKV } from "react-native-mmkv";

const storage = createMMKV({ id: "auth", encryptionKey: "k-4821" });
storage.set("refreshToken", refreshToken);
```

```tsx
import { useLocalSearchParams } from "expo-router";
import { Linking, Pressable, Text } from "react-native";

export default function Leave() {
  const { url } = useLocalSearchParams<{ url: string }>();
  return (
    <Pressable onPress={() => Linking.openURL(url)}>
      <Text>Continue</Text>
    </Pressable>
  );
}
```

```tsx
import { WebView } from "react-native-webview";

export const Page = ({ uri }: { uri: string }) => <WebView source={{ uri }} originWhitelist={["*"]} />;
```

```tsx
import { WebView } from "react-native-webview";

export const Page = ({ uri }: { uri: string }) => <WebView source={{ uri }} allowUniversalAccessFromFileURLs />;
```

```tsx
import { WebView } from "react-native-webview";

export function Page({ name }: { name: string }) {
  return <WebView source={{ uri: "https://example.com" }} injectedJavaScript={`greet("${name}")`} />;
}
```

```ts
// app.config.ts
export default {
  plugins: [["expo-build-properties", { android: { usesCleartextTraffic: true } }]],
};
```

## ✅ Good

```ts
import * as SecureStore from "expo-secure-store";

await SecureStore.setItemAsync("accessToken", accessToken);
```

```tsx
import { useLocalSearchParams } from "expo-router";
import { Linking, Pressable, Text } from "react-native";

export default function Leave() {
  const { url } = useLocalSearchParams<{ url: string }>();
  if (!url.startsWith("https://")) return null;
  return (
    <Pressable onPress={() => Linking.openURL(url)}>
      <Text>Continue</Text>
    </Pressable>
  );
}
```

```tsx
import { WebView } from "react-native-webview";

export function Page({ name }: { name: string }) {
  return (
    <WebView
      source={{ uri: "https://example.com" }}
      originWhitelist={["https://example.com"]}
      injectedJavaScript={`greet(${JSON.stringify(name)})`}
    />
  );
}
```

```ts
// app.config.ts
const isDev = process.env.APP_ENV === "development";

export default {
  plugins: [["expo-build-properties", { android: { usesCleartextTraffic: isDev } }]],
};
```

## Details

- **Tokens:** it goes by names, such as `accessToken`, `jwt` or `password`. A push token is fine: it opens no account. The hooks `useMMKVString("accessToken")` and `useAsyncStorage("accessToken")` count too.
- **MMKV's `encryptionKey`:** an empty one is none, and one that is written in the code ships with the app. Make a random key on the phone, and keep it in `expo-secure-store`.
- **Opened URLs:** it reports a URL from a link into the app, a WebView callback or a scanned code.
- **What counts as a check of a URL:** one that says how it starts, such as `url.startsWith("https://")`, `/^https?:/.test(url)`, `parsed.protocol === "https:"` or `SCHEMES.has(parsed.protocol)`, or a function of yours, such as `isSafeUrl(url)`. A pattern has to spell the scheme out in every branch: `/^(https?:)?/` and `/^(https:|[a-z]+:)/` don't. `startsWith("http")` also lets `http-evil://` through, and `canOpenURL` only says that some app takes the URL.
- **`originWhitelist`:** `*`, `*://*`, `file://*` and `javascript:*` are reported. `["*"]` is fine with `source={{ html }}`, as the library's guide shows.
- **`mixedContentMode="always"`** is reported: an https page can then load scripts over http.
- **`app.json` is not checked:** Oxlint reads no JSON. Write `app.config.ts`, or look for `usesCleartextTraffic`, `NSAllowsArbitraryLoads` and `NSAllowsArbitraryLoadsInWebContent` yourself.
- **Sources:** [Expo and React Native](https://github.com/WolfieLeader/coding-kit/blob/main/atlases/typescript/expo-react-native.md#security-footguns).
