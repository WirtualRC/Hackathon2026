/** Exposes a value as `window[name]` for console debugging in dev (no-op in tests and prod). */
export function exposeDev(name: string, value: unknown): void {
  if (import.meta.env.DEV && typeof window !== 'undefined') {
    (window as unknown as Record<string, unknown>)[name] = value;
  }
}
