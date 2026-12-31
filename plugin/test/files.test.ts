// 0.8.20에서 실패하는 시험. 고친 뒤의 기대를 적었다. 자료는 모두 가상이다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { replaceFrontmatter, splitDocument } from '../src/data/document';
import { noteTree } from '../src/core/noteTree';
import { pageName } from '../src/views/pageModel';
import { Drafts } from '../src/data/drafts';

// Flat YAML 1.2 scalars, enough to show what a parse and stringify round trip does.
const yaml = {
  parse: (text: string) => Object.fromEntries(text.split('\n').filter(line => line && !line.startsWith('#')).map(line => {
    const [key, value] = line.split(': ');
    return [key, value.trim() !== '' && !Number.isNaN(Number(value)) ? Number(value) : value];
  })),
  stringify: (fields: object) => Object.entries(fields).map(([key, value]) => key + ': ' + value).join('\n') + '\n',
};

test('files 1 · changing mi_order keeps every other property byte for byte', () => {
  const text = '---\n# 설명\nmi_order: 1\n문서번호: 00123\n버전: 1.10\n---\n본문\n';
  const { fields } = splitDocument(text, yaml);
  assert.equal(replaceFrontmatter(text, { ...fields, mi_order: 2 }, yaml), text.replace('mi_order: 1', 'mi_order: 2'));
});

for (const name of ['보관', '휴지통']) test('files 4 · a note named ' + name + ' is refused or stays in the tree', () => {
  try { pageName(name); } catch { return; }
  const path = 'MI/노트/' + name + '/' + name + '.md';
  assert.ok(noteTree([{ id: 'N-0001', path, title: name, order: 0, step: '', issue: '' }], {}).has('MI/노트/' + name));
});

test('files 5 · a draft of N-0001 is not offered to another note created at the same path', async () => {
  const item = { path: 'MI/노트/A.md', before: '---\nmi_id: N-0001\n---\n가\n', text: '---\nmi_id: N-0001\n---\n가 나\n' };
  const store = { read: async () => JSON.stringify({ '00000000-0000-4000-8000-000000000001': item }) };
  const drafts = new Drafts(store as never, () => {});
  await drafts.load();
  const { draft } = (drafts.open as (path: string, id?: string) => { draft?: unknown })(item.path, 'N-0002');
  assert.equal(draft, undefined);
});

test('files 3 · a retired draft follows its note ID across folder changes and restart',async()=>{
  const path = 'MI/노트/A.md', next = 'MI/노트/폴더/A.md', id='N-0123';
  let disk:unknown={};
  const store = {read: async()=>JSON.stringify(disk), enqueueState:async(run:()=>Promise<void>)=>run(),
    updateInternal:async(_:string,fn:(value:unknown)=>unknown)=>{disk=fn(disk);}};
  const drafts = new Drafts(store as never,()=>{});
  const lease=drafts.open(path,id);
  lease.update({before:'원본',text:'초안'},'failed');
  lease.retire();
  await drafts.flush();
  const loaded = new Drafts(store as never,()=>{});
  await loaded.load();
  assert.equal(loaded.open(path,'N-0124').draft,undefined);
  assert.equal(loaded.open(next,id).draft?.text,'초안');
  assert.equal([...loaded.states][0].path,next);
});
