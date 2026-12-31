import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { desktop, main, nav } from './auroraHarness';
import { expect, journal, openJournal, test } from './harness';

const file = 'MI/노트/실험 기록.md';
const picture = '![[MI/첨부/w03-edge-compare.png]]';
const header = '---\nmi_type: note\nmi_id: N-9876\n---\n';

test('K1, K2 · history after rename and batch undo after reopening',async({},info)=>{
  await desktop(info,async (p,vault)=>{
    const a=join(vault,file), b=join(vault,'MI/노트/다른 기록.md');
    await writeFile(a,header+'needleK');
    await writeFile(b,header.replace('9876','9877')+'needleK');
    const row=nav(p).locator('[data-node="'+file+'"]');
    await expect(nav(p).locator('[data-node$="/다른 기록.md"]')).toBeAttached();
    await row.click();
    const bar=p.locator('.mi-find:not(.mi-closing)');
    const find=()=>p.evaluate(()=>window.app!.commands.executeCommandById('mi-planner:find-body-all'));
    await find();
    await bar.locator('input').first().fill('needleK');
    await bar.locator('input').last().fill('afterK');
    await bar.locator('[data-find=all]').click();
    await expect(bar.locator('[data-confirm]')).toContainText('노트 2개');
    await bar.locator('[data-find=apply]').click();
    await expect(bar.locator('[data-restore]')).toHaveCount(2);
    await bar.locator('[data-find=close]').click();
    await writeFile(b,header.replace('9876','9877')+'outside');
    await find();
    await bar.getByRole('button',{name:'모두 되돌리기'}).click();
    await expect(bar).toContainText('다른 기록.md');
    await expect.poll(()=>readFile(a,'utf8')).toBe(header+'needleK');
    expect(await readFile(b,'utf8')).toContain('outside');
    await bar.locator('[data-find=close]').click();
    await row.click();
    await p.keyboard.press('F2');
    await p.locator('.mi-page-rename:visible').fill('이동한 기록');
    await p.keyboard.press('Enter');
    await nav(p).locator('[data-node$="/이동한 기록.md"]').click({button:'right'});
    await p.getByText('이전 글 보기',{exact:true}).last().click();
    await expect(p.locator('dialog.mi-history[open] .mi-diff-lines')).toContainText('afterK');
  });
});

test('K safety · typing during undo, context menu and icon picker',async({},info)=>{
  await desktop(info,async (p,vault)=>{
    const disk=()=>readFile(join(vault,file),'utf8');
    await writeFile(join(vault,file),header+'seed');
    await nav(p).locator('[data-node="'+file+'"]').click();
    const line=main(p).locator('.mi-note .le-t').first();
    await line.click();
    await p.keyboard.press('End');
    await p.keyboard.type('new');
    await p.keyboard.press('Control+z');
    await p.keyboard.type('next');
    await expect.poll(disk).toBe(header+'seednext');
    await p.keyboard.type('test');
    await p.keyboard.press('Control+z');
    await p.keyboard.press('ArrowLeft');
    await p.keyboard.type('!');
    await expect.poll(disk).toBe(header+'seednex!t');
    await p.keyboard.press('End');
    await p.keyboard.press('Shift+Home');
    await line.click({button:'right'});
    await expect(p.locator('.menu:visible').first()).toBeVisible();
    await p.keyboard.type('x');
    await p.keyboard.press('Delete');
    await p.keyboard.press('Escape');
    await expect(line).toHaveText('seednex!t');
    await main(p).locator('[data-choose-icon]').click();
    await p.keyboard.press('Shift+Tab');
    await p.keyboard.press('Shift+Tab');
    await expect(p.locator('.mi-icon-picker :focus')).toHaveCount(1);
    await p.keyboard.press('Escape');
    expect(await disk()).toBe(header+'seednex!t');
    await line.click();
    await p.keyboard.press('End');
    await p.keyboard.type('cancel');
    await p.keyboard.press('Control+z');
    await p.keyboard.type('keep');
    await openJournal(p,'week');
    await expect.poll(disk).toBe(header+'seednex!tkeep');
  });
});

test('K safety · a formatting notice cannot edit a hidden tab',async({},info)=>{
  await desktop(info,async (p,vault)=>{
    const path=join(vault,file);
    await writeFile(path,header+'**kept**');
    const row=nav(p).locator('[data-node="'+file+'"]');
    await row.click();
    await main(p).locator('.mi-note .le-t').first().click();
    await p.keyboard.press('End');
    await p.keyboard.press('Shift+Home');
    await p.keyboard.press('Control+Backslash');
    const undo=p.locator('.mi-undo-toast').filter({hasText:'서식을 지웠어요'}).locator('button');
    await expect(undo).toBeVisible();
    await row.click({modifiers:['Control']});
    await expect.poll(()=>readFile(path,'utf8')).toBe(header+'kept');
    await undo.click();
    await expect(p.locator('.notice').filter({hasText:'서식을 지운 노트로 돌아가'})).toBeVisible();
    expect(await readFile(path,'utf8')).toBe(header+'kept');
  });
});

test('K3, K6 · first input, find, replace and literal undo',async({},info)=>{
  await desktop(info,async (p,vault)=>{
    await writeFile(join(vault,file),header+'seed');
    await nav(p).locator('[data-node="'+file+'"]').click();
    await p.keyboard.type('abc');
    const editor=main(p).locator('.mi-note .le').first();
    // A note opened for the first time starts at its end, so typing never lands above old text.
    await expect(editor).toHaveText('seedabc');
    await openJournal(p,'week');
    await nav(p).locator('[data-node="'+file+'"]').click();
    await p.keyboard.press('Control+h');
    await p.keyboard.type('seed');
    await expect(p.locator('.mi-find input').first()).toHaveValue('seed');
    await p.keyboard.press('Escape');
    await expect(editor).toHaveText('seedabc');
    await main(p).locator('[data-note-title]').click();
    await p.keyboard.press('Control+h');
    await expect(p.locator('.mi-find [data-find=all]')).toBeVisible();
    await p.keyboard.press('Escape');
    await editor.locator('.le-t').click();
    await p.keyboard.press('End');
    await p.keyboard.press('Enter');
    await p.keyboard.type('[text](https://example.test)');
    await expect(editor.locator('.md-link')).toHaveText('text');
    await p.keyboard.press('Control+z');
    await expect(editor).toContainText('[text](https://example.test)');
    await p.keyboard.press('Enter');
    await p.keyboard.type('```');
    await p.keyboard.press('Enter');
    await expect(editor.locator('.le-code')).toHaveCount(1);
    await p.keyboard.press('Control+z');
    await expect(editor).toContainText('```');
  });
});

test('K4, K5 · boundary navigation does not save, drops anchor to the visible block',async({},info)=>{
  await desktop(info,async (p,vault)=>{
    const disk=()=>readFile(join(vault,file),'utf8');
    const content=header+picture+'\nmiddle\n\n| A | B |\n| --- | --- |\n| x | y |\n\n'+picture;
    await writeFile(join(vault,file),content);
    await nav(p).locator('[data-node="'+file+'"]').click();
    const editor=main(p).locator('.mi-note .le').first();
    await editor.locator('.le-t').first().click();
    await p.keyboard.press('Control+Home');
    await p.keyboard.press('Control+End');
    await p.waitForTimeout(850);
    expect(await disk()).toBe(content);
    await p.keyboard.type('tail');
    await expect.poll(disk).toBe(content+'\ntail');
    const cell=editor.locator('td').first();
    await cell.scrollIntoViewIfNeeded();
    const box=(await cell.boundingBox())!;
    const cdp=await p.context().newCDPSession(p);
    const data={items:[],files:[join(vault,'MI/첨부/w03-edge-compare.png')],dragOperationsMask:1};
    try {
      for (const type of ['dragEnter','dragOver','drop'] as const)
        await cdp.send('Input.dispatchDragEvent',{type,x:box.x+box.width/2,y:box.y+box.height/2,data});
    } finally { await cdp.detach(); }
    await expect.poll(disk).toMatch(/\| x \| y \|\n\n!\[\[.*?\]\]\n/);
    await expect.poll(disk).toContain(picture+'\ntail');
  });
});

test('K8 · existing weekly report accepts typing immediately',async({},info)=>{
  await desktop(info,async p=>{
    for (const existing of [false,true]) {
      await openJournal(p,'week');
      await journal(p).locator('[data-jr-report]').click();
      if (existing) await p.locator('dialog[open]').getByText('기존 보고 열기').click();
      const editor=main(p).locator('.mi-note .le:visible').first();
      await expect(editor).toBeFocused();
      if (existing) {
        await p.keyboard.type('review');
        await expect(editor).toContainText('review');
      }
    }
  });
});

test('주소 뒤 스페이스와 Enter로 링크가 되고, 우클릭으로 아이콘이 됐다가 돌아온다',async({},info)=>{
  await desktop(info,async (p,vault)=>{
    const disk=async()=>(await readFile(join(vault,file),'utf8')).slice(header.length);
    await writeFile(join(vault,file),header+'시작');
    await nav(p).locator('[data-node="'+file+'"]').click();
    const editor=main(p).locator('.mi-note .le').first();
    await editor.locator('.le-t').click();
    await p.keyboard.press('End');
    await p.keyboard.type(' https://example.com/a?b=1 뒤');
    const link=editor.locator('.md-link');
    await expect(link).toHaveText('https://example.com/a?b=1');
    await expect.poll(disk).toBe('시작 [https://example.com/a?b=1](https://example.com/a?b=1) 뒤');
    await p.keyboard.press('Enter');
    await p.keyboard.type('www.example.com');
    await p.keyboard.press('Enter');
    await p.keyboard.type('다음');
    await expect(link).toHaveCount(2);
    await expect.poll(disk).toContain('[www.example.com](https://www.example.com)');
    await p.keyboard.type(' https://example.com/undo ');
    await expect(link).toHaveCount(3);
    await p.keyboard.press('Control+z');
    await expect(link).toHaveCount(2);
    await expect(editor).toContainText('https://example.com/undo');
    for (const icon of [true,false]) {
      await link.first().click({button:'right'});
      await p.locator('.menu:visible').getByText('아이콘으로 표시',{exact:true}).click();
      await expect(editor.locator('.mi-link-icon')).toHaveCount(icon ? 1 : 0);
      if (icon) {
        await expect.poll(disk).toContain('시작 [🔗](https://example.com/a?b=1) 뒤');
        await editor.screenshot({path:info.outputPath('link-icon.png')});
      }
    }
    await expect.poll(disk).toContain('시작 [https://example.com/a?b=1](https://example.com/a?b=1) 뒤');
  });
});
