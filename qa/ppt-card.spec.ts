import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Locator } from '../plugin/node_modules/@playwright/test/index.mjs';
import { repo } from '../tools/vault-fixtures.mjs';
import { closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

const note = 'MI/노트/MI 공정업무/설비사 평가/TSV Reveal 설비사 간 검출력 비교.md';
const shots = join(repo,'qa/screens/WP-58');
const links = [
  '슬라이드 확인', '[[발표.pptx]]', '참고 [[발표.pptx]]', '[[발표.pptx|요약]]',
  '- [[발표.pptx#3]]', '- [ ] [[발표.pptx#id=257]]',
].join('\n\n');
const body = links + '\n\n[[없음.pptx]]\n\n[[보호.pptx]]\n\n[[손상.pptx]]\n\n' +
  '입력 위치\n놓을 위치\n복사 위치\n' + '여백\n'.repeat(60) + '[[발표.pptx#4]]\n';

async function checkSlides(root:Locator) {
  for (const [suffix,index] of [['','1'],['#3','3'],['#id=257','2']]) {
    const card = root.locator('.mi-office-card[data-link="발표.pptx' + suffix + '"]');
    await expect(card).toHaveCount(1);
    await card.scrollIntoViewIfNeeded();
    await expect(card.locator('canvas')).toHaveAttribute('data-slide-index',index);
  }
}

async function transfer(line:Locator, kind:'paste'|'drop', names:string[]) {
  await line.scrollIntoViewIfNeeded();
  await line.evaluate((el,{kind,names}) => {
    const root = el.closest('.le') as HTMLElement;
    root.focus();
    document.getSelection()!.collapse(el,el.childNodes.length);
    const data = new DataTransfer();
    names.forEach((name,i) => data.items.add(new File([Uint8Array.of(80,75,3,4,0,255,i,7)],name)));
    const rect = el.getBoundingClientRect();
    const init = {bubbles:true,cancelable:true};
    if (kind === 'paste') root.dispatchEvent(new ClipboardEvent('paste',{...init,clipboardData:data}));
    else el.dispatchEvent(new DragEvent('drop',{...init,dataTransfer:data,clientX:rect.right-2,clientY:rect.top+4}));
  },{kind,names});
}

test('WP-58 · 단독 PPT 링크, 추천, 첨부와 실패 안내', async ({},info) => {
  let dir = '', header = '';
  await mkdir(shots,{recursive:true});
  await withIsolatedVault('MI-PPT-Card',info,async vault => {
    dir = vault;
    await cp(join(repo,'sample-vault'),vault,{recursive:true});
    await copyBuiltPlugin(vault);
    await writeFile(join(vault,'.obsidian/plugins/mi-planner/data.json'),
      JSON.stringify({firstRunDone:true,officeEnabled:true,updateCheck:false}));
    header = (await readFile(join(vault,note),'utf8')).match(/^---\r?\n[\s\S]*?\r?\n---\r?\n/)![0];
    await writeFile(join(vault,note),header+body);
    await writeFile(join(vault,'읽기.md'),links);
    const deck = await readFile(join(repo,'plugin/test/fixtures/office/basic.pptx'));
    await writeFile(join(vault,'발표.pptx'),deck);
    for (const folder of ['A','B']) {
      await mkdir(join(vault,folder),{recursive:true});
      await writeFile(join(vault,folder,'추천자료.pptx'),deck);
    }
    await writeFile(join(vault,'보호.pptx'),Uint8Array.of(208,207,17,224,161,177,26,225));
    await writeFile(join(vault,'손상.pptx'),Uint8Array.of(80,75,3,4));
  },async page => {
    await page.setViewportSize({width:1440,height:900});
    await page.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
    await expect(page.locator('[data-type=mi-nav]:visible [data-nav=today]')).toBeAttached({ timeout: 30_000 });
    await closeTrustSettings(page);
    const close = () => page.evaluate(()=>window.app!.workspace.activeLeaf!.detach());
    for (const mode of ['preview','source']) {
      await page.evaluate(async mode => {
        await window.app!.workspace.getLeaf('tab').setViewState({
          type:'markdown',active:true,state:{file:'읽기.md',mode,source:false},
        });
      },mode);
      const root = page.locator(mode === 'preview' ? '.mod-root .markdown-reading-view:visible' :
        '.mod-root .markdown-source-view.is-live-preview:visible').last();
      await checkSlides(root);
      await expect(root).toContainText('요약');
      if (mode === 'preview') await expect(root.locator('a.internal-link[data-href="발표.pptx"]')).toHaveCount(2);
      await close();
    }
    expect(await readFile(join(dir,'읽기.md'),'utf8')).toBe(links);
    await page.evaluate(async file => {
      await window.app!.workspace.getLeaf('tab').setViewState({type:'mi-note',active:true,state:{file,ref:'N-0001'}});
    },note);
    const pane = page.locator('.mod-root [data-type=mi-note]:visible').last();
    const editor = pane.locator('.le').first();
    const row = (text:string) => editor.locator('.le-t').filter({hasText:text});
    const card = (target:string) => editor.locator('.mi-office-card[data-link="' + target + '"]');
    const folder = note.slice(0,-3);
    let current = note;
    const read = () => readFile(join(dir,current),'utf8');
    const dialog = page.getByRole('dialog',{name:'PPT 넣기'});
    await expect(editor.locator('[data-link="발표.pptx"]:not([data-office-embed])')).toHaveCount(2);
    await expect(card('발표.pptx').locator('canvas')).toBeVisible();
    await expect(card('발표.pptx#4')).toBeAttached();
    await expect(card('발표.pptx#4').locator('canvas')).toHaveCount(0);
    for (const theme of ['light','dark']) {
      await page.evaluate(async theme => {
        document.body.classList.toggle('theme-dark',theme==='dark');
        document.body.classList.toggle('theme-light',theme==='light');
        await document.fonts.ready;
        await Promise.allSettled(document.getAnimations().filter(a=>a instanceof CSSTransition).map(a=>a.finished));
      },theme);
      await page.screenshot({path:join(shots,'ppt-card-'+theme+'.png')});
    }
    await checkSlides(editor);
    await card('발표.pptx#id=257').click();
    await expect(page.locator('.pptx-view:visible .pptx-canvas .pptx-slide')).toHaveAttribute('data-slide-index','2');
    await close();
    for (const [name,reason] of [['없음','파일이 없어요'],['보호','보호'],['손상','손상']]) {
      const button = card(name+'.pptx');
      await button.scrollIntoViewIfNeeded();
      await expect(button).toContainText(name+'.pptx');
      await expect(button).toHaveAttribute('data-office-error',new RegExp(reason));
      expect(await button.evaluate(el=>getComputedStyle(el,'::after').content)).toContain(reason);
    }
    await card('없음.pptx').click();
    await expect(page.locator('.notice').filter({hasText:'프레젠테이션을 찾지 못했어요'})).toBeVisible();
    await card('보호.pptx').click();
    await expect(page.locator('.pptx-view:visible .pptx-error')).toContainText(/보호.*손상/);
    await close();
    expect(await read()).toBe(header+body);
    for (const [prefix,folder] of [['[[','A'],['![[','B']]) {
      await row('입력 위치').click();
      await page.keyboard.press('Home');
      await page.keyboard.press('Enter');
      await page.keyboard.type(prefix);
      await page.keyboard.insertText('추천자료');
      const options = pane.getByRole('listbox',{name:'링크 후보'}).getByRole('option');
      await expect(options).toHaveCount(2);
      const path = folder+'/추천자료.pptx';
      const choice = options.filter({hasText:path});
      await expect(choice).toContainText('PPT');
      await expect(choice).toBeVisible();
      await choice.evaluate(async option => {
        const list = option.closest('[role=listbox]')!;
        await Promise.allSettled(list.getAnimations().map(animation => animation.finished));
        const rect = option.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
        if (!option.contains(hit)) throw Error('PPT option blocked by ' + hit?.tagName + '.' + hit?.className);
      });
      await choice.click({timeout:5000});
      await expect(card(path)).toBeAttached();
      await expect.poll(read).toContain('\n![['+path+']]\n');
    }
    for (const [kind,position] of [['paste','복사 위치'],['drop','놓을 위치']] as const) {
      const names = [kind+'1.pptx',kind+'2.pptx'];
      await transfer(row(position),kind,names);
      await expect(dialog).toContainText('2개');
      await expect(dialog.getByRole('button',{name:'원본에 링크만 연결'})).toBeDisabled();
      await dialog.getByRole('button',{name:'노트에 복사하고 링크 연결'}).click();
      await expect(dialog).toBeHidden();
      current = folder+'/'+note.split('/').pop();
      await expect.poll(read).toContain(position+'\n'+names.map(name=>'![['+folder+'/'+name+']]').join('\n'));
      for (const [i,name] of names.entries()) {
        expect(await readFile(join(dir,folder,name))).toEqual(Buffer.from([80,75,3,4,0,255,i,7]));
        await expect(card(folder+'/'+name)).toBeAttached();
      }
    }
    const before = await read();
    await page.evaluate(() => {
      const vault = window.app!.vault;
      const original = vault.createBinary;
      vault.createBinary = async function(path,...args) {
        if (path.endsWith('/실패.pptx')) {
          vault.createBinary = original;
          throw Error('합성 쓰기 실패');
        }
        return original.call(this,path,...args);
      };
    });
    await transfer(row('복사 위치'),'paste',['앞.pptx','실패.pptx']);
    await dialog.getByRole('button',{name:'노트에 복사하고 링크 연결'}).click();
    await expect(dialog.getByRole('alert')).toContainText('합성 쓰기 실패');
    await dialog.getByRole('button',{name:'취소'}).click();
    await expect(card(folder+'/앞.pptx')).toHaveCount(0);
    await close();
    expect(await read()).toBe(before);
    expect(before).toContain(links);
  });
});
