# no-inline-styles

Style with classes, not with a `style` prop.

**Severity:** ⚪ Low · **Stack:** Design system, React · **Runs:** Opt-in (Design System)

## Why

An inline style skips the design system and dark mode, and a class can't override it. A CSS variable may be set there.

## ❌ Bad

```tsx
const box = <div style={{ color: "red" }} />;
```

## ✅ Good

```tsx
const box = <div className="text-danger" />;
```

```tsx
const bar = <div className="w-(--progress)" style={{ "--progress": "50%" }} />;
```

## Details

Allow only `--*` CSS custom properties and `style` passthrough in JSX `style` props. A `const` of the same file that holds nothing but `--*` properties passes too: `const vars = { "--c": color }; <i style={vars} />`. One that something writes to later, also through a cast or a second name (`const ref = vars; ref.color = "red"`, or `const ref = isOn ? vars : other`), or that another file has, is reported.
