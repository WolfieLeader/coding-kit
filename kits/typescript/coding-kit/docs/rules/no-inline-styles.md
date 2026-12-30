# no-inline-styles

Style with classes, not with a `style` prop.

**Severity:** ⚪ Low · **Stack:** Design system, React · **Runs:** Opt-in (Design System)

## Why

An inline style skips the design system and dark mode, and a class can't override it. A CSS variable may be set there.

## ❌ Bad

```tsx
const box = <div style={{ color: "red" }} />;
```

```tsx
const Row = ({ item }: RowProps) => <li style={item.style} />;
```

## ✅ Good

```tsx
const box = <div className="text-danger" />;
```

```tsx
const bar = <div className="w-(--progress)" style={{ "--progress": "50%" }} />;
```

```tsx
const Row = ({ style, children }: RowProps) => <li style={style}>{children}</li>;
```

## Details

Allow only `--*` CSS custom properties, and the `style` that a component got, in JSX `style` props.

- **The component's own `style` passes:** `style`, `props.style`, `rest.style`, and what `splitProps(props, …)` gives in Solid. Whoever wrote it did so in a `style` prop, where the rule read it. Nobody read `item.style`, `getComputedStyle(node)` or a `style` from another file, so those are reported. So is the `style` of `const row = ({ style }) => …`: a function with a small first letter is no component, and its `style` came in no `style` prop.
- **Custom properties pass in each way to write them:** `` [`--${name}`] ``, `isOn ? { "--gap": 1 } : undefined`, `vars["--gap"] = gap`, and a function or a `useMemo` of this file that returns nothing else. A cast, `position as CssVariables`, proves nothing.

A `const` of the same file that holds nothing but `--*` properties passes too: `const vars = { "--c": color }; <i style={vars} />`. Reading it changes nothing (`Object.keys(vars)`). One that something writes to later, also through a cast or a second name (`const ref = vars; ref.color = "red"`, or `const ref = isOn ? vars : other`), or that another file has, is reported.

`allowForwarded: false` also refuses the `style` that a component got: `style={props.style}`, `style={rest.style}` and `style={{ ...style }}`. The type of the prop changes nothing: `style?: { width: number }` still lets each caller set a size by hand. Take a `className` or a variant, or set a `--*` property from a prop of its own.

`allowForwarded: "own"` stands between the two: a component may pass on the `style` that it takes by name, `({ style }) => <li style={style} />`, and `props.style` and `rest.style` are refused, where a reader of the signature doesn't see that callers can set any CSS.

`allow` lets one file keep one property, and asks why: `{ "file": "src/map.tsx", "key": "height", "reason": "The map library reads its height from the style" }`. `file` may be a folder or a glob. An entry with filler for a reason allows nothing.
