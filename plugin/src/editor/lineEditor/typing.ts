import { styledChars, type StyledChar } from '../../core/markdown/inline';
import { samePoint, type EditorSelection } from '../keys';
import type { EditorSave } from '../save';

type Group = {
  id: symbol;
  before: string | null; after: string;
  start: EditorSelection; end: EditorSelection;
  count: number; time: number; typing: boolean; cycle: boolean;
};

// The Store (or column session) still owns undo. Match both sides of a replay
// so an external edit or an unrelated column never inherits this caret.
export class TypingHistory {
  private groups: Group[] = [];
  private current?: Group;

  edit(save: EditorSave, bytes: string, start: EditorSelection, end: EditorSelection, typed?: string, cycle = false) {
    if (save.draft === bytes) return;
    const time = performance.now();
    const prev = this.current;
    const typing = typed !== undefined;
    const count = typing ? Array.from(typed).length : 0;
    // A rapid marker cycle is one edit. Saving the transient "done" or
    // "urgent" mark also changes the issue that survives a final unlink.
    const join = prev && prev.after === save.draft && time-prev.time < 700 && (
      save.dirty && cycle && prev.cycle && samePoint(start.start,prev.end.start) && samePoint(start.end,prev.end.end) ||
      typed !== '' && typing && prev.typing && samePoint(start.start,prev.end.end) &&
        samePoint(start.start,start.end) && prev.count+count <= 40 && !(prev.count >= 32 && /^\s/.test(typed)));
    if (join) {
      prev.after = bytes;
      prev.end = end;
      prev.time = time;
      prev.count += count;
    } else {
      save.checkpoint();
      this.current = {id:Symbol(),before:save.draft,after:bytes,start,end,count,time,typing,cycle};
      this.groups.push(this.current);
      if (this.groups.length > 20) this.groups.shift();
    }
    save.edit(bytes,undefined,typing ? this.current?.id : undefined);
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
  const match = /(?:\[[^\[\]\n]+\]\(https?:\/\/[^\s()<>"]+\)|\*\*[^*]+\*\*|(?<!\*)\*[^*]+\*|\x60[^\x60]+\x60|~~[^~]+~~|==[^=]+==|(?<![\p{L}\p{N}_])_[^_]+_)$/u.exec(prefix);
  if (!match || prefix[match.index-1] === '\\') return;
  // Inside an address these characters belong to it.
  if (/(?:^|[\s(])(?:https?:\/\/|www\.)[^\s<>"\[\]]*$/i.test(prefix.slice(0,match.index))) return;
  const original = chars.slice(match.index,offset);
  if (original.some(char=>char.atom || Object.values(char.style).some(Boolean))) return;
  const formatted = styledChars(match[0].startsWith('_') ? '*' + match[0].slice(1,-1) + '*' : match[0]);
  if (!formatted.length || formatted.length === original.length) return;
  chars.splice(match.index,original.length,...formatted);
  return match.index+formatted.length;
}
