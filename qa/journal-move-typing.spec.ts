import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { desktop, main, nav } from './auroraHarness';
import { expect, test } from './harness';

// 2026-12-11을 글에 커서를 둔 채 연 뒤, 화면을 옮기고 본문을 누르지 않고 친다.
const text = 'qwertyuiop';
const routes: Record<string, [day: string, move: (p: Page) => Promise<void>]> = {
  '이전 날 단추': ['2026-12-10', p => main(p).locator('[data-jr-nav=prev]').click()],
  '날짜 띠': ['2026-12-09', p => main(p).locator('.jr-strip [data-jr-open="2026-12-09"]').click()],
  'Esc 뒤 Alt+PageUp': ['2026-12-10', async p => { await p.keyboard.press('Escape'); await p.keyboard.press('Alt+PageUp'); }],
  '월간에서 화살표와 Enter': ['2026-12-10', async p => {
    await p.keyboard.press('Alt+3');
    await p.waitForTimeout(900);
    await p.keyboard.press('ArrowLeft');
    await p.waitForTimeout(300);
    await p.keyboard.press('Enter');
  }],
  '월간에서 아래 화살표와 Enter': ['2026-12-18', async p => {
    await p.keyboard.press('Alt+3');
    await p.waitForTimeout(900);
    await p.keyboard.press('ArrowDown');
    await p.waitForTimeout(300);
    await p.keyboard.press('Enter');
  }],
  '다른 탭에 갔다 오기': ['2026-12-11', async p => {
    await p.evaluate(async () => {
      const app = window.app as any;
      const note = app.vault.getMarkdownFiles().find((f: any) => f.path.startsWith('MI/노트/'));
      await app.workspace.getLeaf('tab').openFile(note);
    });
    await p.waitForTimeout(1200);
    await p.locator('.mod-root .workspace-tab-header').filter({ hasText: '일지' }).first().click();
  }],
};
const journals = async (vault: string) => {
  const root = join(vault, 'MI/일지'), found: Record<string, string> = {};
  for (const name of await readdir(root, { recursive: true }))
    if (name.endsWith('.md')) found[name.replaceAll('\\', '/')] = await readFile(join(root, name), 'utf8');
  return found;
};
for (const [name, [day, move]] of Object.entries(routes))
  test('일지에서 옮긴 뒤 바로 친 글이 보이는 날짜에 남는다 · ' + name, async ({}, info) => {
    test.setTimeout(120000);
    await desktop(info, async (p, vault) => {
      await mkdir(join(vault, 'MI/일지/2026'), { recursive: true });
      for (const d of ['2026-12-09', '2026-12-10', '2026-12-18'])
        await writeFile(join(vault, 'MI/일지/2026', d + '.md'), '---\nmi_type: "journal"\nmi_id: "jr/' + d + '"\n---\n- 지난 글\n');
      await expect(nav(p).locator('[data-date="2026-12-10"]')).toBeVisible();
      await nav(p).locator('[data-date="2026-12-11"]').click();
      await expect(main(p).locator('.jr-day.selected[data-day="2026-12-11"] .le:visible')).toBeFocused();
      await move(p);
      await expect(main(p).locator('.jr-day.selected[data-day="' + day + '"] .le:visible')).toBeVisible();
      await p.waitForTimeout(800);
      const before = await journals(vault);
      await p.screenshot({ path: info.outputPath('opened.png') });
      await p.keyboard.type(text, { delay: 60 });
      await p.waitForTimeout(6000);
      await p.screenshot({ path: info.outputPath('after.png') });
      const after = await journals(vault), file = '2026/' + day + '.md';
      expect(Object.keys(after).filter(f => f !== file && after[f] !== before[f]), '글이 들어간 다른 날짜').toEqual([]);
      expect(after[file]).toContain(text);
    }, 'light');
  });

// 커서가 글에 없으면 k가 할 일 목록의 줄을 고르고, 띄어쓰기나 x가 그 이슈를 완료로 바꾼다.
test('일지에서 날짜를 넘긴 뒤 친 글이 이슈를 바꾸지 않는다', async ({}, info) => {
  test.setTimeout(120000);
  await desktop(info, async (p, vault) => {
    const issues = async () => {
      const root = join(vault, 'MI/이슈'), found: Record<string, string> = {};
      for (const name of await readdir(root, { recursive: true }))
        if (name.endsWith('.md')) found[name] = (await readFile(join(root, name), 'utf8')).match(/^(status|planned):.*/gm)?.join(' ').replaceAll('"', '') ?? '';
      return found;
    };
    await nav(p).locator('[data-date="2026-12-12"]').click();
    await expect(main(p).locator('.jr-day.selected[data-day="2026-12-12"] .le:visible')).toBeFocused();
    await p.keyboard.press('Escape');
    await p.keyboard.press('Alt+PageUp');
    await expect(main(p).locator('.jr-day.selected[data-day="2026-12-11"] .le:visible')).toBeVisible();
    await p.waitForTimeout(800);
    const before = await issues();
    await p.keyboard.type('check', { delay: 60 });
    await p.screenshot({ path: info.outputPath('k.png') });
    await p.keyboard.type(' list', { delay: 60 });
    await p.waitForTimeout(400);
    await p.screenshot({ path: info.outputPath('after.png') });
    await p.waitForTimeout(3000);
    expect(await issues()).toEqual(before);
  }, 'light');
});
