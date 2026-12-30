import { styledChars, type StyledChar } from '../../core/markdown/inline';
import { samePoint, type EditorSelection } from '../keys';
import type { EditorSave } from '../save';

type Group = {
  before: string | null; after: string;
  start: EditorSelection; end: EditorSelection;
  count: number; time: number; typing: boolean;
};

// The Store (or column session) still owns undo. Match both sides of a replay
// so an external edit or an unrelated column never inherits this caret.
export class TypingHistory {
  private groups: Group[] = [];
  private current?: Group;

  edit(save: EditorSave, bytes: string, start: EditorSelection, end: EditorSelection, typed?: string) {
    if (save.draft === bytes) return;
    const time = performance.now();
    const prev = this.current;
    const typing = typed !== undefined;
    const count = typing ? Array.from(typed).length : 0;
    const join = typed !== '' && prev && prev.after === save.draft && save.dirty && typing && prev.typing &&
      samePoint(start.start,prev.end.end) && samePoint(start.start,start.end) &&
      time-prev.time < 700 && prev.count+count <= 40 && !(prev.count >= 32 && /^\s/.test(typed));
    if (join) {
      prev.after = bytes;
      prev.end = end;
      prev.time = time;
      prev.count += count;
    } else {
      save.checkpoint();
      this.current = {before:save.draft,after:bytes,start,end,count,time,typing};
      this.groups.push(this.current);
      if (this.groups.length > 20) this.groups.shift();
    }
    save.edit(bytes);
  }

  restore(from: string | null, to: string | null) {
    this.current = undefined;
    for (let i=this.groups.length-1; i>=0; i--) {
      const entry = this.groups[i];
      if (entry.after === from && entry.before === to) return entry.start;
      if (entry.before === from && entry.after === to) return entry.end;
    }
  }
}

export function closeMarkup(chars: StyledChar[], offset: number) {
  const prefix = chars.slice(0,offset).map(char=>char.ch).join('');
  const match = /(?:\*\*[^*]+\*\*|(?<!\*)\*[^*]+\*|\x60[^\x60]+\x60|~~[^~]+~~|==[^=]+==|(?<![\p{L}\p{N}_])_[^_]+_)$/u.exec(prefix);
  if (!match || prefix[match.index-1] === '\\') return;
  const original = chars.slice(match.index,offset);
  if (original.some(char=>char.atom || Object.values(char.style).some(Boolean))) return;
  const formatted = styledChars(match[0].startsWith('_') ? '*' + match[0].slice(1,-1) + '*' : match[0]);
  if (!formatted.length || formatted.length === original.length) return;
  chars.splice(match.index,original.length,...formatted);
  return match.index+formatted.length;
}
