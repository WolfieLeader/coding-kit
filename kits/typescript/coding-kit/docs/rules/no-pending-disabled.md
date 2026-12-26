# no-pending-disabled

Don't disable the button that was just pressed.

**Severity:** 🟡 Medium · **Stack:** React · **Runs:** React (prod)

## Why

A disabled button loses the focus, so for someone on a keyboard or a screen reader the page jumps, and Escape stops closing the dialog.

## ❌ Bad

```tsx
const button = (
  <button onClick={() => save(form)} disabled={isPending}>
    Save
  </button>
);
```

## ✅ Good

```tsx
const button = (
  <button onClick={() => !isPending && save(form)} aria-disabled={isPending} aria-busy={isPending}>
    Save
  </button>
);
```

```tsx
const button = <button disabled={!isValid}>Save</button>;
```

## Details

Refuse `disabled` tied to a running action on the element that holds the focus when it starts: the button that starts it, a text input whose Enter submits, or the fieldset around them. The browser drops the focus. A button that only changes what the page shows passes, such as one that calls `goBack()` or `closeDialog()`. One that calls `backupNow()` doesn't.
