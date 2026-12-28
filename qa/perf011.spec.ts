import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page, TestInfo } from '../plugin/node_modules/@playwright/test/index.js';
import { openInspectorDock, closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';
import { frontmatter, issueMarkdown, planSidecar, repo, writeFixture } from '../tools/vault-fixtures.mjs';

const runs = 30;
const noBlur = process.env.MI_QA_BLUR === 'off';
// Long-task collection runs independently of the timing gates used for acceptance.
const profile = process.env.MI_QA_PROFILE === '1';
async function configureBlur(page:Page) {
  if (noBlur) await page.addStyleTag({content:'html body, html body *, html body *::before, html body *::after { backdrop-filter:none!important }'});
}
const nav = '[data-type="mi-nav"]';
const trust = /작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/;
const path = '.obsidian/plugins/mi-planner';
const themePath = '.obsidian/themes/MI Aurora';
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
let snapshot: string;
let snapshotVersion: string;

test.beforeAll(async ({}, info) => {
  snapshot = join(info.project.outputDir, 'installed');
  if (!(await mkdir(snapshot, {recursive:true}))) console.log('Reusing frozen build');
  else {
    await copyBuiltPlugin(snapshot);
    await cp(join(repo, 'theme/MI Aurora'), join(snapshot, themePath), { recursive: true });
  }
  const assets = [
    ...['main.js','manifest.json','styles.css'].map(file => path + '/' + file),
    ...['manifest.json','theme.css'].map(file => themePath + '/' + file),
  ];
  const hashes = Object.fromEntries(await Promise.all(assets.map(async file =>
    [file, hash(await readFile(join(snapshot, file)))])));
  snapshotVersion = JSON.parse(await readFile(join(snapshot, path, 'manifest.json'), 'utf8')).version;
  expect(snapshotVersion).toMatch(/^\d+\.\d+\.\d+/);
  console.log('installed', JSON.stringify(hashes));
  await writeFile(info.outputPath('sha256.json'), JSON.stringify(hashes));
});

async function populate(vault: string, mode: 'cold' | 'actions' | 'search' = 'cold') {
  const config = join(vault, '.obsidian');
  await cp(join(snapshot, path), join(vault, path), { recursive: true });
  await cp(join(snapshot, themePath), join(vault, themePath), { recursive: true });
  await writeFile(join(config, 'appearance.json'), JSON.stringify({ cssTheme:'MI Aurora', theme:'obsidian' }));
  await writeFile(join(config, 'community-plugins.json'), JSON.stringify(['mi-planner']));
  await writeFile(join(vault, path, 'data.json'), JSON.stringify({ name:'나', firstRunDone:true, density:'compact' }));
  for (const folder of ['MI/노트/합성','MI/이슈']) await mkdir(join(vault, folder), {recursive:true});
  // Bound the number of outstanding writes on Windows.
  for (let i = mode === 'actions' ? 4998 : 0; i < 6000; i += 32) {
    await Promise.all(Array.from({ length: Math.min(32, 6000 - i) }, async (_, j) => {
      const n = i + j;
      const suffix = String(n % 5000 + 1).padStart(4,'0');
      if (n < 5000) {
        const id = 'N-' + suffix;
        await writeFile(join(vault, 'MI/노트/합성/' + id + '.md'),
          frontmatter({ mi_type:'note', mi_id:id, mi_order:n + 1, tags:['mi'] }, '- 합성 노트 ' + id));
      } else {
        const id = 'T-' + suffix;
        await writeFile(join(vault, 'MI/이슈/' + id + '.md'), issueMarkdown({ id, title:'합성 이슈 ' + id },
          { level:'issue', order:n - 4999, status:'todo', priority:'normal' }));
      }
    }));
  }
  if (mode === 'cold') return;
  // Start interactive trials with both products expanded, independent of index order.
  await writeFixture(vault, 'MI/.mi/state.json', JSON.stringify({
    navigationOpen:['journals','MI/노트','MI/노트/합성','P-000000','P-000001'],
  }));
  for (const day of [11,12,13]) {
    const date = '2026-12-' + day;
    const lines = Array.from({ length: day === 13 ? 1000 : 1 }, (_, i) => '- 합성 일지 ' + date + ' ' + i);
    await writeFixture(vault, 'MI/일지/2026/' + date + '.md', frontmatter({mi_type:'journal', mi_id:'jr/' + date}, lines.join('\n')));
  }
  let index = 0;
  for (const [i, size] of [100,100,9549,251].entries()) {
    const product = 'P-00000' + Math.floor(i / 2);
    const plan = '합성' + i;
    const root = 'MI/제품/' + product + '/';
    if (i % 2 === 0) await writeFixture(vault, root + '_제품.md', frontmatter({mi_type:'product', mi_id:product, name:product}));
    const rows = Array.from({ length:size }, () => {
      const code = 100000 + index++;
      return { id:'S-' + code, code, kind:'mi', name:'합성 검사', stage:code % 6 + 1, owner:code % 100 === 0 ? '나' : '합성' + (code % 100), ppid:'SYN' };
    });
    await writeFixture(vault, root + plan + '.md', frontmatter({mi_type:'plan', mi_id:'PL-00000' + i,
      product, plan, steps_file:plan + '.steps.tsv', mi_pack:{ owner:'나', ver:1 }}));
    await writeFixture(vault, root + plan + '.steps.tsv', planSidecar(rows));
  }
}

function record(info: TestInfo, name: string, samples: number[], limit?: number) {
  expect(samples).toHaveLength(runs);
  expect(samples.every(Number.isFinite)).toBe(true);
  const sorted = [...samples].sort((a,b) => a - b);
  const p95 = sorted[Math.ceil(0.95 * runs) - 1];
  const summary = { name, p95, limit, samples, profile };
  console.log(JSON.stringify(summary));
  info.attachments.push({name, contentType:'application/json', body:Buffer.from(JSON.stringify(summary))});
  if (limit !== undefined) expect.soft(p95, name).toBeLessThanOrEqual(limit);
}

async function evidence(info: TestInfo, name: string, value: unknown) {
  const text = JSON.stringify(value);
  await info.attach(name, { contentType: 'application/json', body: text });
  await writeFile(info.outputPath(name + '.json'), text);
}

async function startProfile(page: Page) {
  if (!profile) return () => Promise.resolve(null);
  const probe = await page.evaluateHandle(() => {
    const tasks: { startTime: number; duration: number }[] = [];
    const observer = new PerformanceObserver(entries => {
      for (const entry of entries.getEntries()) tasks.push({ startTime: entry.startTime, duration: entry.duration });
    });
    observer.observe({ type: 'longtask', buffered: true });
    return { tasks, observer };
  });
  return async () => {
    const result = await probe.evaluate(({ tasks, observer }) => {
      for (const entry of observer.takeRecords()) tasks.push({ startTime: entry.startTime, duration: entry.duration });
      observer.disconnect();
      return tasks;
    });
    await probe.dispose();
    return result;
  };
}

async function blurEvidence(page: Page) {
  return page.evaluate(() => {
    const style = (selector: string) => {
      const element = document.querySelector(selector);
      return element ? getComputedStyle(element).backdropFilter : null;
    };
    return {
      sidebar: style('.workspace .mod-left-split'),
      ribbon: style('.mi-jr .jr-tools .mi-ribbon'),
    };
  });
}

async function ready(page: Page, noteCount: number) {
  await page.waitForFunction(count => {
    const side = document.querySelector('.workspace-leaf-content[data-type=mi-nav]');
    const plugin = window.app!.plugins.plugins['mi-planner'] as unknown as {host: {context: {data: {notes: Map<string,unknown>}}}};
    return side?.querySelector('[data-nav=structure] .ct')?.textContent === '1000'
      && plugin.host.context.data.notes.size === count;
  }, noteCount, {timeout:30000, polling:200});
  expect(await page.evaluate(() => [window.require('electron').ipcRenderer.sendSync('version'),
    window.app!.plugins.plugins['mi-planner'].manifest.version])).toEqual(['1.13.7',snapshotVersion]);
}

async function showStructure(page: Page) {
  return page.evaluate(async () => {
    const deadline = performance.now() + 5000;
    let trigger: HTMLButtonElement | null = null;
    // A workspace detach can replace the entire navigator between CDP calls.
    while (!trigger && performance.now() < deadline) {
      await new Promise(requestAnimationFrame);
      trigger = document.querySelector<HTMLButtonElement>('[data-type=mi-nav] [data-nav=structure]');
    }
    if (!trigger?.offsetHeight) throw Error('Missing Structure navigation');
    if (document.querySelector('.mi-structure .st')) throw Error('Expected unopened Structure');
    const start = performance.now();
    trigger.click();
    return new Promise<number>((resolve, reject) => {
      const check = () => {
        const rows = document.querySelectorAll<HTMLElement>('.mi-structure .str[data-issue]');
        if (rows[0]?.offsetHeight) {
          if (rows.length >= 1000) reject(Error('Structure virtualization missing'));
          else resolve(performance.now() - start);
        } else if (performance.now() - start > 10000) reject(Error('Structure did not open'));
        else requestAnimationFrame(check);
      };
      requestAnimationFrame(check);
    });
  });
}

test.describe('B8 cold', () => {
  test.describe.configure({mode:'serial'});
  const startup: number[] = [], activation: number[] = [], sidebar: number[] = [];
  for (let trial = 1; trial <= runs; trial++) {
    test('startup ' + trial, async ({}, info) => {
      let start = 0;
      await withIsolatedVault('MI-B8-cold', info, async vault => {
        await populate(vault);
        start = Date.now();
      }, async page => {
        await page.setViewportSize({width:1440,height:900});
        await configureBlur(page);
        const finishProfile = await startProfile(page);
        const button = page.getByRole('button', { name:trust });
        await button.waitFor({timeout:10000});
        page.on('console', msg => {
          if (/MI (?:Planner|cold)|worker thread/i.test(msg.text())) console.log('index diagnostic',msg.text().slice(0,190));
        });
        const timing = await button.evaluate(async target => {
          const clicked = performance.now();
          (target as HTMLButtonElement).click();
          return new Promise<{end:number; elapsed:number; sidebar:number; trustedAt:number; navAt:number}>((resolve,reject) => {
            const check = () => {
              const item = document.querySelector<HTMLElement>('[data-type=mi-nav] [data-nav=structure]');
              if (item?.offsetHeight) {
                const mark = performance.getEntriesByName('mi-planner:onload','mark').at(-1);
                if (!mark || mark.startTime < clicked) return reject(Error('Missing current MI onload mark'));
                const plugin = window.app!.plugins.plugins['mi-planner'] as unknown as {
                  host: { context: { data: { notes: Map<string, unknown>; issues: Map<string, unknown> } } };
                };
                const data = plugin.host.context.data;
                if (data.notes.size !== 5000 || data.issues.size !== 1000) return reject(Error('Incomplete index at sidebar render'));
                const now = performance.now();
                resolve({end:Date.now(), elapsed:now - clicked, sidebar:now - mark.startTime, trustedAt:clicked, navAt:now});
              }
              else if (performance.now() - clicked > 30000) reject(Error('Sidebar did not open: '+JSON.stringify(performance.getEntries().filter(e=>e.name.startsWith('mi-planner:')&&!e.name.endsWith('reconcile')).map(e=>[e.name,e.duration]))));
              else requestAnimationFrame(check);
            };
            requestAnimationFrame(check);
          });
        });
        startup.push(timing.end - start);
        activation.push(timing.elapsed);
        sidebar.push(timing.sidebar);
        console.log({trial, launchMs:timing.end - start, trustToNavMs:timing.elapsed});
        const capture = async () => {
          const timeline = await page.evaluate(trustedAt => ({
            timeOrigin: performance.timeOrigin,
            entries: [...performance.getEntriesByType('mark'), ...performance.getEntriesByType('measure')]
              .filter(entry => entry.startTime >= trustedAt && entry.name.startsWith('mi-planner:'))
              .sort((a,b) => a.startTime - b.startTime)
              .map(entry => ({ name: entry.name, startTime: entry.startTime, duration: entry.duration,
                detail: (entry as PerformanceMeasure).detail })),
          }), timing.trustedAt);
          const blur = await blurEvidence(page);
          await evidence(info, 'startup-timeline', { trial, timing, timeline, blur, profile, longTasks: await finishProfile() });
          return { timeline, blur };
        };
        const { timeline, blur } = await closeTrustSettings(page).then(capture, async error => {
          await capture();
          throw error;
        });
        expect(timeline.entries.map(entry => entry.name)).toEqual(expect.arrayContaining([
          'mi-planner:onload', 'mi-planner:layout-ready', 'mi-planner:createData', 'mi-planner:index:scan',
          'mi-planner:ensureSideLeaf:navigator', 'mi-planner:mount:navigator',
        ]));
        expect(blur.sidebar).not.toBeNull();
        expect(blur.sidebar === 'none').toBe(noBlur);
        expect(await page.evaluate(() => [window.require('electron').ipcRenderer.sendSync('version'), window.app!.plugins.plugins['mi-planner'].manifest.version, window.app!.vault.getMarkdownFiles().filter(file => file.path !== "MI/_설명서.md").length])).toEqual(['1.13.7',snapshotVersion,6000]);
      });
      if (trial === runs) {
        record(info,'launchToNavMs',startup);
        record(info,'onloadToNavMs',sidebar,1000);
        record(info,'preTrustMs',startup.map((n,i) => n - activation[i]));
        record(info,'trustToNavMs',activation);
      }
    });
  }
});

async function start(page: Page, notes: number, baseline?: () => Promise<void>) {
  await page.setViewportSize({width:1440,height:900});
  await page.waitForFunction(() => {
    const cache = window.app!.metadataCache;
    return cache.initialized && cache.isCacheClean();
  }, undefined, {timeout:100000, polling:200});
  console.log('Metadata ready');
  if (baseline) await baseline();
  await page.getByRole('button', {name:trust}).click();
  await closeTrustSettings(page);
  await ready(page, notes);
  console.log('Navigator ready',notes);
  await expect(page.locator(nav + ' [data-toggle^="P-"][aria-expanded=true]')).toHaveCount(2);
  const labels = page.locator(nav + ' [data-plan] .rt');
  await expect(labels).toHaveCount(4);
  const counts = await labels.allTextContents();
  expect(counts.map(s => parseInt(s,10)).sort((a,b) => a-b)).toEqual([100,100,251,9549]);
}

// Sample the same process group as Task Manager, scoped to this CDP browser only.
async function memory(page: Page) {
  const session = await page.context().browser()!.newBrowserCDPSession();
  const {processInfo} = await session.send('SystemInfo.getProcessInfo');
  await session.detach();
  const ids = processInfo.map(item => item.id);
  expect(ids.length).toBeGreaterThan(1);
  if (!ids.every(id => Number.isInteger(id) && id > 0)) throw Error('Invalid Obsidian process IDs');
  const command = [
    "$ErrorActionPreference='Stop'",
    '$ids=@(' + ids.join(',') + ')',
    "$category=[System.Diagnostics.PerformanceCounterCategory]::new('Process')",
    'foreach ($sample in 1..' + runs + ') {',
    '  $data=$category.ReadCategory()',
    "  $names=@($data['ID Process'].Values | Where-Object { $ids -contains $_.RawValue })",
    "  if ($names.Count -ne $ids.Count) {throw 'Obsidian process group changed'}",
    '  $sum=0L',
    "  foreach ($p in $names) {$sum+=$data['Working Set - Private'][$p.InstanceName].RawValue}",
    '  $sum',
    '  Start-Sleep -Milliseconds 250',
    '}',
  ].join('\n');
  const {stdout} = await promisify(execFile)('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],{windowsHide:true});
  const samples = stdout.trim().split(/\s+/).map(s => Number(s) / 1048576);
  expect(samples).toHaveLength(runs);
  expect(samples.every(n => n > 0)).toBe(true);
  return samples;
}

test('B8 memory + palette · 1000 issues, 10000 steps, 5000 notes', async ({}, info) => {
  await withIsolatedVault('MI-B8-search',info,vault => populate(vault,'search'), async page => {
    let before: number[] = [];
    await start(page,5000,async () => {
      expect(await page.evaluate(() => !!window.app!.plugins.plugins['mi-planner'])).toBe(false);
      before = await memory(page);
      record(info,'baselineMiB',before);
    });
    const tree = page.locator(nav + ' #lbody');
    await tree.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await expect(tree.locator('[data-node] .lb').filter({hasText:/^N-5000$/})).toBeVisible();
    await tree.evaluate(el => { el.scrollTop = 0; });
    const after = await memory(page);
    record(info,'installedMiB',after);
    record(info,'addedMiB',after.map((value,i) => value - before[i]),150);
    await page.evaluate(() => document.querySelector<HTMLButtonElement>('[data-type=mi-nav] [data-action=palette]')!.click());
    const input = page.locator('.pal input');
    await input.waitFor({timeout:5000});
    const result = await input.evaluate(async (node, count) => {
      const el = node as HTMLInputElement;
      const samples: number[] = [];
      for (let i=0; i<count; i++) {
        const query = ['T-1000','109999','N-5000'][i % 3];
        const start = performance.now();
        el.value = query;
        el.dispatchEvent(new InputEvent('input',{bubbles:true, data:query, inputType:'insertText'}));
        for (;;) {
          await new Promise(requestAnimationFrame);
          const item = document.querySelector<HTMLElement>('#mi-palette-list [data-result]');
          if (item?.offsetHeight && item.textContent?.includes(query)) break;
          if (performance.now() - start > 3000) throw Error('No result for ' + query);
        }
        samples.push(performance.now() - start);
      }
      return samples;
    },runs);
    record(info,'paletteMs',result,100);
  });
});

async function switches(page: Page, kind: 'note' | 'issue' | 'day' | 'plan') {
  return page.evaluate(async ({kind,count}) => {
    const samples: number[] = [];
    for (let i=0; i<count; i++) {
      const n = i % 2;
      const note = 'N-' + (4999+n);
      const date = '2026-12-' + (11+n);
      const issue = 'T-000' + (1+n);
      const plan = 'PL-00000' + n;
      const from = {
        note:'[data-type=mi-nav] [data-node] .lb',
        day:'[data-type=mi-nav] [data-date="' + date + '"]',
        issue:'.mi-structure .str[data-issue="' + issue + '"]',
        plan:'.mi-plan-heading [data-plan="' + plan + '"]',
      }[kind];
      const to = {
        note:'.mod-root [data-type=mi-note] .le',
        day:'.mod-root .mi-jr[data-view=day] .jr-day.selected .jr-editor .le',
        issue:'#insp [data-input=title]',
        plan:'.mod-root [data-type=mi-plan] .gr[aria-rowcount="101"] [data-step="S-' + (100000+n*100) + '"]',
      }[kind];
      const deadline = performance.now() + 5000;
      let trigger: HTMLElement | undefined;
      while (!trigger && performance.now() < deadline) {
        await new Promise(requestAnimationFrame);
        const tree = document.querySelector<HTMLElement>('[data-type=mi-nav] #lbody');
        if (kind === 'note' && tree) tree.scrollTop = tree.scrollHeight;
        trigger = [...document.querySelectorAll<HTMLElement>(from)].find(el => el.offsetHeight && (kind !== 'note' || el.textContent === note));
      }
      if (!trigger) throw Error('Missing trigger ' + from);
      const start = performance.now();
      trigger.click();
      for (;;) {
        await new Promise(requestAnimationFrame);
        const target = [...document.querySelectorAll<HTMLElement>(to)].find(el => el.offsetHeight);
        if (kind === 'note' && target?.closest('.mi-note')?.querySelector<HTMLInputElement>('[data-note-title]')?.value !== note) {
          if (performance.now()-start > 5000) throw Error('No title ' + note);
          continue;
        }
        if (target && (kind === 'plan' || (kind === 'issue'
          ? (target as HTMLInputElement).value.endsWith(issue)
          : target.textContent?.includes(kind === 'day' ? date : note)))) break;
        if (performance.now() - start > 5000) throw Error('No target ' + to);
      }
      samples.push(performance.now() - start);
      await new Promise(requestAnimationFrame);
    }
    return samples.slice(kind === 'plan' ? 0 : 2);
  }, {kind,count:kind === 'plan' ? runs : runs+2});
}

// Capture the trusted key event in the renderer. Observe requested delays without
// changing callbacks or clock, and wait for the actual detail or vault modification.
async function keySamples(page: Page, editing: boolean) {
  const frames: number[] = [], delayed: number[] = [];
  for (let i=0; i<runs; i++) {
    const key = editing ? 'x' : i % 2 ? 'ArrowUp' : 'ArrowDown';
    const expected = editing ? 'x'.repeat(i+1) : i % 2 ? 'T-0002' : 'T-0003';
    type Timing = {frame:number; follow:number; timers:number[]};
    const pending = await page.evaluateHandle(({key,editing,expected}) => ({
      result: new Promise<Timing>((resolve,reject) => {
        const timeout = window.setTimeout(() => reject(Error('Missing response to ' + key)),5000);
        window.addEventListener('keydown', event => {
          if (!event.isTrusted || event.key !== key) return reject(Error('Unexpected key'));
          const start = event.timeStamp;
          const timers: number[] = [];
          const original = window.setTimeout;
          window.setTimeout = new Proxy(original,{apply(target, receiver, args) {
            timers.push(args[1]);
            return Reflect.apply(target, receiver, args);
          }});
          const vault = window.app!.vault;
          let frame = 0;
          const finish = () => {
            clearTimeout(timeout);
            resolve({frame, follow:performance.now()-start, timers});
          };
          if (editing) {
            const ref = vault.on('modify', file => {
              if (file.path !== 'MI/일지/2026/2026-12-13.md') return;
              vault.offref(ref);
              finish();
            });
          }
          const detail = () => {
            const title = document.querySelector<HTMLInputElement>('#insp [data-input=title]');
            if (title?.offsetHeight && title.value.endsWith(expected)) finish();
            else if (performance.now()-start < 5000) requestAnimationFrame(detail);
          };
          requestAnimationFrame(() => {
            window.setTimeout = original;
            const target = editing
              ? [...document.querySelectorAll<HTMLElement>('.mi-jr[data-view=day] .jr-day.selected .jr-editor .le')].find(el => el.offsetHeight)?.querySelector<HTMLElement>('.le-l:last-child .le-t')
              : document.querySelector<HTMLElement>('.mi-structure .str.sel');
            if (!target?.offsetHeight || !(editing ? target.textContent?.endsWith(expected) : target.dataset.issue === expected))
              return reject(Error('Expected key result ' + expected + ', got ' + target?.textContent?.slice(-50)));
            frame = performance.now()-start;
            if (!editing) detail();
          });
        }, {once:true,capture:true});
      }),
    }),{key,editing,expected});
    await page.keyboard.press(key);
    const result = await pending.evaluate(value => value.result);
    await pending.dispose();
    if (editing) {
      await expect(page.locator('.mi-status')).toContainText('저장됨');
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    }
    expect(result.timers,'key ' + (i+1) + ' frame=' + result.frame + ' follow=' + result.follow).toContain(editing ? 400 : 120);
    expect(result.frame).toBeGreaterThan(0);
    frames.push(result.frame);
    delayed.push(result.follow);
  }
  return {frames,delayed};
}

test('B8 Structure · new view, issue selection and arrows', async ({}, info) => {
  await withIsolatedVault('MI-B8-structure',info,vault => populate(vault,'actions'), async page => {
    await start(page,2);
    const first: number[] = [];
    for (let i=0; i<runs; i++) {
      first.push(await showStructure(page));
      if ((i+1) % 5 === 0) console.log('Structure samples', i+1);
      if (i+1 < runs) {
        await page.evaluate(() => window.app!.workspace.getLeavesOfType('mi-structure')[0].detach());
        await page.locator('.mi-structure .st').waitFor({state:'detached'});
        await page.locator(nav + ' [data-nav=structure]').waitFor();
      }
    }
    record(info,'firstStructureMs',first,150);
    await expect(page.locator('[data-structure-toolbar]')).toContainText('이슈 1000');
    await openInspectorDock(page);
    record(info,'issueMs',await switches(page,'issue'),100);
    await page.locator('.mi-structure .st').focus();
    const {frames,delayed} = await keySamples(page,false);
    record(info,'arrowFrameMs',frames,16);
    record(info,'detailVisibleMs',delayed);
  });
});

test('B8 note, day and typing · 1000 lines', async ({}, info) => {
  let file = '';
  await withIsolatedVault('MI-B8-editor',info,async vault => {
    file = join(vault,'MI/일지/2026/2026-12-13.md');
    await populate(vault,'actions');
  }, async page => {
    await start(page,2);
    record(info,'noteMs',await switches(page,'note'),100);
    record(info,'dayMs',await switches(page,'day'),100);
    await page.locator(nav + ' [data-date="2026-12-13"]').evaluate(button => (button as HTMLButtonElement).click());
    const editor = page.locator('.mod-root .mi-jr[data-view=day] .jr-days:not(.mi-ghost) .jr-day.selected .jr-editor:visible .le:visible');
    await expect(editor.locator('.le-l')).toHaveCount(1000);
    await editor.locator('.le-l:last-child .le-t').click();
    await page.keyboard.press('End');
    const {frames,delayed} = await keySamples(page,true);
    record(info,'typingMs',frames,16);
    record(info,'vaultModifiedMs',delayed);
    expect((await readFile(file,'utf8')).trimEnd().endsWith('999' + 'x'.repeat(runs))).toBe(true);
  });
});

test('B8 Plan · 2 × 100 and 9549 virtual rows', async ({}, info) => {
  await withIsolatedVault('MI-B8-plan',info,vault => populate(vault,'actions'), async page => {
    await start(page,2);
    await expect(page.locator('.mod-root [data-type=mi-today] .jr-day.selected .le:visible').first()).toBeVisible();
    await page.locator(nav + ' [data-plan="PL-000001"]').click();
    await page.locator('.gr[aria-rowcount="101"] [data-step="S-100100"]').waitFor();
    record(info,'planMs',await switches(page,'plan'),100);
    await page.locator(nav + ' [data-plan="PL-000002"]').click();
    const grid = page.locator('.gr[aria-rowcount="9550"]:visible');
    await grid.locator('[data-step="S-100200"]').waitFor();
    const samples = await grid.evaluate(async (el: Element, runs: number) => {
      const frame = () => new Promise<number>(resolve => requestAnimationFrame(resolve));
      const samples: number[] = [];
      const distance = el.scrollHeight - el.clientHeight;
      const first = () => Number(el.querySelector<HTMLElement>('[data-row]')!.dataset.row);
      if (distance <= 0 || el.querySelectorAll('[data-row]').length >= 9549) throw Error('Expected virtual scroll');
      const frames = 12;
      for (let i=0; i<runs; i++) {
        const previous = first();
        const start = await frame();
        let end = start;
        for (let step=1; step<=frames; step++) {
          el.scrollTop = distance * (i + step / frames) / runs;
          end = await frame();
        }
        samples.push((end-start)/frames);
        await frame();
        if (first() <= previous) throw Error('No new virtual rows at ' + el.scrollTop);
      }
      if (!el.querySelector('[data-row="9548"]')) throw Error('Missing final row');
      return samples;
    },runs);
    record(info,'scrollFrameMs',samples,1000/60);
    console.log('scroll FPS', samples.map(ms => 1000/ms));
  });
});

test('Aurora F · today input + 1000 row scroll', async ({},info) => {
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date());
  const journalPath = 'MI/일지/' + day.slice(0,4) + '/' + day + '.md';
  const journalLines = Array.from({ length: 1000 }, (_,i) => '- 합성 일지 ' + i);
  const journalText = (lines: string[]) => frontmatter({ mi_type: 'journal', mi_id: 'jr/' + day }, lines.join('\n'));
  await withIsolatedVault('MI-Aurora-Perf',info,async vault => {
    await populate(vault,'actions');
    await writeFixture(vault, journalPath, journalText(journalLines));
  },async page=>{
    await configureBlur(page);
    const finishProfile = await startProfile(page);
    await page.setViewportSize({width:1440,height:900});
    await page.waitForFunction(()=>window.app!.metadataCache.isCacheClean());
    await page.getByRole('button',{name:trust}).click();
    await closeTrustSettings(page);
    await ready(page,2);
    const line=page.locator('.mi-jr .jr-day.selected .le-l .le-t').first();
    await line.click();
    await page.keyboard.press('End');
    await expect(page.locator('.mi-jr .jr-tools .jr-ribbon:visible [data-jr-format]')).toBeEnabled();
    await expect(line.locator('xpath=ancestor::*[@contenteditable="true"][1]')).toBeFocused();
    const blur = await blurEvidence(page);
    await page.keyboard.press('Escape');
    await expect(page.locator('.mi-jr .jr-day.selected .le')).not.toBeFocused();
    await expect(page.locator('.mi-jr .jr-tools .jr-ribbon:visible')).toHaveCount(1);
    expect(blur.sidebar).not.toBeNull();
    expect(blur.ribbon).not.toBeNull();
    expect(blur.sidebar === 'none').toBe(noBlur);
    expect(blur.ribbon).toBe('none');
    await line.click();
    await page.keyboard.press('End');
    await expect(page.locator('.mi-jr .jr-day.selected .le')).toBeFocused();
    const timings: { keyAt: number; keyHandledAt: number; textObservedAt: number; frameAt: number; elapsed: number }[] = [];
    for(let i=0;i<runs;i++){
      const pending=await line.evaluateHandle(el=>({next:new Promise<{
        keyAt: number; keyHandledAt: number; textObservedAt: number; frameAt: number; elapsed: number;
      }>((resolve,reject)=>{
        document.addEventListener('keydown',event=>{
          const keyHandledAt = performance.now();
          const expected = (el.textContent ?? '') + 'x';
          let textObservedAt = 0;
          const observer = new MutationObserver(() => {
            if (!textObservedAt && el.textContent === expected) textObservedAt = performance.now();
          });
          observer.observe(el, { childList:true, characterData:true, subtree:true });
          requestAnimationFrame(()=>{
            const frameAt = performance.now();
            observer.disconnect();
            if (!event.isTrusted || event.key!=='x' || !textObservedAt || el.textContent !== expected) {
              reject(Error('Missing typed character or DOM update'));
            } else resolve({
              keyAt: event.timeStamp, keyHandledAt, textObservedAt, frameAt, elapsed: frameAt - event.timeStamp,
            });
          });
        },{once:true,capture:true});
      })}));
      await page.keyboard.press('x');
      timings.push(await pending.evaluate(p=>p.next));
      await pending.dispose();
    }
    await expect(line).toContainText('x'.repeat(runs));
    await evidence(info, 'today-input-timeline', { blur, profile, timings });
    record(info,'todayTypingMs',timings.map(sample => sample.elapsed),16);
    await showStructure(page);
    const frame=await page.locator('.mi-structure .st:visible').evaluate(async (el,n)=>{
      const tick=()=>new Promise<number>(resolve=>requestAnimationFrame(resolve));
      const samples:number[]=[];
      const intervals:number[]=[];
      const step=(el.scrollHeight-el.clientHeight)/(n*10);
      if(step<1)throw Error('Missing scroll range');
      let t=await tick();
      let prior = t;
      for(let i=0;i<n;i++){
        for(let k=1;k<=10;k++){
          el.scrollTop=(i*10+k)*step;
          await tick();
          const now=performance.now();
          intervals.push(now-prior);
          prior=now;
        }
        samples.push((prior-t)/10);
        t=prior;
      }
      return {samples, intervals};
    },runs);
    const longTasks = await finishProfile();
    expect(frame.intervals).toHaveLength(runs * 10);
    expect(frame.intervals.every(value => Number.isFinite(value) && value >= 0)).toBe(true);
    await evidence(info, 'structure-scroll-frames', { blur, profile, longTasks, ...frame });
    await expect(page.locator('.mi-structure .str[data-issue="T-1000"]')).toBeVisible();
    record(info,'structureScrollFrameMs',frame.samples,1000/60);
    journalLines[0] += 'x'.repeat(runs);
    await expect.poll(() => page.evaluate(async path => {
      const vault = window.app!.vault;
      const file = vault.getFileByPath(path);
      return file ? vault.read(file) : null;
    }, journalPath)).toBe(journalText(journalLines));
  });
});
