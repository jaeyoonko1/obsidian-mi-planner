import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { frontmatter, repo } from '../tools/vault-fixtures.mjs';
import { closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

for (const theme of ['dark','light']) test('Task R · 외부 편집과 번호 충돌, AI 연결, 일반 노트 전환 · '+theme, async ({},info)=>{
  let vault = '';
  const note = 'MI/노트/합성 원본.md', copy = 'MI/노트/합성 복사.md', plain = 'MI/노트/합성 일반.md';
  const read = (path:string)=>readFile(join(vault,path),'utf8');
  const write = (path:string,text:string)=>writeFile(join(vault,path),text);
  const source = frontmatter({mi_type:'note',mi_id:'N-7100',tags:'ai, 합성'},'첫 문장');
  await withIsolatedVault('MI-SecondBrain',info,async root=>{
    vault = root;
    await copyBuiltPlugin(root);
    await mkdir(join(root,'MI/노트'),{recursive:true});
    await write('.obsidian/community-plugins.json','["mi-planner"]');
    await write('.obsidian/appearance.json',JSON.stringify({theme:theme==='light'?'moonstone':'obsidian'}));
    await write('.obsidian/plugins/mi-planner/data.json',JSON.stringify({name:'합성',firstRunDone:true,updateCheck:false}));
    await write('CLAUDE.md','기존 안내\r\n');
  },async p=>{
    await p.setViewportSize({width:1440,height:900});
    await p.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
    await closeTrustSettings(p);
    const nav = p.locator('[data-type=mi-nav]:visible');
    const row = (path:string)=>nav.locator('[data-node="'+path+'"]');
    const view = p.locator('[data-type=mi-note]:visible');
    // Linux file events sometimes never reach Obsidian. One more write tells that apart from a row the plugin lost.
    const appears = async (path:string,text:string)=>{
      await write(path,text);
      await expect(row(path)).toBeVisible({timeout:10000}).catch(()=>write(path,text));
      await expect(row(path)).toBeVisible({timeout:10000});
    };
    await nav.locator('[data-nav=tasks]').click();
    // The test runner writes directly on disk, independently of the renderer and Vault API.
    await appears(note,source);
    await expect.poll(()=>p.evaluate(()=>(window.app!.plugins.plugins['mi-planner'] as any).host.context.data.notes.get('N-7100')?.path)).toBe(note);
    await row(note).click();
    const line = view.locator('.le-t').first();
    await expect(line).toContainText('첫 문장');
    await line.click();
    await p.keyboard.press('End');
    await p.keyboard.insertText(' 직접 쓴 글');
    await write(note,source.replace('첫 문장','외부에서 쓴 글'));
    await expect(view.getByText(/다른 곳에서 바뀌었어요/)).toBeVisible();
    expect(await read(note)).toContain('외부에서 쓴 글');
    await expect(line).toContainText('직접 쓴 글');
    await appears(copy,source);
    await expect(line).toContainText('직접 쓴 글');
    await row(copy).click();
    await expect(p.getByText('번호가 다른 노트와 겹쳐요.')).toBeVisible();
    await p.screenshot({path:join(repo,'qa/screens/WP-68',theme+'-conflict.png'),scale:'css'});
    await p.getByRole('button',{name:'새 번호 주기'}).click();
    await expect.poll(()=>read(copy)).toBe(source.replace('N-7100','N-7101'));
    expect(await read(note)).toContain('외부에서 쓴 글');

    const popup=p.context().waitForEvent('page');
    await nav.locator('[data-action=settings]').click();
    const tab=await popup;
    const settings=tab.locator('.mi-agent-settings');
    await settings.getByRole('button',{name:'연결하기'}).click();
    const dialog=tab.locator('.modal:visible').filter({has:tab.locator('.mi-agent-preview')});
    await expect(dialog.locator('pre')).toHaveCount(2);
    const preview=await dialog.locator('pre').allTextContents();
    expect(await read('CLAUDE.md')).toBe('기존 안내\r\n');
    await tab.screenshot({path:join(repo,'qa/screens/WP-68',theme+'-preview.png'),scale:'css'});
    await dialog.getByRole('button',{name:'적용'}).click();
    await expect.poll(()=>read('AGENTS.md')).toBe(preview[0]);
    await expect.poll(()=>read('CLAUDE.md')).toBe('기존 안내\r\n'+preview[1]);
    await settings.getByRole('button',{name:'연결 해제'}).click();
    await dialog.getByRole('button',{name:'적용'}).click();
    await expect.poll(()=>read('CLAUDE.md')).toBe('기존 안내\r\n');
    await expect.poll(()=>p.evaluate(()=>window.app!.vault.getFileByPath('AGENTS.md')===null)).toBe(true);
    await tab.close();
    const raw='\ufeff---\r\n# 합성\r\ntags: ai\r\n---\r\n일반 본문  \r\n';
    await appears(plain,raw);
    await row(plain).click();
    await p.getByRole('button',{name:'MI 노트로 바꾸기'}).click();
    await expect(view.locator('[data-note-title]')).toHaveValue('합성 일반');
    await expect(view.locator('.le-t').first()).toContainText('일반 본문');
    // Obsidian's own Markdown tab writes LF without a BOM when it closes. Unit tests cover the exact bytes.
    expect((await read(plain)).replace(/^\ufeff/,'').replace(/\r/g,'')).toBe(raw.slice(1).replace(/\r/g,'').replace('# 합성','mi_type: note\nmi_id: N-7102\n# 합성'));
    await nav.locator('[data-action=palette]').click();
    const input = p.locator('input[type=search]:visible').last();
    await input.fill('#ai');
    await expect(p.locator('.pi').filter({hasText:'합성 일반'})).toBeVisible();
  });
});
