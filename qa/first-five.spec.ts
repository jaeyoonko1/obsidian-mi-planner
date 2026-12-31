import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { repo } from '../tools/vault-fixtures.mjs';
import { closeTrustSettings, copyBuiltPlugin, expect, journal, settleJournal, test, withIsolatedVault } from './harness';

const today = '2026-12-31';
const settings = '.obsidian/plugins/mi-planner/data.json';
async function install(vault: string, theme: string, firstRunDone = false) {
  await copyBuiltPlugin(vault);
  await writeFile(join(vault,'.obsidian/community-plugins.json'),'["mi-planner"]');
  await writeFile(join(vault,'.obsidian/appearance.json'),JSON.stringify({theme:theme === 'light' ? 'moonstone' : 'obsidian'}));
  await writeFile(join(vault,settings),JSON.stringify({firstRunDone,updateCheck:false,advancedMotion:true}));
}
async function start(page: Page) {
  await page.setViewportSize({width:1440,height:900});
  await page.clock.setFixedTime(new Date(today+'T09:10:00+09:00'));
  await page.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
  await closeTrustSettings(page);
  await expect(journal(page)).toBeVisible();
  await settleJournal(page);
}
async function reload(page: Page) {
  await page.evaluate(async () => {
    const plugins = (window as any).app.plugins;
    await plugins.disablePlugin('mi-planner');
    await plugins.enablePlugin('mi-planner');
  });
  await expect(page.locator('#side [data-action=guide-help]:visible')).toBeVisible();
}

for (const theme of ['light','dark']) test('처음 5분 · 실제 작업과 다시 열기 · '+theme, async ({},info) => {
  let vault = '';
  await withIsolatedVault('MI-FirstFive',info,async dir => {
    vault = dir;
    await install(dir,theme);
  },async page => {
    await start(page);
    const panel = page.locator('.mi-guide');
    const progress = panel.locator('[role=status]');
    const editor = journal(page).locator('.jr-sheet:not(.mi-ghost) .jr-day.selected:not([hidden]) .le');
    const saved = async () => JSON.parse(await readFile(join(vault,settings),'utf8'));
    const capture = async (name:string, point?:number) => {
      for (const [width,height] of [[1440,900],[1366,768],[1040,800]]) {
        await page.setViewportSize({width,height});
        await page.waitForTimeout(450);
        await expect(panel).toBeInViewport({ratio:1});
        if (point) {
          const target = page.locator('.mi-guide-mark[data-point="'+point+'"]');
          await expect(target).toBeInViewport();
          const a = (await panel.boundingBox())!, b = (await target.boundingBox())!;
          expect(a.x+a.width<=b.x || b.x+b.width<=a.x || a.y+a.height<=b.y || b.y+b.height<=a.y).toBe(true);
        }
        if (width !== 1366) await page.screenshot({path:join(repo,'qa/screens/WP-89','first-five-'+name+'-'+theme+'-'+width+'.png')});
      }
    };
    await expect(progress).toHaveText('0 / 5');
    await expect(editor).toBeFocused();
    await expect.poll(saved).toMatchObject({firstRunDone:true,name:'나',start:'today',density:'compact'});
    await capture('journal',1);
    await page.keyboard.press('Escape');
    await expect(panel).toBeVisible();
    await editor.focus();
    await page.keyboard.insertText('   ');
    await page.waitForTimeout(1600);
    await expect(progress).toHaveText('0 / 5');
    await page.keyboard.insertText('합성 결과 검토');
    expect(await progress.innerText()).toBe('0 / 5');
    await page.keyboard.press('Enter');
    await expect(progress).toHaveText('1 / 5');
    await expect(editor).toBeFocused();
    await capture('promote',2);
    await editor.locator('.le-t').first().click();
    await page.keyboard.press('Control+Shift+Enter');
    await expect(progress).toHaveText('2 / 5');
    const issue = await editor.locator('.tchip').first().getAttribute('data-issue');
    if (!issue) throw Error('일지 이슈 번호 누락');
    await panel.getByLabel('안내 접기').click();
    await capture('pill');
    await expect.poll(async () => (await saved()).firstFive.folded).toBe(true);
    await reload(page);
    await expect(panel.locator('button')).toHaveCount(1);
    await panel.getByLabel('처음 5분 안내 펼치기').click();
    await expect(progress).toHaveText('2 / 5');
    await panel.getByText('새 노트',{exact:true}).click();
    const note = page.locator('.mod-root [data-type=mi-note]:visible');
    await expect(note.locator('[data-note-title]')).toBeFocused();
    await note.locator('[data-note-title]').fill('합성 확인 기록');
    await page.keyboard.press('Enter');
    await capture('link',3);
    await note.locator('[data-note-action=link]').click();
    const picker = page.locator('.mi-issue-picker:popover-open');
    await picker.locator('input').fill(issue);
    await picker.locator('[data-option]:has(.mi-ring)').filter({hasText:issue}).click();
    await expect(progress).toHaveText('3 / 5');
    await panel.getByText('칸반 열기',{exact:true}).click();
    const grip = page.locator('[data-kb-card="'+issue+'"] [data-kb-grip]:visible');
    await expect(grip).toBeVisible();
    await capture('kanban',4);
    const rect = (await grip.boundingBox())!;
    await page.mouse.move(rect.x+4,rect.y+4);
    await page.mouse.down();
    await page.mouse.move(rect.x+25,rect.y+12,{steps:4});
    await expect(panel).toHaveCSS('pointer-events','none');
    await expect(panel).toHaveCSS('opacity','0.16');
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(progress).toHaveText('3 / 5');
    await grip.press('Space');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-kb-doing]')).toContainText(issue);
    await expect(progress).toHaveText('4 / 5');
    await page.keyboard.press('Control+z');
    await expect(page.locator('[data-kb-column=todo]')).toContainText(issue);
    await expect(progress).toHaveText('4 / 5');
    await capture('find',5);
    await page.keyboard.press('Control+k');
    await page.locator('.mi-palette input:visible').fill(issue);
    await expect(page.locator('.mi-palette .pi.on')).toContainText(issue);
    await expect(progress).toHaveText('4 / 5');
    await page.keyboard.press('Enter');
    await expect(panel).toContainText('다 해 보셨어요');
    await page.keyboard.press('Escape');
    await capture('finish');
    await panel.getByText('닫기',{exact:true}).click();
    await expect.poll(async () => (await saved()).firstFive.closed).toBe(true);
    await reload(page);
    await expect(panel).toHaveCount(0);
    await page.locator('#side [data-action=guide-help]').click();
    await page.locator('.menu:visible').getByText('처음 5분 다시 보기').click();
    await expect(progress).toHaveText('0 / 5');
    await panel.getByLabel('안내 닫기').click();
    await expect(page.locator('.mi-guide-mark')).toHaveCount(0);
    await page.keyboard.press('Control+k');
    await page.locator('.mi-palette input:visible').fill('처음 5분 다시 보기');
    await page.keyboard.press('Enter');
    await expect(progress).toHaveText('0 / 5');
  });
});

for (const update of [true,false]) test('자동으로 열지 않음 · '+(update?'업데이트':'기존 자료'),async ({},info) => {
  await withIsolatedVault('MI-GuideExisting',info,async dir => {
    await install(dir,'light',update);
    if (!update) {
      await mkdir(join(dir,'MI/노트'),{recursive:true});
      await writeFile(join(dir,'MI/노트/합성.md'),'합성 기록');
    }
  },async page=>{
    await start(page);
    await expect(page.locator('#side [data-action=guide-help]')).toBeVisible();
    await expect(page.locator('.mi-guide,.mi-guide-mark')).toHaveCount(0);
  });
});
