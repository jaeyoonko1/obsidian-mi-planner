import { readFile, writeFile } from 'node:fs/promises';
import { boardUI, isolatedBoards, issueHashes, personalParent, read, shared } from './wp24-boardHelpers';
import { join } from 'node:path';
import { repo } from '../tools/vault-fixtures.mjs';
import { desktop, main, nav, tick } from './auroraHarness';
import { expect, test } from './harness';
import { runFuzz } from './fuzz/run';
import type { Operation } from './fuzz/operations';

for (const theme of ['light','dark'] as const) {
  test('구조 · 순환 표시와 배치 복구 · ' + theme, async ({}, info) => {
    let before: Awaited<ReturnType<typeof issueHashes>>;
    const file = 'MI/.mi/boards/default (conflict).json';
    const raw = JSON.stringify({name:'합성 배치',placements:{[shared]:{parent:personalParent,order:3}}});
    await isolatedBoards(info, async (page,vault) => {
      const ui = boardUI(page);
      await ui.structure();
      await expect(ui.rows).toHaveCount(21);
      const banner = ui.tree.locator('.banner').filter({hasText:'순환'});
      for (const id of [personalParent,shared]) await expect(banner).toContainText(id);
      const recovered = ui.menu.locator('[data-board-id]').filter({hasText:'복구한 구조'});
      await expect(recovered).toHaveCount(1);
      await ui.open((await recovered.getAttribute('data-board-id'))!);
      await expect(ui.rows).toHaveCount(21);
      await expect(banner).toContainText(shared);
      for (const [width,height] of [[1440,900],[1040,800]]) {
        await page.setViewportSize({width,height});
        await tick(page);
        await page.screenshot({path:join(repo,'qa/screens/0.8.26','structure-'+theme+'-'+width+'x'+height+'.png')});
      }
      expect(await issueHashes(vault)).toEqual(before);
      expect(await read(vault,file)).toBe(raw);
    }, {theme, seed:async vault => {
      const path = 'MI/이슈/' + personalParent + '.md';
      await writeFile(join(vault,path),(await read(vault,path)).replace(/^parent:.*$/m,'parent: "[[' + shared + ']]"'));
      await writeFile(join(vault,file),raw);
      before = await issueHashes(vault);
    }});
  });

  test('할 일 · 제안 닫기와 초안 복귀 · ' + theme, async ({}, info) => {
    await desktop(info, async page => {
      await nav(page).locator('[data-nav=tasks]').click();
      const view = main(page);
      const list = view.locator('#tl2');
      const title = view.locator('[data-inline-add] [data-inline-input=title]');
      const add = view.locator('[data-a=add]');
      await list.focus();
      await page.keyboard.press('n');
      await title.fill('합성 검토 ~내일');
      const hint = view.locator('[data-inline-add] [data-inline-message]');
      await expect(hint).toContainText('요일');
      await title.press('Escape');
      await expect(title).toBeFocused();
      await expect(hint).not.toContainText('요일');
      await title.press('Escape');
      await expect(title).toBeHidden();
      await expect(list).toBeFocused();
      await add.click();
      await expect(title).toHaveValue('합성 검토 ~내일');
      for (const [width,height] of [[1440,900],[1040,800]]) {
        await page.setViewportSize({width,height});
        await tick(page);
        await page.screenshot({path:join(repo,'qa/screens/0.8.26','tasks-'+theme+'-'+width+'x'+height+'.png')});
      }
      await title.press('Escape');
      await expect(add).toBeFocused();
      await add.click();
      await title.fill('합성 저장');
      await title.press('Enter');
      await page.keyboard.press('Escape');
      await expect(title).toBeHidden();
      await expect(add).toBeFocused();
      await expect(list).toContainText('합성 저장');
    }, theme);
  });
}

test('R1 replay 8401', async ({}, info) => {
  test.setTimeout(300000);
  const trace: Operation[] = [
    {"screen":"fold","op":"open","keys":"-","target":"first","size":1,"wait":0},
    {"screen":"fold","op":"click","keys":"click","target":"first","size":1,"wait":0},
    {"screen":"fold","op":"key","keys":"Control+b","target":"first","size":1,"wait":0},
    {"screen":"fold","op":"key","keys":"Shift+End","target":"first","size":2,"wait":16},
    {"screen":"fold","op":"korean","keys":"한한","target":"last","size":2,"wait":0},
    {"screen":"fold","op":"key","keys":"Tab","target":"last","size":2,"wait":30},
    {"screen":"fold","op":"key","keys":"Control+s","target":"first","size":1,"wait":16},
    {"screen":"fold","op":"key","keys":"Shift+End","target":"last","size":1,"wait":0},
    {"screen":"fold","op":"key","keys":"Backspace","target":"last","size":3,"wait":16},
    {"screen":"fold","op":"letter","keys":"vvvv","target":"last","size":4,"wait":0},
    {"screen":"fold","op":"key","keys":"Shift+Tab","target":"first","size":3,"wait":0},
    {"screen":"fold","op":"key","keys":"Tab","target":"last","size":1,"wait":0},
    {"screen":"fold","op":"key","keys":"Delete","target":"last","size":4,"wait":8},
    {"screen":"fold","op":"key","keys":"Control+b","target":"last","size":1,"wait":0},
    {"screen":"fold","op":"key","keys":"Backspace","target":"first","size":2,"wait":0},
    {"screen":"fold","op":"letter","keys":"x","target":"first","size":1,"wait":0},
    {"screen":"fold","op":"compose","keys":"한","target":"last","size":1,"wait":0},
    {"screen":"fold","op":"key","keys":"Tab","target":"last","size":4,"wait":0},
    {"screen":"fold","op":"key","keys":"Control+End","target":"last","size":3,"wait":0},
    {"screen":"fold","op":"key","keys":"End","target":"first","size":2,"wait":0},
    {"screen":"fold","op":"key","keys":"Control+z","target":"first","size":1,"wait":0},
    {"screen":"fold","op":"key","keys":"Shift+End","target":"last","size":3,"wait":8},
    {"screen":"fold","op":"drag","keys":"drag","target":"first","size":4,"wait":30},
    {"screen":"fold","op":"click","keys":"click","target":"first","size":1,"wait":8},
    {"screen":"quote","op":"open","keys":"-","target":"first","size":1,"wait":0},
  ];
  await desktop(info, async (page,vault) => {
    const result = await runFuzz({ page, context:page.context(), vault, seed:8401, trace,
      steps:trace.length, log:console.log, output:info.outputPath('fuzz'), defer:true });
    expect(result.steps).toBe(trace.length);
    expect(result.failures).toEqual([]);
  });
});

test('R1 replay 90023', async ({}, info) => {
  test.setTimeout(300000);
  const trace: Operation[] = [
    {"screen":"ppt","op":"open","keys":"-","target":"first","size":1,"wait":0},
    {"screen":"ppt","op":"menu","keys":"menu","target":"last","size":4,"wait":0},
    {"screen":"ppt","op":"menu","keys":"menu","target":"first","size":1,"wait":0},
    {"screen":"ppt","op":"click","keys":"click","target":"first","size":4,"wait":0},
    {"screen":"ppt","op":"letter","keys":"vvv","target":"last","size":3,"wait":0},
    {"screen":"ppt","op":"key","keys":"Control+z","target":"last","size":2,"wait":16},
    {"screen":"ppt","op":"key","keys":"ArrowDown","target":"last","size":3,"wait":8},
    {"screen":"ppt","op":"key","keys":"Shift+End","target":"last","size":3,"wait":0},
    {"screen":"ppt","op":"letter","keys":"vv","target":"first","size":2,"wait":16},
    {"screen":"ppt","op":"burst","keys":"xx","target":"first","size":2,"wait":0},
    {"screen":"ppt","op":"double","keys":"double","target":"last","size":4,"wait":30},
    {"screen":"ppt","op":"letter","keys":"xxx","target":"first","size":3,"wait":16},
  ];
  await desktop(info, async (page,vault) => {
    const result = await runFuzz({ page, context:page.context(), vault, seed:90023, trace,
      steps:trace.length, log:console.log, output:info.outputPath('fuzz'), defer:true });
    expect(result.steps).toBe(trace.length);
    // Undo waits for the save, and the keys after it wait for the undo. The tester sees that undo
    // only on the last step, so compare the note with what the same keys give one at a time.
    for (const failure of result.failures) {
      const {view} = JSON.parse(await readFile(failure.path+'.json','utf8'));
      expect(view.source.text.split('---\n').at(-1)).toBe('**F84 introduction**\n![[F84.pptx]]vvx\n**F84** xxx');
      expect(failure.step).toBe(trace.length);
    }
  });
});
