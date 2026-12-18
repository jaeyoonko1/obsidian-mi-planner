// Measurement only (thread: note drag lag). Not part of the regular suite.
import { cp, mkdir, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { repo } from '../tools/vault-fixtures.mjs';
import { closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

const notes = 'MI/노트/';
const nav = (p: Page) => p.locator('[data-type=mi-nav]:visible');
const node = (p: Page, path: string) => nav(p).locator('[data-node="' + notes + path + '"]');
const name = (i: number) => 'P' + String(i).padStart(4, '0');

async function count(dir: string): Promise<number> {
  try { return (await readdir(dir, { recursive: true, withFileTypes: true })).filter(e => e.isFile()).length; } catch { return 0; }
}

const cases = [
  { n: 30, gap: false }, { n: 30, gap: true },
  { n: 150, gap: false }, { n: 150, gap: true },
  { n: 400, gap: true },
];
const background = Number(process.env.MI_DRAG_BG ?? 2000);

for (const { n, gap } of cases) test(`drag perf n=${n} ${gap ? 'gap' : 'contiguous'} bg=${background}`, async ({}, info) => {
  await withIsolatedVault('MI-DragPerf', info, async vault => {
    for (let i = 0; i < n; i++) {
      const file = join(vault, notes, name(i) + '.md');
      await mkdir(join(vault, notes), { recursive: true });
      await writeFile(file, ['---', 'mi_type: note', 'mi_id: N-' + String(i + 1).padStart(4, '0'), 'mi_order: ' + (gap ? (i + 1) * 10 : i), 'tags: ["mi"]', '---', name(i) + ' 본문', ''].join('\n'));
    }
    for (let i = 0; i < background; i++) {
      await mkdir(join(vault, notes, 'zz배경'), { recursive: true });
      await writeFile(join(vault, notes, 'zz배경', 'B' + i + '.md'), ['---', 'mi_type: note', 'mi_id: N-' + String(n + i + 1).padStart(4, '0'), 'mi_order: ' + i, 'tags: ["mi"]', '---', 'bg', ''].join('\n'));
    }
    await mkdir(join(vault, 'MI/.mi'), { recursive: true });
    await writeFile(join(vault, 'MI/.mi/ids.json'), JSON.stringify({ N: n + background, T: 0 }));
    await writeFile(join(vault, 'MI/.mi/tree.json'), JSON.stringify({ [notes + 'zz배경']: 99999 }));
    await copyBuiltPlugin(vault);
    const config = join(vault, '.obsidian');
    await cp(join(repo, 'theme', 'MI Aurora'), join(config, 'themes', 'MI Aurora'), { recursive: true });
    await writeFile(join(config, 'appearance.json'), JSON.stringify({ cssTheme: 'MI Aurora', theme: 'moonstone' }));
    await writeFile(join(config, 'app.json'), JSON.stringify({ alwaysUpdateLinks: true, trashOption: 'local', nativeMenus: false }));
    await writeFile(join(config, 'community-plugins.json'), JSON.stringify(['mi-planner']));
    await writeFile(join(config, 'plugins/mi-planner/data.json'), JSON.stringify({ firstRunDone: true, name: '나', density: 'compact', start: 'today' }));
    (info as unknown as { vault: string }).vault = vault;
  }, async p => {
    const vault = (info as unknown as { vault: string }).vault;
    p.setDefaultTimeout(60000);
    await p.waitForFunction(() => window.app!.metadataCache.initialized && window.app!.metadataCache.isCacheClean(), null, { timeout: 120000 });
    await p.setViewportSize({ width: 1440, height: 900 });
    await p.getByRole('button', { name: /작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/ }).click();
    await expect(nav(p).locator('[data-node]').first()).toBeVisible();
    await closeTrustSettings(p);
    const src = node(p, name(10) + '.md'), dst = node(p, name(0) + '.md');
    await expect(src).toBeVisible();
    await p.waitForTimeout(1500);
    await p.evaluate(() => {
      const w = window as unknown as { miLong: number[]; miOver: number[] };
      w.miLong = []; w.miOver = [];
      new PerformanceObserver(list => { for (const e of list.getEntries()) w.miLong.push(Math.round(e.duration)); }).observe({ type: 'longtask' });
      document.addEventListener('dragover', () => { const t = performance.now(); requestAnimationFrame(() => w.miOver.push(performance.now() - t)); }, true);
    });
    const cdp = await p.context().newCDPSession(p);
    await cdp.send('Performance.enable');
    const metric = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m: { name: string; value: number }) => [m.name, m.value]));
    const m0 = await metric();
    const overMs = await p.evaluate(() => {
      const rows = [...document.querySelectorAll<HTMLElement>('[data-type=mi-nav] [data-node]')].slice(0, 12);
      const dt = new DataTransfer();
      rows[10].dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
      const boxes = rows.map(r => r.getBoundingClientRect());
      const t = performance.now();
      for (let i = 0; i < 200; i++) {
        const r = rows[i % 10], box = boxes[i % 10];
        r.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: box.x + 20, clientY: box.y + 3 }));
      }
      const per = (performance.now() - t) / 200;
      rows[10].dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }));
      return Math.round(per * 1000) / 1000;
    });
    const m1 = await metric();
    const per = (k: string) => Math.round((m1[k] - m0[k]) / 200 * (k.endsWith('Duration') ? 1e6 : 1000)) / 1000;
    console.log('DRAGOVER ' + JSON.stringify({ n, layoutMs: per('LayoutDuration'), styleMs: per('RecalcStyleDuration'), scriptMs: per('ScriptDuration'), layouts: per('LayoutCount'), styles: per('RecalcStyleCount'), nodes: m1.Nodes }));
    const b = (await dst.boundingBox())!;
    const before = await count(join(vault, 'MI/보관'));
    await p.evaluate(() => {
      const w = window as unknown as { miDrop: number; miDom: number };
      w.miDrop = 0; w.miDom = 0;
      document.addEventListener('drop', () => { w.miDrop = performance.now(); }, true);
      const host = document.querySelector('[data-type=mi-nav]')!;
      new MutationObserver(() => {
        if (!w.miDom && w.miDrop && host.querySelector('[data-node]')?.getAttribute('data-node')?.endsWith('P0010.md')) w.miDom = performance.now();
      }).observe(host, { subtree: true, childList: true, attributes: true });
    });
    const t0 = Date.now();
    await src.dragTo(dst, { targetPosition: { x: 60, y: b.height * 0.2 } });
    const dragToMs = Date.now() - t0;
    const hoverLong: number[] = [];
    const overFrames = await p.evaluate(() => (window as unknown as { miOver: number[] }).miOver.splice(0));
    await expect.poll(() => nav(p).locator('[data-node]').first().getAttribute('data-node'), { timeout: 120000, intervals: [20] }).toBe(notes + name(10) + '.md');
    const hoverMs = dragToMs;
    const domMs = Date.now() - t0 - dragToMs;
    await expect.poll(() => p.evaluate(() => (window.app!.plugins.plugins['mi-planner'] as unknown as { host: { context: { data: { tree?: { moving(): boolean } } } } }).host.context.data.tree?.moving() ?? false), { timeout: 120000, intervals: [20] }).toBe(false);
    // Wait for index/UI to settle: no long task for 1s.
    let last = -1;
    for (let k = 0; k < 120; k++) { await p.waitForTimeout(500); const c = await count(join(vault, 'MI/보관')); if (c === last) break; last = c; }
    const settleMs = Date.now() - t0 - 500;
    const dropLong = await p.evaluate(() => (window as unknown as { miLong: number[] }).miLong.splice(0));
    const backups = (await count(join(vault, 'MI/보관'))) - before;
    const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
    const p95 = (xs: number[]) => xs.length ? [...xs].sort((x, y) => x - y)[Math.floor(xs.length * .95)] : 0;
    const result = { n, gap, background, overMs, hoverMs, dragoverEvents: overFrames.length, dragoverFrameP95: Math.round(p95(overFrames)), hoverLongTasks: hoverLong.length, hoverLongMax: Math.max(0, ...hoverLong),
      domMs, settleMs, dropLongTasks: dropLong.length, dropLongSum: sum(dropLong), dropLongMax: Math.max(0, ...dropLong), backupFilesWritten: backups };
    console.log('DRAGPERF ' + JSON.stringify(result));
  });
});
