import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { build } from '../plugin/node_modules/esbuild/lib/main.js';
import { chromium, type Browser, type Page, type TestInfo } from '../plugin/node_modules/@playwright/test/index.mjs';
import type { Data, Write } from '../plugin/src/contract';
import { launchObsidian } from '../tools/launch-obsidian.mjs';
import { planSidecarFixture } from '../tools/gen-perf.mjs';
import { repo } from '../tools/vault-fixtures.mjs';
import { onRendererError, closeTrustSettings, expect, test } from './harness';

const pluginId = 'mi-storage-qa';
const issuePath = 'MI/이슈/T-0001.md';
const journalPath = 'MI/일지/2026/2026-12-15.md';
const recoveryPath = 'MI/.mi/recovery.json';
const planPath = 'MI/제품/합성/Plan-9549.md';
const tsvPath = 'MI/제품/합성/Plan-9549.steps.tsv';
const planId = 'PL-PE2F01';
const journal = '---\nmi_type: journal\nmi_id: jr/2026-12-15\n---\n\n';
const issue = '---\nmi_type: issue\nmi_id: T-0001\ntitle: 합성 이슈\nlevel: issue\nstatus: todo\n---\n\n';
const link = '- [ ] 합성 이슈 [[T-0001]]\n';

declare global {
  interface Window {
    miStorageQa?: {
      data: Data;
      pause(path: string): void;
      reached: boolean;
      pendingError?: string;
      timings: Array<{ path: string; ms: number }>;
    };
  }
}

const probe = String.raw`
import { Plugin } from 'obsidian';
import { createData } from './src/data/index.ts';
export default class StorageProbe extends Plugin {
  async onload() {
    const original = this.app.vault.process;
    let blockedPath;
    const state = {
      timings: [],
      reached: false,
      pause(path) { blockedPath = path; },
      data: await createData(this.app, this),
    };
    this.app.vault.process = async function(file, ...args) {
      if (file.path === blockedPath) {
        state.reached = true;
        return new Promise(() => {});
      }
      const started = performance.now();
      try { return await original.call(this, file, ...args); }
      finally {
        if (file.path.endsWith('.steps.tsv')) state.timings.push({ path: file.path, ms: performance.now() - started });
      }
    };
    window.miStorageQa = state;
    this.register(() => {
      this.app.vault.process = original;
      delete window.miStorageQa;
    });
  }
}
`;

async function fixture(info: TestInfo, files: Array<[string, string]>): Promise<string> {
  const vault = info.outputPath('Storage-QA');
  const target = join(vault, '.obsidian', 'plugins', pluginId);
  const bundle = await build({
    stdin: { contents: probe, resolveDir: join(repo, 'plugin'), loader: 'ts' },
    platform: 'node', target: 'es2020', format: 'cjs', bundle: true, external: ['obsidian'], write: false,
  });
  const entries: Array<[string, string | Uint8Array]> = [
    ...files.map(([path, content]): [string, string] => [join(vault, path), content]),
    [join(target, 'main.js'), bundle.outputFiles[0].contents],
    [join(target, 'manifest.json'), JSON.stringify({
      id: pluginId, name: 'MI Storage QA', version: '0.0.1', minAppVersion: '1.5.0',
      author: 'QA', description: 'Isolated storage integration probe', isDesktopOnly: true,
    })],
    [join(vault, '.obsidian', 'community-plugins.json'), JSON.stringify([pluginId])],
  ];
  await Promise.all(entries.map(async ([path, content]) => {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content);
  }));
  return vault;
}

async function evidence(info: TestInfo, name: string, value: unknown) {
  const path = info.outputPath(name + '.json');
  await writeFile(path, JSON.stringify(value, null, 2) + '\n');
  await info.attach(name, { path, contentType: 'application/json' });
}

async function start(vault: string, info: TestInfo, phase: string) {
  const run = await launchObsidian(vault);
  const requests: string[] = [];
  const renderer: string[] = [];
  let browser: Browser | undefined;
  const close = async () => {
    try { await browser?.close(); }
    finally { await run.close(); }
    await evidence(info, phase + '-offline', { proxy: run.externalRequests, renderer: requests, diagnostics: renderer });
    expect(run.externalRequests).toEqual([]);
    expect(requests).toEqual([]);
    expect(renderer).toEqual([]);
  };
  try {
    browser = await chromium.connectOverCDP(run.endpoint);
    const context = browser.contexts()[0];
    context.on('request', request => {
      const url = new URL(request.url());
      if (/^(https?|wss?):$/.test(url.protocol) && url.hostname !== '127.0.0.1') requests.push(request.url());
    });
    const page = context.pages().find(entry => entry.url().startsWith('app://obsidian.md/'))
      ?? await context.waitForEvent('page', { timeout: 20_000 });
    onRendererError(page, error => renderer.push(error.message));
    await page.waitForFunction(name => window.app?.vault?.getName() === name && window.app.workspace?.layoutReady, basename(vault));
    const trust = page.getByRole('button', { name: /작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/ });
    await expect.poll(async () => await trust.isVisible() || await page.evaluate(() => !!window.miStorageQa)).toBe(true);
    if (await trust.isVisible()) {
      await trust.click();
      await page.waitForFunction(() => !!window.miStorageQa);
      await closeTrustSettings(page);
    }
    const version = await page.evaluate(() => window.require('electron').ipcRenderer.sendSync('version'));
    console.log(`${phase}: Obsidian ${version}`);
    return { page, close, version };
  } catch (error) {
    await close();
    throw error;
  }
}

async function commit(page: Page, label: string, writes: Write[]) {
  await page.evaluate(({ label, writes }) => window.miStorageQa!.data.commit(label, writes), { label, writes });
}

async function disk(vault: string, path: string): Promise<string> {
  return readFile(join(vault, path), 'utf8');
}

async function cleanQuit(page: Page) {
  const browser = page.context().browser();
  if (!browser) throw new Error('Obsidian CDP browser is missing.');
  await Promise.all([
    page.waitForEvent('close', { timeout: 15_000 }),
    expect.poll(() => browser.isConnected(), { timeout: 15_000 }).toBe(false),
    page.evaluate(() => {
      const command = window.app!.commands as unknown as { executeCommandById(id: string): boolean };
      setTimeout(() => {
        if (!command.executeCommandById('app:quit')) window.close();
      }, 0);
    }),
  ]);
}

test('S16/S17 Data conflict, normal restart, interrupted group and explicit replay', async ({}, info) => {
  test.setTimeout(150_000);
  const vault = await fixture(info, [[issuePath, issue + '초기 정본\n'], [journalPath, journal]]);
  const originalIssue = await disk(vault, issuePath);
  const external = issue + '외부 편집기 저장\n';
  const draft = issue + '저장 전 초안\n';
  const session = { tab: 'journal', selection: 'T-0001', folds: ['section-1'] };
  const first = await start(vault, info, 'initial-conflict');
  try {
    const base = await first.page.evaluate(path => window.miStorageQa!.data.read(path), issuePath);
    expect(base).toBe(originalIssue);
    await writeFile(join(vault, issuePath), external);
    await expect.poll(() => first.page.evaluate(path => window.miStorageQa!.data.read(path), issuePath)).toBe(external);
    const conflict = await first.page.evaluate(async ({ path, base, draft }) => {
      try { await window.miStorageQa!.data.commit('충돌 초안', [{ path, text: draft, expected: base }]); }
      catch (error) { return { name: (error as Error).name, actual: (error as { actual?: string }).actual }; }
      return null;
    }, { path: issuePath, base, draft });
    expect(conflict).toEqual({ name: 'Conflict', actual: external });
    expect(await disk(vault, issuePath)).toBe(external);
    expect(Object.values(JSON.parse(await disk(vault, recoveryPath)))).toContainEqual({
      label: '충돌 초안', writes: [{ path: issuePath, text: draft, expected: originalIssue }],
    });
    // Exercise the data-level copy and reload choices without a UI simulation.
    await commit(first.page, '초안 사본', [{ path: 'MI/노트/충돌 사본.md', text: draft, expected: null }]);
    expect(await disk(vault, 'MI/노트/충돌 사본.md')).toBe(draft);
    expect(await first.page.evaluate(path => window.miStorageQa!.data.read(path), issuePath)).toBe(external);
    await first.page.evaluate(value => window.miStorageQa!.data.remember('storage-qa-session', value), session);
    await cleanQuit(first.page);
  } finally {
    await first.close();
  }

  const updatedIssue = external + '묶음 편집\n';
  const writes = [
    { path: issuePath, text: updatedIssue, expected: external },
    { path: journalPath, text: journal + link, expected: journal },
  ];
  const interrupted = await start(vault, info, 'normal-restart-and-interrupt');
  try {
    expect(await interrupted.page.evaluate(() => window.miStorageQa!.data.state('storage-qa-session', null))).toEqual(session);
    expect(await disk(vault, issuePath)).toBe(external);
    await interrupted.page.evaluate(({ writes, journalPath }) => {
      const probe = window.miStorageQa!;
      probe.pause(journalPath);
      void probe.data.commit('중단할 저장', writes).catch(error => { probe.pendingError = String(error); });
    }, { writes, journalPath });
    await interrupted.page.waitForFunction(() => window.miStorageQa!.reached || window.miStorageQa!.pendingError);
    expect(await interrupted.page.evaluate(() => window.miStorageQa!.pendingError)).toBeUndefined();
    expect(await disk(vault, issuePath)).toBe(updatedIssue);
    expect(await disk(vault, journalPath)).toBe(journal);
    expect(Object.values(JSON.parse(await disk(vault, recoveryPath)))).toContainEqual({
      label: '중단할 저장', writes, before: [external, journal],
    });
  } finally {
    // The real isolated process is terminated after storing the journal intent,
    // while its second Vault write is blocked by the test probe.
    await interrupted.close();
  }

  const recovered = await start(vault, info, 'cold-restart-replay');
  try {
    expect(await recovered.page.evaluate(() => window.miStorageQa!.data.state('storage-qa-session', null))).toEqual(session);
    const pending = Object.values(JSON.parse(await disk(vault, recoveryPath))) as Array<{ label: string; writes: typeof writes; before: string[] }>;
    const entry = pending.find(record => record.label === '중단할 저장');
    expect(entry?.before).toEqual([external, journal]);
    expect(pending.find(record => record.label === '충돌 초안')?.writes[0].text).toBe(draft);
    const replay = [];
    for (const [index, write] of entry!.writes.entries()) {
      const current = await recovered.page.evaluate(path => window.miStorageQa!.data.read(path), write.path);
      if (current === write.text) continue;
      expect(current).toBe(entry!.before[index]);
      replay.push(write);
    }
    expect(replay.map(write => write.path)).toEqual([journalPath]);
    await commit(recovered.page, '명시적 재시도', replay);
    await expect.poll(async () => (await disk(vault, journalPath)).split(link).length - 1).toBe(1);
    await expect(commit(recovered.page, '같은 기대값으로 중복 시도', replay)).rejects.toThrow(/Conflict/);
    expect(await disk(vault, journalPath)).toBe(journal + link);
    const revised = issue.replace('status: todo', 'status: doing') + '완료 검증\n';
    await commit(recovered.page, '두 파일 묶음 갱신', [
      { path: issuePath, text: revised, expected: updatedIssue },
      { path: journalPath, text: journal + link + '- 추가 기록\n', expected: journal + link },
    ]);
    await recovered.page.evaluate(() => window.miStorageQa!.data.undo());
    expect(await disk(vault, issuePath)).toBe(updatedIssue);
    expect(await disk(vault, journalPath)).toBe(journal + link);
    await recovered.page.evaluate(() => window.miStorageQa!.data.redo());
    expect(await disk(vault, issuePath)).toBe(revised);
    expect(await disk(vault, journalPath)).toBe(journal + link + '- 추가 기록\n');
    await evidence(info, 'storage-recovery-evidence', {
      conflictPreserved: true, normalRestart: true, interruptedAfterFirstWrite: true, explicitReplayPaths: replay.map(write => write.path),
      finalLinks: 1, undoRedoFiles: 2, rawStateKeys: Object.keys(session),
    });
  } finally {
    await recovered.close();
  }
});

test('O-22 Data persists 9,549-row TSV on 30 measured saves', async ({}, info) => {
  test.setTimeout(120_000);
  const vault = await fixture(info, planSidecarFixture(9549, 1));
  const initialPlan = await disk(vault, planPath);
  const run = await start(vault, info, 'tsv-performance');
  try {
    const measured = await run.page.evaluate(async ({ planId, planPath, tsvPath }) => {
      const { data, timings } = window.miStorageQa!;
      const rows = await data.steps(planId);
      const firstId = rows[0].id;
      const lastId = rows[rows.length - 1].id;
      let planReindexes = 0;
      const metadata = window.app!.metadataCache;
      const ref = metadata.on('changed', file => { if (file.path === planPath) planReindexes++; });
      const totals = [];
      try {
        for (let index = 0; index <= 30; index++) {
          rows[0].note = `STORAGE-QA-${String(index).padStart(2, '0')}`;
          const start = performance.now();
          await data.writeSteps(planId, rows);
          const elapsed = performance.now() - start;
          if (index > 0) totals.push(elapsed);
        }
        return {
          totals, nativeWrites: timings.filter(entry => entry.path === tsvPath).map(entry => entry.ms).slice(1),
          count: rows.length, firstId, lastId, planReindexes,
        };
      } finally {
        metadata.offref(ref);
      }
    }, { planId, planPath, tsvPath });
    expect(measured.count).toBe(9549);
    expect(measured.totals).toHaveLength(30);
    expect(measured.nativeWrites).toHaveLength(30);
    // The first edit of an empty Plan body adds one line that points to the Step file.
    expect(measured.planReindexes).toBe(1);
    expect((await disk(vault, planPath)).startsWith(initialPlan.trimEnd())).toBe(true);
    const tsv = await disk(vault, tsvPath);
    const lines = tsv.trimEnd().split('\n');
    expect(lines).toHaveLength(9550);
    expect(lines[1].split('\t')[0]).toBe(measured.firstId);
    expect(lines[1]).toContain('STORAGE-QA-30');
    expect(lines.at(-1)?.split('\t')[0]).toBe(measured.lastId);
    const summarize = (samples: number[]) => {
      const sorted = [...samples].sort((a, b) => a - b);
      return { median: (sorted[14] + sorted[15]) / 2, p95: sorted[28], max: sorted.at(-1) };
    };
    const timings = {
      version: run.version, rows: measured.count, bytes: Buffer.byteLength(tsv), planReindexes: measured.planReindexes,
      fullSave: summarize(measured.totals), vaultProcess: summarize(measured.nativeWrites), ...measured,
    };
    console.log(JSON.stringify({ fullSave: timings.fullSave, vaultProcess: timings.vaultProcess, planReindexes: timings.planReindexes }));
    await evidence(info, 'storage-tsv-timings', timings);
  } finally {
    await run.close();
  }
});
