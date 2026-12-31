// Verify Obsidian's settings callback and draft timing across a real plugin reload.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

test('U-11 and U-14 · external settings and immediate reload', async ({}, info) => {
  let settings = '', note = '';
  const path = 'MI/노트/합성.md';
  await withIsolatedVault('MI-SettingsSafety',info,async vault=>{
    await copyBuiltPlugin(vault);
    await mkdir(join(vault,'MI/노트'),{recursive:true});
    note = join(vault,path);
    settings = join(vault,'.obsidian/plugins/mi-planner/data.json');
    await writeFile(note,'---\nmi_type: note\nmi_id: N-0001\n---\n합성\n');
    await writeFile(join(vault,'.obsidian/community-plugins.json'),'["mi-planner"]');
    await writeFile(settings,JSON.stringify({firstRunDone:true,name:'처음'}));
  },async p=>{
    await p.getByRole('button',{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
    const ready = () => p.waitForFunction(()=>(window.app as any).plugins.plugins['mi-planner']?.host?.ready);
    await ready();
    await closeTrustSettings(p);
    await writeFile(settings,'{\r\n  "name":"외부","future":true,"firstRunDone":true\r\n}\r\n');
    await expect.poll(()=>p.evaluate(()=>(window.app as any).plugins.plugins['mi-planner'].miPreferences.name)).toBe('외부');
    await p.evaluate(async()=>{
      const plugin=(window.app as any).plugins.plugins['mi-planner'];
      await plugin.update({density:'normal'});
      await plugin.host.context.open('note','N-0001');
    });
    const raw=await readFile(settings,'utf8');
    expect(JSON.parse(raw)).toMatchObject({name:'외부',future:true,density:'normal'});
    expect(raw).not.toMatch(/(?<!\r)\n/);
    await p.locator('.mod-root [data-type=mi-note]:visible .le .le-t').last().click();
    await p.keyboard.press('Control+End');
    await p.keyboard.type('saved123');
    await p.evaluate(async()=>{
      const plugins=(window.app as any).plugins;
      await plugins.disablePlugin('mi-planner');
      await plugins.enablePlugin('mi-planner');
    });
    await ready();
    await expect.poll(()=>readFile(note,'utf8')).toContain('saved123');
    await expect(p.locator('.notice').filter({hasText:'저장하지 못한 초안이 있어요.'})).toHaveCount(0);
  });
});
