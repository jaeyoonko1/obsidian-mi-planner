import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { frontmatter } from '../tools/vault-fixtures.mjs';
import { closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

test('WP71 Ctrl+휠로 노트, 일지, HTML 화면 확대와 축소', async ({}, info) => {
  await withIsolatedVault('MI-Zoom', info, async root => {
    await copyBuiltPlugin(root);
    await mkdir(join(root, 'MI/노트'), { recursive: true });
    await writeFile(join(root, '.obsidian/community-plugins.json'), '["mi-planner"]');
    await writeFile(join(root, '.obsidian/plugins/mi-planner/data.json'), JSON.stringify({ name: '합성', firstRunDone: true, updateCheck: false }));
    await writeFile(join(root, 'MI/노트/긴 글.md'), frontmatter({ mi_type: 'note', mi_id: 'N-7300' }, Array.from({ length: 90 }, (_, i) => '- 줄 ' + i).join('\n')));
    await writeFile(join(root, 'MI/노트/페이지.md'), frontmatter({ mi_type: 'note', mi_id: 'N-7301', mi_page: 'html' }, '<!doctype html><p style="height:3000px">합성</p>'));
  }, async p => {
    p.setDefaultTimeout(8000);
    await p.setViewportSize({ width: 1440, height: 900 });
    await p.getByRole('button', { name: /작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/ }).click();
    await closeTrustSettings(p);
    const level = () => p.evaluate(() => (window as any).require('electron').webFrame.getZoomLevel() as number);
    const wheel = async (delta: number, ctrl = true) => {
      if (ctrl) await p.keyboard.down('Control');
      await p.mouse.wheel(0, delta);
      if (ctrl) await p.keyboard.up('Control');
    };
    const over = async (selector: string) => {
      const box = (await p.locator(selector).first().boundingBox())!;
      const zoom = await p.evaluate(() => (window as any).require('electron').webFrame.getZoomFactor() as number);
      await p.mouse.move((box.x + box.width / 2) * zoom, (box.y + Math.min(box.height, 500) / 2) * zoom);
    };
    const nav = p.locator('[data-type=mi-nav]:visible');
    await over('.mi-jr:visible');
    await wheel(-100);
    await expect.poll(level).toBe(0.5);
    await wheel(-100);
    await expect.poll(level).toBe(1);
    await wheel(100);
    await expect.poll(level).toBe(0.5);
    await p.keyboard.press('Control+0');
    await expect.poll(level).toBe(0);

    await nav.locator('[data-node="MI/노트/긴 글.md"]').click();
    const scroller = p.locator('[data-type=mi-note]:visible .pscroll');
    await over('[data-type=mi-note]:visible .pscroll');
    await wheel(-100);
    await expect.poll(level).toBe(0.5);
    expect(await scroller.evaluate(el => el.scrollTop)).toBe(0);
    await wheel(300, false);
    await expect.poll(() => scroller.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    expect(await level()).toBe(0.5);
    await p.keyboard.press('Control+0');
    await expect.poll(level).toBe(0);

    await nav.locator('[data-node="MI/노트/페이지.md"]').click();
    await expect(p.locator('iframe:visible')).toHaveCount(1);
    await p.waitForTimeout(800);
    await over('iframe:visible');
    await wheel(-100);
    await expect.poll(level).toBe(0.5);
    await wheel(100);
    await expect.poll(level).toBe(0);
    await wheel(-100);
    await expect.poll(level).toBe(0.5);
    await p.frameLocator('iframe:visible').frameLocator('iframe').locator('p').click();
    await p.keyboard.press('Control+0');
    await expect.poll(level).toBe(0);
  });
});
