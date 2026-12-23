import { cp, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { repo } from '../tools/vault-fixtures.mjs';
import { closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

test('PPT 단축키와 입력 중 서식', async ({}, info) => {
  await withIsolatedVault('MI-PptKeys', info, async vault => {
    await cp(join(repo,'sample-vault'),vault,{recursive:true});
    await copyBuiltPlugin(vault);
    await cp(join(repo,'plugin/test/fixtures/office/basic.pptx'),join(vault,'기존.pptx'));
    await writeFile(join(vault,'.obsidian/plugins/mi-planner/data.json'),JSON.stringify({firstRunDone:true,officeEnabled:true,updateCheck:false}));
  }, async p => {
    await p.setViewportSize({width:1440,height:900});
    await p.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
    await expect(p.locator('[data-type=mi-nav]:visible [data-nav=today]')).toBeAttached();
    await closeTrustSettings(p);
    await p.evaluate(async () => {
      const app = window.app!;
      await app.workspace.getLeaf('tab').openFile(app.vault.getFileByPath('기존.pptx')!,{active:true});
    });
    const view = p.locator('.mod-root .pptx-view:visible');
    const box = view.locator('.pptx-canvas .pptx-slide [data-editable="1"]').first();
    const runs = () => box.evaluate(b=>[...b.querySelectorAll<HTMLElement>('[data-run]')].map(r=>r.textContent+':'+getComputedStyle(r).fontWeight));
    await expect(view.locator('.pptx-counter')).toHaveText('1 / 5');

    // Typed text is committed first, the selection stays, and typing goes on.
    await box.dblclick();
    await p.keyboard.press('Control+a');
    await p.keyboard.type('Second');
    await p.keyboard.press('Control+a');
    await p.keyboard.press('Control+b');
    await expect.poll(runs).toEqual(['Second:700']);
    await p.keyboard.press('End');
    await p.keyboard.type(' tail');
    for (let i=0;i<4;i++) await p.keyboard.press('Shift+ArrowLeft');
    await p.keyboard.press('Control+b');
    await expect.poll(runs).toEqual(['Second :700','tail:400']);
    await expect.poll(()=>p.evaluate(()=>getSelection()!.toString())).toBe('tail');
    await p.keyboard.type('END');
    await p.keyboard.press('Escape');
    await expect.poll(runs).toEqual(['Second :700','END:400']);
    await expect(p.locator('.notice').filter({hasText:'편집하지 못했어요'})).toHaveCount(0);

    // Obsidian used to swallow these before the deck saw them.
    await p.keyboard.press('Escape');
    await p.keyboard.press('Control+d');
    await expect(view.locator('.pptx-counter')).toHaveText('2 / 6');
    await p.keyboard.press('Control+f');
    await expect(p.locator('.modal:visible')).toContainText('찾기 및 바꾸기');
  });
});
