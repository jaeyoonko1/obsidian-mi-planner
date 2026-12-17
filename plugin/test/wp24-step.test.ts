import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import test from 'node:test';
import type { build } from 'esbuild';
import type { Context, Write } from '../src/contract';
import { assertCurrent } from '../src/data/conflict';
import { replaceFrontmatter, splitDocument } from '../src/data/document';

const nodeRequire = createRequire(resolve('package.json'));
const yaml = { parse: JSON.parse, stringify: JSON.stringify };
const path = 'MI/노트/합성.md';
const noteId = 'N-0001';
const original = `---\r\n${JSON.stringify({ mi_type: 'note', mi_id: noteId, mi_step: 'S1' })}\r\n---\r\n초기 본문\r\n`;
const externalBody = '외부 본문\r\n끝 공백  \r\n';
const external = replaceFrontmatter(original, { ...splitDocument(original, yaml).fields, mi_step: 'S2' }, yaml)
  .replace('초기 본문\r\n', externalBody);

async function loadLinkStep() {
  const bundle = await (nodeRequire('esbuild').build as typeof build)({
    entryPoints: ['src/editor/ribbonInsert.ts'], platform: 'node', bundle: true, external: ['obsidian'], write: false,
  });
  const module = { exports: {} as typeof import('../src/editor/ribbonInsert') };
  const requireHost = (id: string) => id === 'obsidian'
    ? { Modal: class {}, parseYaml: yaml.parse, stringifyYaml: yaml.stringify }
    : nodeRequire(id);
  new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(module, module.exports, requireHost);
  return module.exports.linkStep;
}

let linkStep: Awaited<ReturnType<typeof loadLinkStep>>;
test.before(async () => { linkStep = await loadLinkStep(); });

async function fixture() {
  let file = original;
  let beforeStoreCheck: (() => void) | undefined;
  let open = false;
  let refreshed = 0;
  const operations: string[] = [];
  const notices: string[] = [];
  const writes: Write[] = [];
  const input = { value: '', oninput: () => {} };
  const list = { innerHTML: '', inert: false, onclick: async (_event: { target: { dataset: { step: string } } }) => {} };
  const cancel = {};
  const submit = {};
  const panel = {
    setAttribute() {},
    querySelector(selector: string) {
      return { button: cancel, input, '.mi-options': list, '[type=submit]': submit }[selector];
    },
    showModal() { open = true; },
    close() { open = false; },
  };
  const shell = { isConnected: true, ownerDocument: { createElement: () => panel }, append() {} } as unknown as HTMLElement;
  const ctx = {
    data: {
      issues: new Map(),
      notes: new Map([[noteId, { id: noteId, path, step: 'S1' }]]),
      plans: new Map([['P1', { id: 'P1', productName: '합성 제품', plan: '합성 Plan' }]]),
      steps: async () => [{ kind: 'mi', id: 'S3', code: 'S3', name: '내 Step' }],
      read: async (readPath: string) => { assert.equal(readPath, path); operations.push('read'); return file; },
      commit: async (label: string, [write]: Write[]) => {
        assert.equal(label, '노트 Step 연결');
        assert.ok('fields' in write && write.expected !== undefined);
        operations.push('commit');
        writes.push(write);
        beforeStoreCheck?.();
        assertCurrent(write.path, write.expected, file);
        file = replaceFrontmatter(file, { ...splitDocument(file, yaml).fields, ...write.fields }, yaml);
      },
    },
    notify: (message: string) => notices.push(message),
    refresh: () => { refreshed++; },
  } as unknown as Context;
  await linkStep(shell, ctx, path, () => assert.fail('A note Step belongs in frontmatter.'), async () => {
    operations.push('flush');
    return true;
  });
  assert.equal(open, true);
  input.value = '내 Step';
  input.oninput();
  assert.match(list.innerHTML, /data-step="S3"/);
  return {
    writes, notices, operations,
    get file() { return file; }, get open() { return open; }, get refreshed() { return refreshed; },
    setFile: (text: string) => { file = text; },
    changeBeforeWrite: (text: string) => { beforeStoreCheck = () => { file = text; }; },
    choose: () => list.onclick({ target: { dataset: { step: 'S3' } } }),
    assertChoiceRetained() {
      assert.equal(open, true);
      assert.equal(list.inert, false);
      assert.equal(input.value, '내 Step');
      assert.match(list.innerHTML, /data-step="S3"/);
      assert.equal(refreshed, 0);
    },
  };
}

test('Step selection rejects S1 → external S2 → local S3 while the note index still reports S1', async () => {
  const run = await fixture();
  run.setFile(external);
  await run.choose();
  assert.equal(run.writes.length, 0);
  assert.deepEqual(run.operations, ['flush', 'read']);
  assert.equal(run.file, external);
  assert.match(run.notices[0], /다시 여세요/);
  run.assertChoiceRetained();
});

test('Step selection rejects a different note ID at the same path even when the Step is unchanged', async () => {
  const run = await fixture();
  const replacement = original.replace(noteId, 'N-0002').replace('초기 본문\r\n', externalBody);
  run.setFile(replacement);
  await run.choose();
  assert.equal(run.writes.length, 0);
  assert.equal(run.file, replacement);
  assert.match(run.notices[0], /다시 여세요/);
  run.assertChoiceRetained();
});

test('Step selection keeps external body bytes and uses that exact file as the write precondition', async () => {
  const run = await fixture();
  const changed = original.replace('초기 본문\r\n', externalBody);
  run.setFile(changed);
  await run.choose();
  assert.deepEqual(run.operations, ['flush', 'read', 'commit']);
  assert.deepEqual(run.writes, [{ path, fields: { mi_step: 'S3' }, expected: changed }]);
  assert.equal(run.file, changed.replace('"S1"', '"S3"'));
  assert.deepEqual(run.notices, []);
  assert.equal(run.open, false);
  assert.equal(run.refreshed, 1);
});

test('Step selection leaves the late external edit untouched when the Store precondition fails', async () => {
  const run = await fixture();
  run.changeBeforeWrite(external);
  await run.choose();
  assert.deepEqual(run.writes, [{ path, fields: { mi_step: 'S3' }, expected: original }]);
  assert.equal(run.file, external);
  assert.match(run.notices[0], /다시 저장하세요/);
  run.assertChoiceRetained();
});
