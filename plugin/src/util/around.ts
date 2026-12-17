export function around<T extends object, K extends keyof T>(target: T, key: K, wrap: (original: T[K]) => T[K]): () => void {
  const descriptor = Object.getOwnPropertyDescriptor(target, key);
  const original = target[key];
  if (typeof original !== 'function') throw new Error(`Workspace method is unavailable: ${String(key)}`);
  const patched = wrap(original);
  target[key] = patched;
  return () => {
    if (target[key] !== patched) return;
    if (descriptor) Object.defineProperty(target, key, descriptor);
    else Reflect.deleteProperty(target, key);
  };
}
