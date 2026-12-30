# no-arbitrary-values

Use the theme's sizes, not numbers in square brackets.

**Severity:** ⚪ Low · **Stack:** Design system, React · **Runs:** Opt-in (Design System)

## Why

`w-[347px]` is a size that nobody else uses, so things don't line up. A CSS variable passes.

## ❌ Bad

```tsx
const panel = <div className="w-[347px]" />;
```

```tsx
const box = "rounded p-[13px]";
const panel = <div className={box} />;
```

```tsx
const panel = <div className="[--gap:13px]" />;
```

```tsx
const heights = { half: "min-h-[43dvh]", full: "min-h-dvh" };
const Panel = ({ size }: PanelProps) => <div className={heights[size]} />;
```

## ✅ Good

```tsx
const panel = <div className="w-80" />;
```

```tsx
const panel = <div className="w-[var(--sidebar-width)]" />;
```

## Details

Refuse arbitrary Tailwind bracket values (`w-[347px]`) while permitting `var(--*)`/`--spacing()`. Classes in a `const` of the same file are read where a `className` or `cn()` uses them, and reported once, at the `const`. So are `"p-2 " + extra`, `["p-2", extra].join(" ")`, `sizes.lg` and `sizes[size]` of an object in the file, the settings of `cva()`, and a prop such as `contentClassName`. A value from code between the brackets, `` `min-h-[${height}px]` ``, is `design-system-footguns`' to report: Tailwind makes no class for it.

A custom property is reported for a size in any unit of length: `[--gap:13px]`, `[--cap:86dvh]` and `[--measure:30ch]`. Zero passes, and so does the whole screen or box (`100dvh`, `100cqw`). Any other value passes too, such as `[--columns:3]`, `[--angle:45deg]` and `[--gap:--spacing(3)]`.

`transition-[width,height]` lists names, and no scale has those, so a value of names alone passes: `grid-cols-[auto_1fr]` and `[scrollbar-width:none]` too, unless you set `allowKeywordProperties: false`. The whole box (`100%`) and the zero of `minmax(0,1fr)` are no numbers that someone picked. Don't write `transition-all` instead: it animates every property that changes.

A size in the fallback of a variable is one too: `w-[var(--x,13px)]`. `checkCustomProperties: true` holds a custom property to the same rule as any other class, so it also reports `[--turn:200ms]` and `[--columns:3]`. `0px` and values from the theme pass.

`allow` lets one file keep one value, and asks why: `{ "file": "src/map.tsx", "value": "h-[347px]", "reason": "The map needs a fixed height before it loads" }`. `file` may be a folder or a glob. An entry with filler for a reason allows nothing.
