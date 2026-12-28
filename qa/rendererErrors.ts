// Obsidian can throw a primitive while closing Settings even with MI disabled.
export function ignoreRendererError(error: Pick<Error, 'message' | 'stack'>,
  annotations: { type: string; description?: string }[]): boolean {
  if (!['illegal access', 'Uncaught illegal access', 'Uncaught Error: illegal access'].includes(error.message) ||
      error.stack?.includes('plugin:mi-planner')) return false;
  const type = 'obsidian-illegal-access';
  const count = annotations.find(item => item.type === type);
  if (count) count.description = String(Number(count.description) + 1);
  else annotations.push({ type, description: '1' });
  return true;
}
