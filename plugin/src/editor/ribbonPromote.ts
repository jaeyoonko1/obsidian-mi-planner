import { promote } from '../actions';
import type { Context, Data } from '../contract';
import { joinDocument, splitDocument } from '../core/journal/link';
import { taskTitle } from '../core/markdown/lines';
import { rowSource, type EditableRow } from '../core/markdown/serialize';

// Stage the task marker only in the parser input. The issue, ID counter and
// final linked line must share one Store transaction and one undo snapshot.
export async function promoteLine(ctx:Context,path:string,index:number,original:string,row:EditableRow) {
  const draft = splitDocument(original);
  if (draft.lines[index]?.text !== rowSource(row) || row.link) throw Error('일지가 바뀌었어요. 올릴 줄을 다시 선택하세요.');
  const text = taskTitle(row.text).replace(/(^|\s)\\(?=~(?:오늘|내일|모레|\d{1,2}\/\d{1,2})(?:\s|$)|!(?:\s|$))/g,'$1');
  draft.lines[index].text = rowSource({ ...row, text, mark:row.mark || ' ', kind:row.kind === 'n' ? 'n' : 'b' });
  const source = joinDocument(draft);
  if (source === original) return promote(ctx,path,index);
  const data:Data = {
    ...ctx.data,
    read: async file => {
      const actual = await ctx.data.read(file);
      if (file !== path) return actual;
      if (actual !== original) throw Error('일지가 바뀌었어요. 올릴 줄을 다시 선택하세요.');
      return source;
    },
    commit: (label,writes) => ctx.data.commit(label,writes.map(write =>
      write.path === path && 'text' in write ? { ...write, expected:original } : write)),
  };
  await promote({ ...ctx,data },path,index);
}
