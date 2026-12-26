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

- **The component's own `style` passes:** `style`, `props.style`, `rest.style`, and what `splitProps(props, …)` gives in Solid. Whoever wrote it did so in a `style` prop, where the rule read it. Nobody read `item.style`, `getComputedStyle(node)` or a `style` from another file, so those are reported.
- **Custom properties pass in each way to write them:** `` [`--${name}`] ``, `isOn ? { "--gap": 1 } : undefined`, `vars["--gap"] = gap`, and a function or a `useMemo` of this file that returns nothing else. A cast, `position as CssVariables`, proves nothing.

A `const` of the same file that holds nothing but `--*` properties passes too: `const vars = { "--c": color }; <i style={vars} />`. One that something writes to later, also through a cast or a second name (`const ref = vars; ref.color = "red"`, or `const ref = isOn ? vars : other`), or that another file has, is reported.

`allowForwarded: false` also refuses the `style` that a component got: `style={props.style}`, `style={rest.style}` and `style={{ ...style }}`. The type of the prop changes nothing: `style?: { width: number }` still lets each caller set a size by hand. Take a `className` or a variant, or set a `--*` property from a prop of its own.
