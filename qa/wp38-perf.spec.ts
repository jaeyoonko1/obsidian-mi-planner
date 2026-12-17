import { readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Data } from '../plugin/src/contract';
import { nav, setup } from './auroraHarness';
import { closeTrustSettings, expect, test, withIsolatedVault } from './harness';

async function seed(root: string) {
  await setup(root, 'dark', 'normal');
  const dir = join(root, 'MI/이슈');
  const missing = 10000 - (await readdir(dir)).filter(file => file.endsWith('.md')).length;
  for (let start = 0; start < missing; start += 64) {
    await Promise.all(Array.from({ length: Math.min(64, missing - start) }, (_, offset) => {
      const n = start + offset;
      const id = 'T-' + (10000 + n);
      const title = (n < 5000 ? '합성측정' : '기준') + ' ' + id;
      return writeFile(join(dir, id + '.md'), [
        '---', 'mi_type: "issue"', 'mi_id: "' + id + '"', 'title: "' + title + '"', 'aliases: ["' + title + '"]',
        'level: "issue"', 'mi_order: ' + n, 'status: "' + ['todo','doing','hold','done'][n % 4] + '"',
        'priority: "normal"', 'created: "2026-12-15T09:00:00+09:00"', 'updated: "2026-12-15T09:00:00+09:00"', '---', '',
      ].join('\n'));
    }));
  }
}

test('WP38 10k issues', async ({}, info) => {
  test.setTimeout(600_000);
  await withIsolatedVault('MI-WP38-Perf', info, seed, async page => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole('button', { name: /작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/ }).click();
    await expect(nav(page).locator('[data-nav=issues]')).toBeVisible({ timeout: 120_000 });
    await closeTrustSettings(page);
    const report = await page.evaluate(async () => {
      const app = window.app!;
      const { host } = app.plugins.plugins['mi-planner'] as unknown as {
        host: { context: { data: Data }; open(kind: string): Promise<void> }
      };
      const data = host.context.data;
      if (data.issues.size !== 10000) throw Error('Indexed ' + data.issues.size);
      const samples = { open: [], search: [], sort: [], board: [], move: [] } as Record<string, number[]>;
      const frame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      const find = (selector: string) => document.querySelector<HTMLElement>('.mod-root ' + selector);
      const rows = () => document.querySelectorAll<HTMLElement>('.mi-issues tr[data-issue]');
      const count = () => find('.mi-issues table')?.getAttribute('aria-rowcount');
      const first = () => rows()[0]?.dataset.issue;
      const wait = async (name: string, ready: () => boolean) => {
        const start = performance.now();
        while (!ready()) {
          if (performance.now() - start > 10000) throw Error(name + ': ' + [count(), first(), find('.kb-live')?.textContent]);
          await frame();
        }
        await frame();
      };
      async function measure(name: string, act: () => void, ready: () => boolean) {
        const start = performance.now();
        act();
        await wait(name, ready);
        samples[name].push(performance.now() - start);
      }
      let reads = 0, commits = 0, inputReads = 0, maxRows = 0, maxCards = 0, maxNodes = 0;
      const read = data.read, commit = data.commit;
      data.read = path => {
        if (path.startsWith('MI/이슈/')) reads++;
        return read(path);
      };
      data.commit = (label, writes) => {
        commits++;
        return commit(label, writes);
      };
      try {
        for (let i = 0; i < 30; i++) {
          // Recreate both leaves on the same loaded vault. Exclude startup and teardown.
          await host.open('today');
          for (const type of ['mi-issues', 'mi-kanban']) app.workspace.getLeavesOfType(type).forEach(leaf => leaf.detach());
          await frame();
          await measure('open', () => document.querySelector<HTMLElement>('[data-nav=issues]')!.click(),
            () => count() === '10001' && !!first());
          const scroll = find('.mi-issues-scroll')!;
          const limit = Math.ceil(scroll.clientHeight / find('.mi-issues-measure')!.offsetHeight) + 12;
          maxRows = Math.max(maxRows, rows().length);
          if (rows().length > limit) throw Error('Too many mounted rows: ' + rows().length);
          const input = find('.mi-issues input[type=search]') as HTMLInputElement;
          const before = reads;
          await measure('search', () => {
            input.value = '합성측정';
            input.dispatchEvent(new InputEvent('input', { bubbles: true }));
          }, () => count() === '5001' && first() === 'T-10000');
          scroll.scrollTop = scroll.scrollHeight;
          await wait('last', () => [...rows()].at(-1)?.dataset.issue === 'T-14999');
          maxRows = Math.max(maxRows, rows().length);
          if (rows().length > limit) throw Error('Too many mounted rows at end');
          find('.mi-issues [data-if=reset]')!.click();
          await wait('reset', () => count() === '10001' && first() === 'T-0501');
          const unsorted = rows()[0];
          await measure('sort', () => find('[data-issue-sort=title]')!.click(),
            () => find('[data-issue-head=title]')?.getAttribute('aria-sort') === 'ascending' && !unsorted.isConnected && !!first());
          inputReads += reads - before;
          const sorted = rows()[0];
          find('.mi-issues [data-if=reset]')!.click();
          await wait('manual', () => count() === '10001' && !sorted.isConnected && first() === 'T-0501');
          await measure('board', () => find('[data-issues=kanban]')!.click(),
            () => !!find('.mi-kanban [data-kb-card]') && find('.mi-kanban .vh .sub')?.textContent === '10000건');
          const cards = [...document.querySelectorAll<HTMLElement>('.mi-kanban [data-kb-card]')];
          maxCards = Math.max(maxCards, cards.length);
          maxNodes = Math.max(maxNodes, find('.mi-kanban')!.querySelectorAll('*').length);
          const card = cards.find(el => el.closest('[data-kb-column=hold]') && /^T-1\d{4}$/.test(el.dataset.kbCard!))!;
          const grip = card.querySelector<HTMLElement>('[data-kb-grip]')!;
          const id = card.dataset.kbCard!;
          const prior = commits;
          await measure('move', () => {
            grip.focus();
            for (const key of [' ', 'ArrowRight', 'Enter']) grip.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
          }, () => data.issues.get(id)?.status === 'done' &&
            !!find('[data-kb-column=done] [data-kb-card="' + id + '"]') && !!find('.kb-live')?.textContent?.includes('이동했어요'));
          if (commits !== prior + 1) throw Error('Unexpected commits: ' + (commits - prior));
        }
      } finally {
        data.read = read;
        data.commit = commit;
      }
      return { samples, inputReads, commits, maxRows, maxCards, maxNodes };
    });
    const { samples, ...counts } = report;
    console.log('WP38', counts);
    for (const [name, values] of Object.entries(samples)) {
      expect(values).toHaveLength(30);
      values.sort((a, b) => a - b);
      console.log(name, 'p50/p95 (ms)', values[14].toFixed(1), values[28].toFixed(1));
    }
    await info.attach('wp38-perf', { body: JSON.stringify(report), contentType: 'application/json' });
    expect(counts.inputReads).toBe(0);
    expect(counts.commits).toBe(30);
    expect(counts.maxCards).toBeLessThan(200);
  });
});
