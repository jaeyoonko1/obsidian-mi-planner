import { cp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { repo } from '../tools/vault-fixtures.mjs';
import { closeTrustSettings, expect, test, withIsolatedVault } from './harness';
import { desktop, issue, nav, note, openNote, setup } from './auroraHarness';

const day = 'MI/일지/2026/2026-12-15.md';
const drafts = 'MI/.mi/drafts.json';
const bar = (p:Page) => p.locator('.mi-status .dot + span');
const today = (p:Page) => p.locator('.jr-day.selected .jr-editor:visible .le').first();

async function start(p:Page) {
  p.setDefaultTimeout(8000);
  await p.setViewportSize({width:1440,height:900});
  await p.clock.setFixedTime(new Date('2026-12-15T09:10:00+09:00'));
  await p.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
  await expect(nav(p).locator('[data-nav=today]')).toBeVisible();
  await closeTrustSettings(p);
}

test('loop1 A1/A4 cold start uses the one-second disk snapshot, then keeps both journal versions',async ({},info)=>{
  test.setTimeout(180000);
  let captured = '', outside = '', root = '';
  await desktop(info,async (p,vault)=>{
    const editor = today(p);
    await editor.locator('.le-t').first().click();
    await p.keyboard.press('End');
    outside = await readFile(join(vault,day),'utf8') + '\n외부 원문\n';
    await p.keyboard.insertText('초안 시작');
    await writeFile(join(vault,day),outside);
    await expect(p.locator('.le-conflict:visible').first()).toBeVisible();
    await expect(bar(p)).toContainText('저장 안 됨');
    await editor.locator('.le-t').first().click();
    await p.keyboard.press('End');
    await p.keyboard.insertText('계속 입력');
    // Capture before teardown. A close handler must not be able to rescue this snapshot.
    await p.waitForTimeout(1000);
    captured = await readFile(join(vault,drafts),'utf8');
    expect(captured).toContain('계속 입력');
    expect(await readFile(join(vault,day),'utf8')).toBe(outside);
  });
  await withIsolatedVault('MI-Drafts',info,async vault=>{
    root=vault;
    await setup(vault,'light','compact');
    await writeFile(join(vault,day),outside);
    await writeFile(join(vault,drafts),captured);
  },async p=>{
    await start(p);
    const notice=p.locator('.mi-notices .notice').filter({hasText:day});
    await expect(notice).toHaveCount(1);
    await notice.getByRole('button',{name:'열기'}).click();
    const conflict=p.locator('.le-conflict:visible').first();
    await expect(p.locator('.le-compare:visible').first()).toContainText('계속 입력');
    await expect(p.locator('.le-compare:visible').first()).toContainText('외부 원문');
    await expect(conflict).toContainText('내 글로 저장');
    await expect(conflict).toContainText('바깥 글 쓰기');
    await conflict.getByText('둘 다 남기기').click();
    await expect.poll(()=>readFile(join(root,day),'utf8')).toMatch(/외부 원문[\s\S]*내 글 \d\d:\d\d[\s\S]*계속 입력/);
    await expect.poll(async()=>JSON.parse(await readFile(join(root,drafts),'utf8'))).toEqual({});
    await expect(notice).toHaveCount(0);
    await expect(bar(p)).toHaveText('저장됨');
  });
});

test('loop1 A1 two panes retain distinct drafts and a sibling has a new ID',async ({},info)=>{
  await desktop(info,async(p,vault)=>{
    await openNote(p);
    await p.evaluate(async path=>{
      const w=window.app!.workspace;
      const original=w.getLeavesOfType('mi-note').find(l=>l.getViewState().state?.file===path)!;
      await w.getLeaf('split','vertical').setViewState(original.getViewState());
    },note);
    const editors=p.locator('.mod-root .mi-note:visible .col-cell:first-child .le:visible');
    await expect(p.locator('.mod-root .mi-note:visible')).toHaveCount(2);
    for (const [i,token] of ['paneFirst','paneSecond'].entries()) {
      const editor=p.locator('.mod-root .mi-note:visible').nth(i).locator('.col-cell .le').first();
      await editor.locator('.le-t').first().click();
      await p.keyboard.press('End');
      await p.keyboard.insertText(token);
      await expect(editor).toContainText(token);
      await p.evaluate(async path=>{
        const v=window.app!.vault;
        await v.process(v.getFileByPath(path)!,s=>s+'\n외부 기록\n');
      },note);
      await expect(p.locator('.mod-root .mi-note:visible').nth(i).locator('.le-conflict:visible')).toHaveCount(1);
    }
    await expect(editors.first()).toBeVisible();
    // The comparison sits above the note and must not take its width.
    expect((await p.locator('.mod-root .col-stack:visible').first().boundingBox())!.width).toBeGreaterThan(300);
    // The first visible conflicts can precede the debounced creation of drafts.json.
    const read=async()=>{
      const raw=await readFile(join(vault,drafts),'utf8').catch(error=>{
        if (error.code==='ENOENT') return '{}';
        throw error;
      });
      return Object.values(JSON.parse(raw)) as {path:string;text:string}[];
    };
    await expect.poll(async()=> (await read()).map(r=>r.path)).toEqual([note,note]);
    const records=await read();
    expect(records.map(r=>['paneFirst','paneSecond'].filter(t=>r.text.includes(t))).sort())
      .toEqual([['paneFirst'],['paneSecond']]);
    await p.locator('.mi-note:visible').nth(1).getByText('둘 다 남기기',{exact:true}).click();
    await expect.poll(async()=> (await read()).length).toBe(1);
    expect((await read())[0].text).toContain('paneFirst');
    await expect(bar(p)).toContainText('저장 안 됨');
    const copy=await p.evaluate(async path=>{
      const v=window.app!.vault;
      const sibling=v.getMarkdownFiles().find(f=>f.path.startsWith(path.slice(0,-3)+' (내 글 '))!;
      return v.read(sibling);
    },note);
    expect(copy).toContain('paneSecond');
    expect(copy.match(/^mi_id: .+$/m)?.[0]).not.toEqual((await readFile(join(vault,note),'utf8')).match(/^mi_id: .+$/m)?.[0]);
  });
});

test('loop1 A2/A3 Esc before and after autosave and outside title choice',async ({},info)=>{
  await desktop(info,async(p,vault)=>{
    await nav(p).locator('[data-nav=issues]').click();
    const detail=p.locator('.mi-issues:visible [data-issue-detail="T-0509"]');
    const panel=p.locator('.mi-peek');
    const title=panel.locator('[data-input=title]');
    const fields=()=>p.evaluate(path=>{
      const v=window.app!;
      const f=v.metadataCache.getCache(path)!.frontmatter!;
      return [f.title,f.aliases];
    },issue);
    const cell=p.locator('.mi-issues:visible [data-inline-id="T-0509"][data-inline-field=title]');
    await cell.click();
    await p.keyboard.press('Control+a');
    await p.keyboard.insertText('인라인 초안');
    await p.evaluate(async path=>{
      const v=window.app!.vault;
      await v.process(v.getFileByPath(path)!,s=>s.replace(/^title:.*$/m,'title: 외부 변경'));
    },issue);
    await p.keyboard.press('Enter');
    const review=p.locator('[data-inline-review]:visible');
    await expect(p.locator('.mi-inline-problem:visible')).toContainText('외부 변경');
    // Playwright can scroll a clipped ancestor during click. Check the actual hit target first.
    await expect.poll(()=>review.evaluate(button=>{
      const r=button.getBoundingClientRect();
      return button.ownerDocument.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===button;
    })).toBe(true);
    await review.click();
    await p.locator('[data-inline-retry]:visible').click();
    await expect.poll(async()=>(await fields())[0]).toBe('인라인 초안');
    await expect(cell).toHaveText('인라인 초안');
    const afterInline=await fields();
    for (const wait of [false,true]) {
      await detail.click();
      await title.fill('취소할 제목');
      if (wait) await expect.poll(async()=>(await fields())[0]).toBe('취소할 제목');
      await title.press('Escape');
      await expect(title).toHaveValue(afterInline[0]);
      await p.keyboard.press('Escape');
      await expect(panel).toHaveCount(0);
      await p.waitForTimeout(550);
      await expect.poll(fields).toEqual(afterInline);
      expect(await readFile(join(vault,issue),'utf8')).not.toContain('취소할 제목');
    }
    await detail.click();
    await title.fill('내 제목');
    await p.evaluate(async path=>{
      const v=window.app!.vault;
      await v.process(v.getFileByPath(path)!,s=>s.replace(/^title:.*$/m,'title: 바깥 제목'));
    },issue);
    const compare=p.getByRole('dialog',{name:'이슈 값 비교'});
    await expect(compare).toContainText('바깥 제목');
    await expect(compare).toContainText('내 제목');
    await compare.getByText('바깥 값 쓰기').click();
    await expect.poll(async()=>(await fields())[0]).toBe('바깥 제목');
  });
});

test('loop1 A4–A7 problems, source, backup suggestions, dirty and broken decks',async ({},info)=>{
  await withIsolatedVault('MI-Status',info,async vault=>{
    await setup(vault,'dark','compact');
    const prefs=join(vault,'.obsidian/plugins/mi-planner/data.json');
    await writeFile(prefs,JSON.stringify({...JSON.parse(await readFile(prefs,'utf8')),officeEnabled:true}));
    await cp(join(repo,'plugin/test/fixtures/office/basic.pptx'),join(vault,'source.pptx'));
    await cp(join(vault,'source.pptx'),join(vault,'MI/보관/old/source.pptx'));
    await writeFile(join(vault,'broken.pptx'),'invalid');
    await writeFile(join(vault,'ole.pptx'),Buffer.from([0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1]));
    await writeFile(join(vault,'MI/이슈/bad.md'),'---\nmi_type: [\n---\n');
    await cp(join(vault,issue),join(vault,'MI/이슈/duplicate.md'));
  },async p=>{
    await start(p);
    await p.locator('.mi-status').getByText(/못 읽은 파일/).click();
    await p.keyboard.press('Escape');
    await expect(p.getByRole('dialog',{name:'못 읽은 파일'})).toHaveCount(0);
    await p.keyboard.press('Control+k');
    await expect(p.locator('.mi-palette input')).toBeVisible();
    await p.keyboard.press('Escape');
    await p.locator('.mi-status').getByText(/못 읽은 파일/).click();
    const problems=p.getByRole('dialog',{name:'못 읽은 파일'});
    await expect(problems).toContainText('bad.md');
    await expect(problems).toContainText('겹쳐요');
    await problems.locator('p').filter({hasText:'bad.md'}).getByText('원문 열기').click();
    const source=p.locator('.mod-root .workspace-leaf-content[data-type=markdown]:visible .markdown-source-view:visible');
    await expect(source).toContainText('mi_type: [');
    await openNote(p);
    await p.locator('.mi-note:visible .le-t').first().click();
    await p.keyboard.press('End');
    await p.keyboard.insertText('[[source');
    const menu=p.locator('.le-link-complete:visible');
    await expect(menu).toContainText('source.pptx');
    await expect(menu).not.toContainText('보관');
    await p.keyboard.press('Escape');
    for(const path of ['broken.pptx','ole.pptx','source.pptx']) {
      await p.evaluate(async path=>{
        const app=window.app!;
        await app.workspace.getLeaf('tab').openFile(app.vault.getFileByPath(path)!,{active:true});
      },path);
      if (path==='ole.pptx') await expect(p.locator('.pptx-error:visible')).toContainText(/보호.*손상/);
      if (path==='broken.pptx') await expect(p.locator('.pptx-error:visible')).toContainText('파일이 깨졌어요. 원본을 다시 복사하세요.');
    }
    await p.locator('.pptx-view:visible .pptx-canvas .pptx-slide [data-editable="1"]').first().dblclick();
    await p.keyboard.type('unsaved');
    await expect(bar(p)).toContainText('source.pptx');
    await expect(bar(p)).not.toContainText('저장됨');
    await p.keyboard.press('Control+s');
    await expect(bar(p)).toHaveText('저장됨');
  });
});
