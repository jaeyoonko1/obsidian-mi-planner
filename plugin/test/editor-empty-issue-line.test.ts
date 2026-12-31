// 일지에서 이슈 줄을 비우고 바로 새로 치면, 다른 곳에서 바뀌지 않았는데 충돌이 되고 저장이 멈춘다.
// 비운 줄을 저장할 때 actions.ts의 commitJournal이 원래 제목을 다시 써 넣어, 저장한 글과 파일이 달라지기 때문이다.
// 0.8.26까지 실패했다. fixture는 journal-promote.test.ts의 것을 옮겼다. 모든 글은 지어낸 것이다.
import {commitJournal} from '../src/actions';
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import type { App, Plugin } from 'obsidian';
import type { Context } from '../src/contract';
import { journalPath } from '../src/core/journal/link';
import { readDocument } from '../src/core/markdown/serialize';
import { createWorkspaceData } from '../src/data/workspace';
import { promoteRows, promotionTargets } from '../src/editor/lineEditor/rows';
import { foldPlan } from '../src/editor/fold';
import { EditorSave } from '../src/editor/save';

const today = '2026-12-23';
const path = journalPath(today);

async function fixture(t: TestContext, source: string) {
  const files = new Map([[path,source]]);
  const read = async (p: string) => files.get(p)!;
  const write = async (p: string, text: string) => { files.set(p,text); return text; };
  const process = async (p: string, fn: (text:string) => string) => write(p,fn(files.get(p)!));
  const file = (path: string) => ({path});
  const app = {
    vault: {
      on() {}, getFolderByPath: () => ({}), getFileByPath: (p: string) => files.has(p) ? file(p) : null,
      getMarkdownFiles: () => [file(path)], read: (f: {path:string}) => read(f.path), create: write,
      process: (f: {path:string}, fn: (text:string) => string) => process(f.path,fn),
      adapter: { exists: async (p:string) => files.has(p), read, write, process, async mkdir() {},
        trashSystem: async (p: string) => files.delete(p) },
    },
    fileManager: { trashFile: async (f: {path:string}) => files.delete(f.path) },
    metadataCache: { on() {}, getFileCache: () => null },
  } as unknown as App;
  const plugin = { registerEvent() {}, register: (cleanup: () => void) => t.after(cleanup) } as unknown as Plugin;
  const data = await createWorkspaceData(app,plugin,{ stringify: fields => Object.entries(fields).map(([key,value]) => key+': '+JSON.stringify(value)).join('\n')+'\n', parse: text => text.trimStart().startsWith('{') ? JSON.parse(text) :
    Object.fromEntries(text.trim().split(/\r?\n/).map(line => {
      const i = line.indexOf(': ');
      const value = line.slice(i+2);
      return [line.slice(0,i), /^(journal|jr\/)/.test(value) ? value : JSON.parse(value)];
    })) });
  const ctx = {data,today} as Context;
  const {rows} = readDocument(source);
  const targets = promotionTargets(rows,foldPlan(rows,new Set()),{ start:{index:0,offset:0}, end:{index:rows.length-1,offset:1} });
  return { files, data, ctx, promote: (journal = true) => promoteRows(ctx,journal ? path : undefined,rows,targets,source) };
}

for (const [name, emptied] of [['비우고', true], ['바로(대조)', false]] as const)
  test('이슈 줄을 ' + name + ' 새로 쳐도 충돌이 아니다', async t => {
    const { ctx, data, files, promote } = await fixture(t, '- 첫 일');
    await promote();
    const linked = files.get(path)!;
    assert.match(linked, /첫 일 \[\[T-\d+\]\]/);
    const typed = linked.replace('첫 일', '새로 친 글');
    let during: (() => void) | undefined;
    const save = new EditorSave({ initial: linked, read: () => data.read(path),
      commit: async (before, after) => {
        const written = await commitJournal(ctx, path, before, after);
        during?.(); // 비운 줄을 저장하는 동안 새로 친 것과 같다.
        during = undefined;
        return written;
      }, apply() {}, status() {}, recover() {} });
    if (emptied) {
      during = () => save.edit(typed);
      save.edit(linked.replace('첫 일 ', ''));
    } else save.edit(typed);
    await save.flush();
    assert.equal(save.state, 'saved');
    assert.match(files.get(path)!, /새로 친 글 \[\[T-\d+\]\]/);
  });
