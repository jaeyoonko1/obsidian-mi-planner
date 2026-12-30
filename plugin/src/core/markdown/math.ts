export interface MathRange { start: number; end: number; source: string }

// UTF-16 offsets, exclusive end. A code span closes only on an equal backtick run.
export function inlineMath(text: string): MathRange[] {
  const result: MathRange[] = [];
  if (!text.includes('$')) return result;
  let open = -1;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\\') { i++; continue; }
    if (text[i] === '\x60') {
      const start = i;
      while (text[i + 1] === '\x60') i++;
      const ticks = /\x60+/g;
      ticks.lastIndex = i + 1;
      let match;
      while ((match = ticks.exec(text))) {
        if (match[0].length !== i - start + 1) continue;
        open = -1;
        i = ticks.lastIndex - 1;
        break;
      }
      continue;
    }
    if (text[i] !== '$') continue;
    if (text[i + 1] === '$') {
      while (text[i + 1] === '$') i++;
      open = -1;
    } else if (open >= 0 && !/\s/.test(text[i - 1]) && !/\d/.test(text[i + 1])) {
      // Escaped Markdown code must not turn into an overlapping math span.
      const source = text.slice(open + 1, i);
      if (!source.includes('\x60') || !text.includes('\\\x60')) result.push({ start: open, end: i + 1, source });
      open = -1;
    } else open = i + 1 < text.length && !/\s/.test(text[i + 1]) ? i : -1;
  }
  return result;
}

// Inclusive row indices. Raw editor rows are barriers. Newly pasted fences may
// still be editable until the file is opened again.
export function mathBlocks(lines: readonly (string | null)[], codeRows?: Set<number>): MathRange[] {
  const result: MathRange[] = [];
  let fence: RegExp | undefined;
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line === null) { fence = undefined; start = -1; continue; }
    if (fence) {
      codeRows?.add(i);
      if (fence.test(line)) fence = undefined;
      continue;
    }
    const ticks = /^ {0,3}(\x60{3,}|~{3,})/.exec(line)?.[1];
    if (ticks) {
      codeRows?.add(i);
      fence = new RegExp('^ {0,3}' + ticks[0] + '{' + ticks.length + ',}\\s*$');
      start = -1;
      continue;
    }
    const trimmed = line.trim();
    if (start < 0) {
      if (!trimmed.startsWith('$$')) continue;
      start = i;
      if (trimmed.length < 4) continue;
    }
    if (!/(?:^|[^\\])(?:\\\\)*\$\$$/.test(trimmed)) continue;
    result.push({ start, end: i, source: lines.slice(start, i + 1).join('\n').trim().slice(2, -2) });
    start = -1;
  }
  return result;
}
