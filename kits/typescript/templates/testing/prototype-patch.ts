import { onTestFinished, vi } from "vitest";

export function patchPrototype(target: object, key: PropertyKey, descriptor: PropertyDescriptor): void {
  const original = Object.getOwnPropertyDescriptor(target, key);
  Object.defineProperty(target, key, { configurable: true, ...descriptor });
  onTestFinished(() => {
    // Otherwise restoreMocks can reinstall the spy's temporary descriptor before the next test.
    vi.restoreAllMocks();
    if (original) Object.defineProperty(target, key, original);
    else Reflect.deleteProperty(target, key);
  });
}
