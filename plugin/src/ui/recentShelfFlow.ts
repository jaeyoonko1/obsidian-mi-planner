import { plainText } from '../core/markdown/inline';
import { separateFrontmatter } from '../core/markdown/serialize';
import type { RecentKind } from '../contract';

export type ShelfFilter = 'all' | RecentKind;

export function ago(time: number) {
  const minutes = Math.floor((Date.now() - time) / 60000);
  if (minutes < 1) return '방금';
  if (minutes < 60) return minutes + '분 전';
  if (minutes < 1440) return Math.floor(minutes / 60) + '시간 전';
  return Math.floor(minutes / 1440) + '일 전';
}

export function shelfSettings(data: Record<string, unknown>) {
  const count = data.recentShelfCount;
  const filter = data.recentShelfFilter;
  const recentShelfFilter: ShelfFilter = filter === 'note' || filter === 'journal' || filter === 'issue' ? filter : 'all';
  return {
    recentShelf: data.recentShelf !== false,
    recentShelfCount: typeof count === 'number' && Number.isFinite(count)
      ? Math.max(5, Math.min(15, Math.round(count))) : 9,
    recentShelfFilter,
  };
}

export function coverTransform(offset: number) {
  const distance = Math.abs(offset);
  const face = Math.min(1, distance);
  const stack = Math.max(0, distance - 1);
  const x = Math.sign(offset) * (150 * face + 56 * stack);
  const z = -120 * face - 32 * stack;
  const angle = -Math.sign(offset) * 60 * face;
  return {
    transform: `translateX(${x}px) translateZ(${z}px) rotateY(${angle}deg)`,
    order: 1000 - Math.round(distance * 50), z,
    shade: Math.min(.32, .1 * face + .035 * stack),
  };
}

export function shelfPreview(source: string): string {
  const { body } = separateFrontmatter(source.slice(0, 16384));
  const text = body.replace(/\r/g, '')
    .replace(/^```[^\n]*[\s\S]*?(?:\n```|(?![\s\S]))/gm, '')
    .replace(/<!--[^]*?-->|<\/?[a-zA-Z][\w:-]*(?:\s[^<>]*)?\/?>|!\[\[[^\]]*\]\]/g, ' ')
    .replace(/^\s*(?:#\s+.*|#{2,6}\s+|>\s*|(?:[-+*]|\d+\.)\s+(?:\[[ xX*!-]\]\s*)?)/gm, '')
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/g, '$1')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\s+/g, ' ').trim();
  return plainText(text.slice(0, 512)).slice(0, 140);
}
