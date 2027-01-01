import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { repo } from '../tools/vault-fixtures.mjs';
import { buildPdf } from '../plugin/src/office/export/pdf';
import { expect, test } from './harness';
import { nav, openNote, tick } from './auroraHarness';
import { isolatedBoards, read, shared } from './wp24-boardHelpers';

const plain = 'MI/노트/합성 원문.md';
const outside = '일반 원문.md';
const body = '합성 원문 보존\n';
const path = (ext:string) => 'MI/노트/합성 보기.' + ext;

async function seed(vault:string) {
  for (const file of [plain,outside]) await writeFile(join(vault,file),body);
  await writeFile(join(vault,path('pdf')),buildPdf([{width:1,height:1,pointWidth:400,pointHeight:500,rgb:new Uint8Array([255,255,255])}]));
  await copyFile(join(vault,'MI/첨부/w03-edge-compare.png'),join(vault,path('png')));
  await writeFile(join(vault,path('html')),'<button>합성 본문</button>');
  await writeFile(join(vault,path('canvas')),'{"nodes":[],"edges":[]}');
  await writeFile(join(vault,'MI/노트/합성 검색.md'),'---\nmi_type: note\nmi_id: N-0509\n---\n합성 본문\n');
  const issue = 'MI/이슈/T-0510.md';
  await writeFile(join(vault,issue),(await read(vault,issue)).replace(/^status:/m,'assignee: "합성 담당"\nstatus:'));
}

for (const theme of ['light','dark'] as const) {
  test('찾기와 이동 · ' + theme, async ({},info)=>{
    await isolatedBoards(info,async (page,vault)=>{
      const input = page.locator('.mi-palette:visible input');
      const rows = page.locator('.mi-palette:visible .pi');
      const search = async (query:string) => {
        await page.keyboard.press('Control+k');
        await expect(input).toBeFocused();
        // The focus needs a moment to leave the frame of an HTML page.
        await page.waitForTimeout(60);
        await page.keyboard.insertText(query);
        await expect(input).toBeFocused();
        await expect(input).toHaveValue(query);
      };
      const active = () => page.evaluate(()=>window.app!.workspace.activeLeaf?.getViewState().state?.file);
      const open = async (file:string) => {
        await nav(page).locator('[data-node="'+file+'"]').click();
        await expect.poll(active).toBe(file);
      };
      const journal = page.locator('.mod-root .mi-jr:visible').first();
      await expect(journal).toBeVisible();
      const summary = nav(page).locator('[data-nav=today] .ct');
      await expect(summary).toHaveText(/^이월 \d+ · 오늘 \d+$/);
      if (await journal.locator('.jr-pane').isHidden()) await journal.locator('[data-jr-todo]').click();
      await page.mouse.move(5,5);
      const due = journal.locator('.today-task[data-iss="'+shared+'"] .today-when').last();
      await expect(due).toContainText('납기');
      await expect(due).toHaveCSS('white-space','nowrap');
      const capture = async (name:string) => {
        for (const [width,height] of [[1440,900],[1040,800]]) {
          await page.setViewportSize({width,height});
          await tick(page);
          await page.screenshot({path:join(repo,'qa/screens/WP-95',name+'-'+theme+'-'+width+'x'+height+'.png')});
        }
        await page.setViewportSize({width:1440,height:900});
      };
      await capture('journal');
      await search('0509');
      await expect(rows.nth(0)).toContainText(shared);
      await expect(rows.nth(1)).toContainText('N-0509');
      await capture('search');
      await input.press('Enter');
      const peek = page.locator('.mi-peek:visible');
      await peek.locator('[data-panel-open=assignee]').click();
      const person = peek.locator('[data-input=assignee]');
      await expect(person).toBeFocused();
      await page.keyboard.insertText('합성');
      await expect(peek.locator('[data-field=assignee][data-value="합성 담당"]')).toBeVisible();
      await expect(peek.locator('[data-field=assignee][data-value="합성"]')).toBeVisible();
      await capture('assignee');
      await person.press('Escape');
      await expect(peek.locator('[data-panel-pop=assignee]')).toBeHidden();
      await page.keyboard.press('Escape');
      await expect(peek).toBeHidden();
      await search('2027-01-21');
      await input.press('Enter');
      await expect(journal).toHaveAttribute('data-ref','day:2027-01-21');
      await openNote(page);
      await expect(readFile(join(vault,'MI/일지/2027/2027-01-21.md'))).rejects.toMatchObject({code:'ENOENT'});
      const origin = await active();
      for (const file of [plain,path('pdf'),path('png'),path('html'),path('canvas')]) {
        await open(file);
        const view = page.locator('.mod-root .workspace-leaf.mod-active .view-content:visible').first();
        if (file===plain) await view.locator('.cm-content').click();
        else if (file.endsWith('.html')) await view.frameLocator('iframe').frameLocator('iframe').locator('button').click();
        else if (file.endsWith('.pdf')) await view.locator('.pdf-viewer .page, .pdf-container').first().click({timeout:20000});
        else await view.click();
        await search('1046');
        await input.press('Escape');
        await expect(input).toBeHidden();
        if (file===plain) await expect(view.locator('.cm-content')).not.toContainText('[]()');
        // A person's pace. Pressed 20 ms apart, Obsidian still finishes the last swap: it drops the key, or the PDF takes the focus back.
        const swapped = () => page.waitForTimeout(300);
        await page.keyboard.press('Alt+ArrowLeft');
        await expect.poll(active).toBe(origin);
        await swapped();
        await page.keyboard.press('Alt+ArrowRight');
        await expect.poll(active).toBe(file);
        await swapped();
        await page.keyboard.press('Alt+ArrowLeft');
        await expect.poll(active).toBe(origin);
        await swapped();
      }
      expect(await read(vault,plain)).toBe(body);
      await open(path('pdf'));
      await page.keyboard.press('Alt+ArrowLeft');
      await expect.poll(active).toBe(origin);
      await page.evaluate(()=>window.app!.workspace.getLeavesOfType('pdf').forEach(leaf=>leaf.detach()));
      await page.keyboard.press('Alt+ArrowRight');
      await tick(page);
      expect(await page.evaluate(()=>window.app!.workspace.getLeavesOfType('pdf').length)).toBe(0);
      await page.evaluate(async file=>{
        const app=window.app!;
        await app.workspace.getLeaf('tab').openFile(app.vault.getFileByPath(file)!,{active:true});
      },outside);
      const editor = page.locator('.mod-root .cm-content:visible').first();
      await editor.click();
      await page.keyboard.press('Control+k');
      await expect(input).toBeHidden();
      await expect(editor).toContainText('[]()');
      await page.keyboard.press('Control+z');
    },{theme,seed});
  });
}
