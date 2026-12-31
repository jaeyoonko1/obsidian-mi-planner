import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { buildPdf } from '../plugin/src/office/export/pdf';
import { desktop, main, nav } from './auroraHarness';
import { expect, test } from './harness';

test('R1 · reserve space for the title and dates, keep the round and remember optional columns', async ({},info)=>{
  await desktop(info,async (p,vault)=>{
    const path=join(vault,'MI/이슈/T-0511.md');
    const text=await readFile(path,'utf8');
    const title='반복 측정 '.repeat(16)+'260차 — 추가 설명';
    await writeFile(path,text.replace('임계값 28→35 검증',title));
    const view=main(p);
    const end=view.locator('[data-iss=T-0511] .mi-title-end');
    await expect(end).toHaveText('260차');
    expect(await end.evaluate(e=>e.getBoundingClientRect().right<=e.parentElement!.getBoundingClientRect().right+1)).toBe(true);
    await nav(p).locator('[data-nav=issues]').click();
    const created=view.locator('[data-issue-head=created]');
    await expect(view.locator('[data-issue-head=title]')).toBeVisible();
    await expect(created).toBeHidden();
    await expect(view.locator('[data-issue-head=updated]')).toBeHidden();
    for (const width of [1366,1440,1920,3840]) {
      await p.setViewportSize({width,height:900});
      expect((await view.locator('[data-issue-head=title]').boundingBox())!.width).toBeGreaterThanOrEqual(320);
      expect(await view.locator('[data-inline-field=due]').evaluateAll(ns=>ns.every(e=>e.clientWidth>=e.scrollWidth))).toBe(true);
      const suffix=view.locator('[data-issue=T-0511] .mi-title-end');
      await expect(suffix).toHaveText('260차');
      await suffix.scrollIntoViewIfNeeded();
      await expect(suffix).toBeInViewport({ratio:1});
    }
    await view.locator('[data-issues=columns]').click();
    await p.locator('.menu-item').filter({hasText:'생성'}).click();
    await expect(created).toBeVisible();
    await nav(p).locator('[data-nav=today]').click();
    await nav(p).locator('[data-nav=issues]').click();
    await expect(created).toBeVisible();
    await expect(view.locator('[data-issue-head=updated]')).toBeHidden();
  });
});

test('R2 · reset clears quick filters and text together, including an empty result',async ({},info)=>{
  await desktop(info,async p=>{
    for(const tab of ['kanban','issues']) {
      await nav(p).locator('[data-nav='+tab+']').click();
      const view=main(p), count=view.locator('.vh .sub');
      await expect(count).toHaveText(/\d+건/);
      const total=await count.innerText();
      if(tab==='kanban') for(const key of [0,1]) await view.locator('[data-quick="'+key+'"]').click();
      const input=view.getByLabel('이슈 텍스트');
      await input.fill('LR-no-such-issue');
      await expect(count).toHaveText('0건');
      await view.locator('[data-if=reset]').click();
      await expect(input).toHaveValue('');
      await expect(view.locator('[data-quick][aria-pressed=true]')).toHaveCount(0);
      await expect(count).toHaveText(total);
    }
  });
});

test('R3 · task filters share the journal scope and remember both choices',async ({},info)=>{
  await desktop(info,async (p,vault)=>{
    const path=join(vault,'MI/이슈/T-0511.md');
    await writeFile(path,(await readFile(path,'utf8')).replace('due: "2026-12-18"','due: "2026-12-10"\nassignee: "동료"'));
    const view=main(p);
    await nav(p).locator('[data-nav=tasks]').click();
    await view.locator('[data-f=over]').click();
    for(const [scope,next] of [['나와 미지정','모두'],['모두','나와 미지정']]) {
      await expect(view.locator('.vh .sub')).toContainText(scope);
      const count=Number(await view.locator('[data-f=over] .n').innerText());
      await expect(view.locator('.vh .sub')).toContainText('지남 '+count);
      await expect(view.locator('#tl2 [data-iss]')).toHaveCount(count);
      await expect(view.locator('#tl2 [data-iss=T-0511]')).toHaveCount(scope==='모두'?1:0);
      await view.locator('[data-task-scope]').click();
      await p.locator('.menu-item').filter({hasText:next}).click();
      await expect(view.locator('.vh .sub')).toContainText(next);
      await nav(p).locator('[data-nav=today]').click();
      await expect(view.locator('[data-a=scope]')).toContainText(next);
      await nav(p).locator('[data-nav=tasks]').click();
      await expect(view.locator('.vh .sub')).toContainText(next);
    }
  });
});

test('R4 · group by assignee, linked product or due date without writing to issues',async ({},info)=>{
  await desktop(info,async (p,vault)=>{
    const file=join(vault,'MI/이슈/T-0511.md');
    const before=await readFile(file,'utf8');
    const view=main(p);
    await nav(p).locator('[data-nav=structure]').click();
    await view.locator('[data-mode=class]').click();
    for(const [name,label] of [['담당자','미지정'],['제품','DEMO-HBM12'],['납기','2026-12-18']]) {
      await view.locator('[data-action=definitions]').click();
      const dialog=p.getByRole('dialog',{name:'묶기 편집'});
      await dialog.locator('select').selectOption({label:name});
      await dialog.locator('[type=submit]').click();
      await expect(dialog).toBeHidden();
      await expect(view.locator('.mi-structure-group').filter({hasText:label}).first()).toBeVisible();
    }
    expect(await readFile(file,'utf8')).toBe(before);
  });
});

test('R5 · five full weekdays plus a visible weekend edge, horizontal scroll and hide/show',async ({},info)=>{
  await desktop(info,async p=>{
    const view=main(p);
    await view.locator('[data-jr-view=week]').click();
    await expect(view.locator('[data-jr-scope] + [data-jr-report]')).toBeVisible();
    const week=view.locator('.jr-days:not(.mi-ghost)[data-layout=week]');
    for(const width of [1366,1440]) {
      await p.setViewportSize({width,height:900});
      await expect(week.locator('.jr-day:visible')).toHaveCount(7);
      await expect.poll(()=>week.evaluate(el=>{
        const r=el.getBoundingClientRect();
        const days=[...el.querySelectorAll('.jr-day:not([hidden])')].map(d=>d.getBoundingClientRect());
        return days.slice(0,5).every(d=>d.left>=r.left && d.right<=r.right+1 && d.top===days[0].top) && days[5].left<r.right-10;
      })).toBe(true);
      await week.hover();
      await p.mouse.wheel(1400,0);
      await expect(week.locator('.jr-day:visible').last()).toBeInViewport({ratio:.95});
      await view.locator('[data-jr-weekend]').click();
      await expect(week.locator('.jr-day:visible')).toHaveCount(5);
      await view.locator('[data-jr-weekend]').click();
    }
  });
});

test('R6 · task naming, cancel and undo above the shortcut line',async ({},info)=>{
  await desktop(info,async p=>{
    await nav(p).locator('[data-nav=tasks]').click();
    const view=main(p), title=view.locator('[data-inline-input=title]');
    await view.locator('[data-a=add]').click();
    await expect(title).toHaveAccessibleName('할 일 제목');
    await expect(title).toHaveAttribute('placeholder','할 일 제목');
    await p.keyboard.press('Escape');
    await expect(title).toBeHidden();
    await p.keyboard.press('n');
    await expect(title).toBeFocused();
    await p.keyboard.type('LR task');
    await p.keyboard.press('Enter');
    const toast=view.locator('.toast:visible');
    await expect(toast).toBeVisible();
    await expect.poll(async()=>{
      const rect=(await toast.boundingBox())!;
      return rect.y+rect.height;
    }).toBeLessThan((await view.locator('.hint').boundingBox())!.y);
    await toast.locator('button').click();
    await expect(view.locator('[data-iss]').filter({hasText:'LR task'})).toHaveCount(0);
  });
});

for(const theme of ['light','dark']) test('R6 · plain squares and linked circles stay green on completion '+theme,async ({},info)=>{
  await desktop(info,async (p,vault)=>{
    const path=join(vault,'MI/일지/2026/2026-12-15.md');
    await nav(p).locator('[data-nav=tasks]').click();
    await writeFile(path,(await readFile(path,'utf8'))+'\n- [ ] 일반 확인\n- [x] 일반 완료\n');
    await nav(p).locator('[data-nav=today]').click();
    const editor=main(p).locator('.jr-day.selected .jr-editor');
    const plain=editor.locator('.mbox.done').first(), linked=editor.locator('.jr-check [data-status=done]').first();
    await expect(plain).toBeVisible();
    await expect(linked).toBeVisible();
    for(const selector of ['.mbox.done','.mbox:not(.done)']) {
      const radius=await editor.locator(selector).first().evaluate(e=>getComputedStyle(e,'::before').borderRadius);
      expect(radius).not.toBe('50%');
    }
    for(const selector of ['[data-status=done]','[data-status=todo]'])
      await expect(editor.locator('.jr-check '+selector).first()).toHaveCSS('border-radius','50%');
    const green=await plain.evaluate(e=>getComputedStyle(e,'::before').backgroundColor);
    await expect(linked).toHaveCSS('background-color',green);
    const [r,g,b]=green.match(/\d+/g)!.map(Number);
    expect(g).toBeGreaterThan(Math.max(r,b));
  },theme);
});

test('R7 · the registered command works from a native PDF without stealing shortcuts',async ({},info)=>{
  await desktop(info,async (p,vault)=>{
    await writeFile(join(vault,'LR-paper.pdf'),buildPdf([{width:1,height:1,pointWidth:400,pointHeight:500,rgb:new Uint8Array([255,255,255])}]));
    await expect.poll(()=>p.evaluate(()=>!!window.app?.vault.getAbstractFileByPath("LR-paper.pdf"))).toBe(true);
    await p.keyboard.press('Control+o');
    await p.keyboard.type('LR-paper');
    await expect(p.locator('.prompt .suggestion-item').first()).toContainText('LR-paper.pdf');
    await p.keyboard.press('Enter');
    await expect(p.locator('.mod-root [data-type=pdf]:visible')).toBeVisible();
    for(const key of ['Control+k','Control+Space']) {
      await p.keyboard.press(key);
      await expect(p.locator('.mi-palette:visible')).toHaveCount(0);
      await p.keyboard.press('Escape');
    }
    await p.keyboard.press('Control+p');
    await p.keyboard.insertText('MI: 찾기 팔레트');
    await expect(p.locator('.prompt .suggestion-item').first()).toContainText('찾기 팔레트');
    await p.keyboard.press('Enter');
    await expect(p.locator('.mi-palette input:visible').first()).toBeFocused();
    await p.keyboard.press('Escape');
    await nav(p).locator('[data-nav=tasks]').click();
    await p.keyboard.press('Control+k');
    await expect(p.locator('.mi-palette input:visible').first()).toBeFocused();
    await p.keyboard.press('Escape');
    await p.keyboard.press('Control+p');
    await p.keyboard.insertText('MI: 단축키 도움말');
    await expect(p.locator('.prompt .suggestion-item').first()).toContainText('단축키 도움말');
    await p.keyboard.press('Enter');
    await expect(p.locator('li:visible').filter({hasText:'PDF'}).filter({hasText:'찾기 팔레트'}).first()).toBeVisible();
  });
});
