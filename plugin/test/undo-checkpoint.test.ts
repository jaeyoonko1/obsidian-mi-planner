import assert from 'node:assert/strict';
import test from 'node:test';
import { EditorSave } from '../src/editor/save';

test('쓴 글을 지워 저장된 글과 같아져도 되돌리기 단계로 남는다',async()=>{
  let file: string | null = '머리\n';
  const written: string[] = [];
  const save = new EditorSave({initial:file,delay:60_000,recover() {},status() {},read:async()=>file,commit:async(_,after)=>{ written.push(after); file = after; }} as ConstructorParameters<typeof EditorSave>[0]);
  for (const text of ['머리\n하나','머리\n','머리\n둘']) { save.checkpoint(); save.edit(text); }
  await save.flush();
  assert.deepEqual(written,['머리\n하나','머리\n','머리\n둘']);
});
