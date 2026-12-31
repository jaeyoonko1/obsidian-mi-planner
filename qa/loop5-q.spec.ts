import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { repo } from '../tools/vault-fixtures.mjs';
import { openZip } from '../plugin/src/office/ooxml/zip';
import { desktop, main, nav } from './auroraHarness';
import { expect, test } from './harness';

const deck = join(repo, 'plugin/test/fixtures/office/basic.pptx');

test('Q1 · menu clicks paint the first tasks before the tail and keep all titles searchable', async ({}, info) => {
  await desktop(info, async (p, vault) => {
    const issue = await readFile(join(vault, 'MI/이슈/T-0509.md'), 'utf8');
    // Windows drops file events in a burst, and Obsidian then never lists those files. Write them again until it does.
    await expect.poll(async () => {
      const seen = new Set(await p.evaluate(() => window.app!.vault.getMarkdownFiles().map(file => file.basename)));
      const missing = Array.from({length: 110}, (_, i) => 'T-' + (8800 + i)).filter(id => !seen.has(id));
      await Promise.all(missing.map(id => writeFile(join(vault, 'MI/이슈', id+'.md'), issue.replaceAll('T-0509', id))));
      return missing.length;
    }, {intervals:[2000],timeout:30000}).toBe(0);
    const rows = main(p).locator('#tl2 .ir');
    const tasks = nav(p).locator('[data-nav=tasks]');
    await tasks.click();
    await expect(main(p).locator('#tl2 [data-iss="T-8909"]')).toHaveCount(1,{timeout:20000});
    await expect.poll(() => rows.count()).toBeGreaterThan(110);
    const total = await rows.count();
    const timings = [];
    for (let i=0; i<5; i++) {
      await nav(p).locator('[data-nav=today]').click();
      await expect(main(p).locator('.jr-list #qa')).toHaveCount(1);
      const paint = p.evaluate(() => new Promise<number[]>(resolve => {
        document.addEventListener('click', () => {
          const start = performance.now();
          const frame = () => {
            const count = document.querySelectorAll('.mod-root #tl2 .ir').length;
            if (count || performance.now()-start > 5000) resolve([count, performance.now()-start]);
            else requestAnimationFrame(frame);
          };
          requestAnimationFrame(frame);
        }, {capture:true, once:true});
      }));
      await tasks.click();
      const [first, ms] = await paint;
      expect(first).toBeGreaterThan(0);
      expect(first).toBeLessThan(total);
      await expect(rows).toHaveCount(total);
      timings.push({first, total, ms});
    }
    await info.attach('first-tasks', {body:JSON.stringify(timings), contentType:'application/json'});
    await main(p).locator('#tq').fill('T-8909');
    await expect(rows).toHaveCount(1);
    await expect(rows).toHaveAttribute('data-iss','T-8909');
  });
});

test('Q2 · repeated note, deck, issue, theme, palette and tab changes retain a responsive editor', async ({}, info) => {
  test.setTimeout(600_000);
  await desktop(info, async (p, vault) => {
    await copyFile(deck, join(vault,'MI/노트/q.pptx'));
    await writeFile(join(vault,'MI/노트/q.md'), '---\nmi_type: note\nmi_id: N-8882\n---\n' +
      Array.from({length:400}, (_,i) => '합성 기록 '+i).join('\n'));
    const note = nav(p).locator('[data-node="MI/노트/q.md"]');
    const editor = main(p).locator('.mi-note .le-t').first();
    const cdp = await p.context().newCDPSession(p);
    await cdp.send('Performance.enable');
    await cdp.send('DOM.enable');
    const sample = async () => {
      await editor.click();
      await p.keyboard.press('End');
      await cdp.send('HeapProfiler.collectGarbage');
      const {detachedNodes} = await cdp.send('DOM.getDetachedDomNodes');
      const observers: Record<string,number> = {};
      for (const name of ['MutationObserver','ResizeObserver','IntersectionObserver']) {
        const {result} = await cdp.send('Runtime.evaluate', {expression:name+'.prototype', objectGroup:'session'});
        const {objects} = await cdp.send('Runtime.queryObjects', {prototypeObjectId:result.objectId!, objectGroup:'session'});
        const count = await cdp.send('Runtime.callFunctionOn', {objectId:objects.objectId, functionDeclaration:'function(){return this.length}'});
        observers[name] = count.result.value;
      }
      await cdp.send('Runtime.releaseObjectGroup', {objectGroup:'session'});
      const styles = await p.evaluate(() => {
        const rules = [...document.styleSheets].filter(sheet=>!sheet.href).flatMap(sheet=>[...sheet.cssRules]);
        return {rules:rules.length, has:rules.filter(rule=>rule.cssText.includes(':has(')).length};
      });
      const metrics = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]));
      const keys = [];
      for (let i=0; i<6; i++) {
        const start = Date.now();
        await p.keyboard.press(i%2 ? 'Backspace' : 'x');
        keys.push(Date.now()-start);
      }
      await expect(editor).toHaveText('합성 기록 0');
      const end = (await cdp.send('Performance.getMetrics')).metrics.find(m=>m.name==='RecalcStyleDuration')!;
      return {metrics,keys,styles,observers,detached:detachedNodes.length,styleMs:(end.value-metrics.RecalcStyleDuration)*1000};
    };
    await note.click();
    await expect(editor).toBeVisible();
    const before = await sample();
    for (let i=0; i<120; i++) {
      await nav(p).locator('[data-node="MI/노트/q.pptx"]').click();
      await expect(p.locator('.pptx-canvas:visible [data-run]').first()).toBeVisible();
      await p.keyboard.press('Control+w');
      await expect(editor).toBeVisible();
      await nav(p).locator('[data-nav=issues]').click();
      await expect(main(p).locator('.mi-issues .tt').first()).toBeVisible();
      for (const cmd of ['theme','palette']) await p.evaluate(id=>window.app!.commands.executeCommandById('mi-planner:'+id),cmd);
      await expect(p.locator('.mi-palette input')).toBeVisible();
      await p.keyboard.press('Escape');
      await note.click();
      await expect(editor).toBeVisible();
    }
    const after = await sample();
    await info.attach('session', {body:JSON.stringify({before,after}), contentType:'application/json'});
    expect(after.metrics.JSEventListeners-before.metrics.JSEventListeners).toBeLessThan(120);
  });
});

test('Q3 · the last of 40 commands wins while Plan is loading', async ({}, info) => {
  await desktop(info, async p => {
    for (let run=0; run<8; run++) {
      await p.evaluate(async () => {
        const screens = ['tasks','issues','kanban','structure','week','month','plan','today'];
        for (let i=0; i<40; i++) {
          window.app!.commands.executeCommandById('mi-planner:'+screens[i%8]);
          await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
        }
      });
      await expect(main(p).locator('.mi-jr[data-view=day] .jr-list #qa')).toHaveCount(1);
      const add = main(p).locator('.jr-list-head [data-a=add]');
      if (!await add.isVisible()) await main(p).locator('[data-jr-todo]').click();
      await add.click();
      await expect(main(p).locator('.jr-list #qa')).toBeFocused();
      await p.keyboard.press('Escape');
    }
  });
});

test('Q4 · Home and End put text on opposite sides of an unchanged formula', async ({}, info) => {
  await desktop(info, async (p, vault) => {
    const file = join(vault, 'MI/노트/q.pptx');
    await copyFile(deck, file);
    const slide = async () => new TextDecoder().decode(openZip(await readFile(file)).read('ppt/slides/slide5.xml')!);
    const formula = (await slide()).match(/<a14:m\b[\s\S]*?<\/a14:m>/)![0];
    await nav(p).locator('[data-node="MI/노트/q.pptx"]').click();
    await p.locator('.pptx-thumb:visible').nth(4).click();
    const math = p.locator('.pptx-canvas:visible .pptx-math').first();
    await math.click();
    await p.keyboard.press('F2');
    await p.keyboard.press('Home');
    await p.keyboard.press('End');
    await p.keyboard.type('Tail');
    await p.keyboard.press('Home');
    await p.keyboard.insertText('앞');
    await p.keyboard.press('Control+s');
    await expect.poll(slide).toContain('Tail');
    const xml = await slide();
    expect(xml.split(formula)).toHaveLength(2);
    expect(xml.split(formula)[0]).toContain('앞');
    expect(xml.split(formula)[1]).toContain('Tail');
  });
});
