import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { frontmatter, repo } from '../tools/vault-fixtures.mjs';
import { closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

const path = 'MI/노트/검증 기록.md', other = 'MI/노트/별도 기록.md';
const original = frontmatter({mi_type:'note',mi_id:'N-7200',mi_issue:'T-7201'},
  '첫 단\n<!-- column -->\n- [ ] 점검\n분류').replace(/\n/g,'\r\n');

for (const slash of [false,true]) test('WP79 · '+(slash ? '이슈 선택, Esc, 생성과 되돌리기' : '둘째 단 할 일과 이전 입력 되돌리기'),async({},info)=>{
  let vault = '';
  await withIsolatedVault('MI-Note-Issue-Editor',info,async root=>{
    vault = root;
    await copyBuiltPlugin(root);
    const write = (file:string,text:string)=>writeFile(join(root,file),text);
    for (const folder of ['MI/노트','MI/이슈']) await mkdir(join(root,folder),{recursive:true});
    await write('.obsidian/community-plugins.json','["mi-planner"]');
    await write('.obsidian/plugins/mi-planner/data.json',JSON.stringify({name:'합성',firstRunDone:true,updateCheck:false}));
    await write(path,original);
    await write(other,frontmatter({mi_type:'note',mi_id:'N-7202'},'다른 글'));
    await write('MI/이슈/T-7201.md',frontmatter({mi_type:'issue',mi_id:'T-7201',title:'외곽 검토',
      level:'epic',status:'todo',priority:'normal'}));
  },async p=>{
    p.setDefaultTimeout(10_000);
    await p.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
    await closeTrustSettings(p);
    if (slash) await p.setViewportSize({width:1440,height:900});
    const open = (file:string)=>p.locator('[data-type=mi-nav]:visible [data-node="'+file+'"]').click();
    const note = p.locator('[data-type=mi-note]:visible');
    const second = note.locator('.col-cell').nth(1);
    const disk = ()=>readFile(join(vault,path),'utf8');
    const made = async()=> (await readdir(join(vault,'MI/이슈'))).includes('T-7202.md');
    const toast = p.locator('.mi-undo-toast:visible');
    const key = (value:string)=>p.keyboard.press(value);
    const type = (value:string)=>p.keyboard.insertText(value);
    await open(path);
    await second.locator('.le-t').nth(slash ? 1 : 0).click();
    await key('End');
    if (!slash) {
      await type(' 항목');
      await key('Control+Shift+Enter');
      await expect(toast).toHaveCount(1);
      await expect.poll(disk).toBe(original.replace('점검','점검 항목 [[T-7202]]'));
      await expect(second.locator('.tchip[data-issue=T-7202]')).toBeVisible();
      await key('Control+z');
      await expect.poll(made).toBe(false);
      await expect.poll(disk).toBe(original.replace('점검','점검 항목'));
      await key('Control+z');
      await expect.poll(disk).toBe(original);
      await key('Control+Shift+z');
      await expect.poll(disk).toBe(original.replace('점검','점검 항목'));
      await key('Control+Shift+z');
      await expect.poll(made).toBe(true);
      await expect.poll(disk).toContain('점검 항목 [[T-7202]]');
    } else {
      const list = second.locator('.mi-issue-list');
      await type(' /이슈 외곽');
      await expect(list.locator('[data-option="1"]')).toHaveAttribute('aria-selected','true');
      await type(' ~금 @이름');
      const match = list.locator('[data-option="1"]');
      await expect(match).toHaveAttribute('aria-selected','true');
      await expect(list.locator('[data-option="0"] .mi-issue-title')).toHaveText('새 이슈 외곽');
      await expect(list.locator('[data-option="0"] .mi-issue-meta')).toContainText(' · 이름');
      await match.hover();
      await key('ArrowUp');
      await expect(list.locator('[aria-selected=true]')).toContainText('새 이슈');
      await expect(match).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
      await key('ArrowDown');
      await expect(match).toHaveAttribute('aria-selected','true');
      const foot = second.locator('.mi-issue-foot');
      await expect(foot).toBeVisible();
      const checkFoot = async (fresh:boolean)=>{
        const {backgroundColor,color} = await foot.locator('[data-commit]').evaluate(el=>{
          const style = getComputedStyle(el);
          return {backgroundColor:style.backgroundColor,color:style.color};
        });
        expect(backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
        expect(backgroundColor).not.toBe(color);
        if (fresh) await expect(foot.getByRole('group',{name:'할 날'})).toBeVisible();
        const centers = await foot.locator(':scope > :is(span, [role=group], [data-commit])').evaluateAll(items=>items.map(el=>{
          const {top,height} = el.getBoundingClientRect();
          return top + height/2;
        }));
        expect(centers).toHaveLength(fresh ? 3 : 2);
        expect(Math.max(...centers)-Math.min(...centers)).toBeLessThanOrEqual(1);
      };
      const shots = join(repo,'qa/screens/WP-79');
      await mkdir(shots,{recursive:true});
      const themes = await p.evaluate(()=>Array.from(document.body.classList).filter(c=>c==='theme-light'||c==='theme-dark'));
      const setTheme = (classes:string[])=>p.evaluate(names=>{
        document.body.classList.remove('theme-light','theme-dark');
        document.body.classList.add(...names);
      },classes);
      try {
        for (const theme of ['light','dark']) {
          await setTheme(['theme-'+theme]);
          await expect(list).toBeVisible();
          await expect(list.locator('[data-host-icon=plus] svg')).toBeVisible();
          await expect(list.locator('[data-option="0"]')).toHaveCSS('height','34px');
          await expect(match).toHaveCSS('height','34px');
          await checkFoot(false);
          expect(await list.evaluate(el=>{
            const {left,top,right,bottom} = el.getBoundingClientRect();
            return left>=0 && top>=0 && right<=innerWidth && bottom<=innerHeight;
          })).toBe(true);
          await p.screenshot({path:join(shots,theme+'-slash.png'),animations:'disabled'});
          await key('ArrowUp');
          await expect(list.locator('[aria-selected=true]')).toContainText('새 이슈');
          await checkFoot(true);
          await key('ArrowDown');
          await expect(match).toHaveAttribute('aria-selected','true');
        }
      } finally {
        await setTheme(themes);
      }
      for (const props of [{isComposing:true},{keyCode:229}]) {
        await second.locator('.le').dispatchEvent('keydown',{key:'Enter',code:'Enter',...props});
        await expect(list).toBeVisible();
      }
      await key('Enter');
      await expect.poll(disk).toContain('분류 [[T-7201]]');
      expect(await made()).toBe(false);
      await key('Enter');
      await type('/이슈 보류');
      await expect(list).toBeVisible();
      await key('Escape');
      await type(' 계속');
      await expect(list).toBeHidden();
      await key('Enter');
      await type('/이슈 경계 점검');
      await expect(list.locator('[data-option="0"]')).toHaveAttribute('aria-selected','true');
      await key('Enter');
      await expect(toast).toHaveCount(1);
      await expect.poll(disk).toContain('/이슈 보류 계속\r\n[[T-7202]]');
      await toast.locator('button').click();
      await expect.poll(made).toBe(false);
      await expect(second.locator('.le-t').last()).toContainText('/이슈 경계 점검');
      await second.locator('.le-t').last().click();
      await key('Control+z');
      await expect.poll(disk).not.toContain('경계 점검');
      await key('Control+Shift+z');
      await expect.poll(disk).toContain('/이슈 경계 점검');
      await key('Control+Shift+z');
      await expect.poll(made).toBe(true);
      await expect.poll(disk).toContain('[[T-7202]]');
      await key('Control+z');
      await expect.poll(made).toBe(false);
      await expect.poll(disk).toContain('/이슈 경계 점검');
      await key('Control+Shift+z');
      await expect.poll(made).toBe(true);
    }
    await expect.poll(disk).toContain('[[T-7202]]');
    expect(await disk()).toContain('mi_issue: "T-7201"');
    expect(await readFile(join(vault,'MI/이슈/T-7202.md'),'utf8')).toContain('parent: "[[T-7201]]"');
    await open(other);
    await note.locator('.le-t').filter({hasText:'다른 글'}).click();
    await key('Control+z');
    await expect(note.locator('.col-bar [role=status]')).toContainText('되돌릴 변경이 없어요');
    expect(await made()).toBe(true);
    expect(await disk()).toContain('[[T-7202]]');
  });
});
