# react-native-footguns

Refuses text that no one sees, lists that draw every row, and the legacy bridge.

**Severity:** 🟡 Medium · **Stack:** React Native · **Runs:** React Native (prod)

## Why

React Native shows text only inside `<Text>`. Anywhere else it is missing on the New Architecture, and crashes the app on the old one. A `FlatList` in a `ScrollView` can't tell which rows are on the screen, so it can draw them all.

## ❌ Bad

```tsx
import { View } from "react-native";

export const Greeting = () => <View>Hello</View>;
```

```tsx
import { Pressable } from "react-native";

export const Save = ({ label }: { label: string }) => <Pressable onPress={save}>{label}</Pressable>;
```

```tsx
import { FlatList, ScrollView } from "react-native";

export const Orders = () => (
  <ScrollView>
    <Header />
    <FlatList data={orders} renderItem={renderOrder} />
  </ScrollView>
);
```

```ts
import { NativeModules } from "react-native";

export const level = () => NativeModules.Battery.getLevel();
```

## ✅ Good

```tsx
import { Pressable, Text } from "react-native";

export const Save = ({ label }: { label: string }) => (
  <Pressable onPress={save}>
    <Text>{label}</Text>
  </Pressable>
);
```

```tsx
import { FlatList } from "react-native";

export const Orders = () => <FlatList data={orders} renderItem={renderOrder} ListHeaderComponent={Header} />;
```

```ts
import { requireNativeModule } from "expo";

const Battery = requireNativeModule<BatteryModule>("Battery");
export const level = () => Battery.getLevel();
```

## Details

- **Text:** a stray `;` after a tag and a space between two tags on one line are text too. It reports what the file shows to be text: a string, a number, or a prop with the type `string` or `"small" | "large"`.
- **Lists:** `FlatList`, `SectionList`, `VirtualizedList`, `FlashList` and `LegendList`. As in React Native's own warning, a list in the other direction, one in another list, and one with `scrollEnabled={false}` pass. So does one in a `<Modal>`, which is a screen of its own.
- **Your own components:** `<Button>Save</Button>` passes, because only the button knows what it does with its children.

## Options

Your `nativeModules` choice sets it: `"expo"`, `"nitro"` or `"turbo"`. Without it, the legacy bridge passes.

```json
{ "nativeModules": "expo" }
```
