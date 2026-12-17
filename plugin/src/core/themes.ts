export const MI_THEMES = { 'MI Aurora': 'MI Aurora', 'MI Graphite': 'MI Graphite' } as const;

export function needsThemeCopy(source: unknown, installed: unknown, hasCss: boolean): boolean {
  const version = (source as { version?: unknown } | null)?.version;
  if (typeof version !== 'string' || !version.trim()) throw new Error('Invalid bundled theme version');
  return !hasCss || version !== (installed as { version?: unknown } | null)?.version;
}
