---
name: frontend-ui-engineering
description: High-craft React 19, Tailwind CSS 4, Base UI, and Core Web Vitals (CLS, LCP, INP) engineering discipline for web applications.
license: MIT
---

# Frontend & UI Engineering

Mechanical checks (`coding-kit`, Stylelint Baseline + logical RTL + motion, `html-validate`, `templates/testing/cls.ts`) hold the hard floor; use this skill for rendering, performance, and interaction craft.

## 1. Core Web Vitals Budgets

- **CLS (< 0.05 strict target, 0.1 hard ceiling):**
  - Always give `<img>`, `<video>`, and `<iframe>` explicit intrinsic `width` + `height` or a fixed `aspect-*` / `size-*` box (`coding-kit/require-image-dimensions`).
  - Reserve space for skeletons, banners, and async slots before data resolves; never inject above-the-fold content that shifts layout after initial paint.
  - Measure CLS in Chromium via `templates/testing/cls.ts` (`layout-shift` entries are Chromium-only; on WebKit/iOS Safari `measureCls` returns `{ supported: false }`, so pair it with WebKit visual/layout E2E assertions).
- **LCP (< 2.5s):**
  - Mark the primary hero `<img>` with `fetchPriority="high"` and eager loading (never `loading="lazy"` + `fetchPriority="high"`).
  - Preload critical fonts with `font-display: swap` / `optional` and matching fallback metrics.
- **INP (< 200ms):**
  - Keep event handlers lean; defer non-urgent state updates with `startTransition` and avoid synchronous layout thrashing inside scroll/pointer handlers.

## 2. React 19 & State Hygiene

- Rely on React Compiler 1.0 instead of manual `useMemo`/`useCallback` boilerplate.
- Never leak `0` in JSX (`{items.length && <List />}` -> `{items.length > 0 ? <List /> : null}`).
- Use React 19 form actions (`<form action>`, `useActionState`) with `zod/mini` validation instead of heavy form-state libraries.
- Use `useId()` for accessible element IDs (never hardcoded static `id="..."` in reusable components).
- Do not disable submit controls with `disabled={isPending}` alone when focus preservation or screen-reader announcements matter — prefer `aria-busy={isPending}` and guard double-submit in the handler.

## 3. Accessible Primitives & Design Tokens

- Build dialogs, popovers, selects, menus, and tabs on accessible headless primitives (e.g. Base UI) rather than hand-rolled `div` widgets.
- Use Tailwind CSS 4 semantic tokens (`bg-surface`, logical `ps-*`/`pe-*`/`ms-*`/`me-*`, `min-h-dvh`, `overflow-x-clip`), never raw hex colors, `h-screen`, `overflow-x-hidden`, or `transition-all`.
- Preserve keyboard focus rings (`:focus-visible`) and honor `prefers-reduced-motion`.
