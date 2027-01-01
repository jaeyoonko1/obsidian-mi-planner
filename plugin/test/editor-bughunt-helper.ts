import { store } from './editorBrowserStore';
import test, { after, before } from 'node:test';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import type { Browser, CDPSession, Page } from 'playwright';

const local = createRequire(resolve('package.json'));
export const NOTE = 'MI/노트/시험.md';
export const JOURNAL = 'MI/일지/2026/2026-12-17.md';
let browser: Browser, script = '';

before(async () => {
  const { build } = local('esbuild') as typeof import('esbuild');
  const { chromium } = local('playwright') as typeof import('playwright');
  const out = await build({ stdin: { contents: "export {guardFieldHistory} from './src/contract'; export * from './src/office/render/connector'; export * from './src/editor/newNoteFocus'; export {journalInput} from './src/editor/lineEditor/journalInput'; export {editorsFor} from './src/editor/findDocuments'; export * from './src/editor/columnEditor'; export {mountEditor,flushEditor,resumeNote} from './src/editor/LineEditor';" +
    "export {routePaletteKey} from './src/editor/keys'; export {registerRibbon} from './src/editor/ribbon'; export {readSettings} from './src/settings';",
    resolveDir: resolve('.'), loader: 'ts' }, globalName: 'bundle', write: false, platform: 'browser', bundle: true, external: ['obsidian', 'node:*', 'electron'] });
  script = store + out.outputFiles[0].text;
  const executablePath = process.env.MI_BROWSER;
  browser = await chromium.launch(executablePath ? { executablePath } : { channel: 'msedge' });
});
after(() => browser?.close());

export interface Editor { p: Page; cdp: CDPSession; row(text: string, key?: string): Promise<void>; keys(...k: string[]): Promise<void>;
  file(): Promise<string>; seen(): Promise<string>; korean(): Promise<void>; paste(text: string): Promise<void> }

let shared: {p: Page; cdp: CDPSession} | undefined;
async function browserPage() {
  const context = await browser.newContext({ viewport: { width: 1000, height: 700 } });
  const p = await context.newPage();
  p.setDefaultTimeout(4000);
  await p.setContent('<main class="mi-root"><div class="mi-note"><div><div id="host"></div></div></div></main>');
  for (const css of ['tokens', 'views', 'editor-extra', 'column', 'excel', 'math'])
    await p.addStyleTag({ content: readFileSync('styles/' + css + '.css', 'utf8') });
  await p.addScriptTag({ content: script });
  return {p,cdp:await context.newCDPSession(p)};
}

export function scenario(name: string, path: string, body: string, run: (e: Editor) => Promise<void>, reuse = false) {
  test(name, async t => {
    const {p,cdp} = reuse ? (shared ??= await browserPage()) : await browserPage();
    if (reuse) t.after(()=>p.evaluate(()=>{
      (window as any).t?.dispose();
      document.querySelector('#host')!.replaceChildren();
    }));
    else t.after(()=>p.context().close());
    const head = path === JOURNAL ? '---\nmi_type: "journal"\nmi_id: "jr/2026-12-17"\n---\n' : '---\nmi_id: N-1\n---\n';
    await p.evaluate(([a, b]) => (window as any).start(a, b), [path, head + body]);
    await p.waitForTimeout(100);
    await run({ p, cdp,
      row: async (text, key) => { await p.locator('.le-t').filter({ hasText: text }).first().click(); if (key) await p.keyboard.press(key); },
      keys: async (...k) => { for (const key of k) await p.keyboard.press(key); },
      file: async () => { await p.evaluate(() => (window as any).t.flush()); return (await p.evaluate(() => (window as any).t.file())).slice(head.length); },
      seen: () => p.evaluate(() => [...document.querySelectorAll('.le-t')].filter(e => e.getClientRects().length).map(e => e.textContent).join('\n')),
      korean: async () => {
        for (const step of [['ㅎ', '하', '한'], ['ㄱ', '그', '글']]) {
          for (const text of step) await cdp.send('Input.imeSetComposition', { text, selectionStart: 1, selectionEnd: 1 });
          await cdp.send('Input.insertText', { text: step[2] });
          await p.waitForTimeout(30);
        }
      },
      paste: text => p.evaluate(text => {
        const data = new DataTransfer(); data.setData('text/plain', text);
        document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
      }, text),
    });
  });
}
export async function fold(e: Editor, text: string) {
  const line = e.p.locator('.le-l').filter({ hasText: text }).first();
  await line.hover(); await line.locator('.le-f').click({ force: true });
}

export function foldScenario(name:string,path:string,body:string,run:(e:Editor)=>Promise<void>) {
  scenario(name,path,body,run,true);
}
