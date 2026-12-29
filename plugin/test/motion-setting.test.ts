import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import test from 'node:test';

const paths = ['../theme/MI Aurora/theme.css', 'src/util/host.css',
  ...readdirSync('styles').filter(f => f.endsWith('.css') && f !== 'interaction.css').map(f => 'styles/' + f),
  'styles/interaction.css'];

test('only compositor properties transition or animate', () => {
  const keyframes = new Set<string>();
  const animations = new Set<string>();
  for (const path of paths) {
    const css = readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(css, /\bwill-change\s*:/, path);
    for (const [, name, body] of css.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g)) {
      keyframes.add(name);
      for (const [, prop] of body.matchAll(/[{;]\s*([\w-]+)\s*:/g)) {
        assert.ok(['transform', 'opacity'].includes(prop), path + ' ' + name + ' ' + prop);
      }
    }
    for (const [, names] of css.matchAll(/(?:^|[;{])\s*animation(?:-name)?\s*:\s*([^;}]+)/gm)) {
      for (const item of names.replace(/\([^()]*\)/g, '').split(',')) {
        const name = item.trim().split(/\s/)[0];
        if (name !== 'none') animations.add(name);
      }
    }
    // CSSOM defers shorthands containing var(), so check transitions at the source.
    for (const [, value] of css.matchAll(/(?:^|[;{])\s*transition(?:-property)?\s*:\s*([^;}]+)/gm)) {
      const parts = value.replace(/\([^()]*\)/g, '').split(',');
      for (const part of parts) {
        if (/^\s*(?:none|transform|opacity)\b/.test(part)) continue;
        // Native top-layer removal must wait for the fade. These values never interpolate.
        assert.ok(path === 'styles/interaction.css' && /^\s*(?:display|overlay) 150ms allow-discrete$/.test(part),
          path + ' transition ' + part);
      }
    }
  }
  for (const name of animations) assert.ok(keyframes.has(name), 'Unchecked keyframes: ' + name);
});

test('MI motion settings and compositor budget', async t => {
  const load = createRequire(resolve('package.json'));
  const { chromium } = load('playwright') as typeof import('playwright');
  const { build } = load('esbuild') as typeof import('esbuild');
  const browser = await chromium.launch({ channel: 'msedge' });
  t.after(() => browser.close());
  const p = await browser.newPage({ offline: true });
  p.setDefaultTimeout(3000);
  const bundle = await build({
    stdin: { contents: `
      export * from './src/ui/spring';
      export * from './src/setup/wizard';
      export { selectWeekColumn } from './src/views/journalMotion';
      export { bindTopLayerMotion } from './src/ui/motion';
      export { readSettings } from './src/settings';
    `, resolveDir: process.cwd() },
    bundle: true, platform: 'browser', external: ['obsidian'], globalName: 'mi', write: false,
  });
  await p.addScriptTag({ content: `
    window.require = () => ({PluginSettingTab:class {},Modal:class {}});
    HTMLElement.prototype.createEl = function(tag, props) {
      return this.appendChild(Object.assign(document.createElement(tag), props));
    };
    ${bundle.outputFiles[0].text}
  ` });
  for (const path of paths) await p.addStyleTag({ path });

  await t.test('off stops active MI motion, including overlays, without touching native elements', async () => {
    const state = await p.evaluate(() => {
      const mi = (window as any).mi;
      document.body.className = 'theme-dark';
      document.body.innerHTML = '<main class="mi-root"><div class="toast"></div></main><div class="mi-root mi-shelf mi-motion"><button class="mi-shelf-card"></button></div><div class="pptx-caret"></div><div class="mi-overlay"></div><div id="native"></div>';
      const host = document.querySelector('#native')!.animate([{opacity:0},{opacity:1}], 5000);
      const active = mi.play(document.querySelector('main'), [{opacity:0},{opacity:1}], mi.M.page);
      mi.applyMotion(document, false);
      const result = [...document.querySelectorAll('.toast, .mi-shelf, .mi-shelf-card, .mi-overlay')]
        .map(el => {
          const s = getComputedStyle(el);
          return [s.animationName, s.transitionProperty, s.backdropFilter, s.scrollBehavior];
        });
      const caret = getComputedStyle(document.querySelector('.pptx-caret')!);
      const blink = [caret.animationName, caret.animationDuration, caret.animationIterationCount];
      const states = [host.playState, active.playState];
      host.cancel();
      mi.applyMotion(document, true);
      const restored = getComputedStyle(document.querySelector('.pptx-caret')!).animationName;
      document.body.replaceChildren();
      return { result, states, restored, blink };
    });
    assert.deepEqual(state.result, Array(4).fill(['none','none','none','auto']));
    assert.deepEqual(state.blink, ['pptx-caret-blink', '1.06s', 'infinite']);
    assert.deepEqual(state.states, ['running', 'finished']);
    assert.equal(state.restored, 'pptx-caret-blink');
  });

  await t.test('system reduction keeps the short fade until the user turns motion off', async () => {
    await p.emulateMedia({ reducedMotion: 'reduce' });
    const result = await p.evaluate(() => {
      const mi = (window as any).mi;
      const el = document.body.appendChild(document.createElement('div'));
      el.className = 'pptx-caret';
      const fade = mi.play(el, [{transform:'scale(.8)',opacity:0},{transform:'none',opacity:1}], mi.M.open);
      const before = [getComputedStyle(el).animationName, fade.effect.getTiming().duration,
        fade.effect.getKeyframes().some((f: Keyframe) => f.transform)];
      mi.applyMotion(document, false);
      const after = mi.play(el, [{opacity:0},{opacity:1}], mi.M.open).playState;
      mi.applyMotion(document, true);
      el.remove();
      return [...before, after];
    });
    await p.emulateMedia({ reducedMotion: 'no-preference' });
    assert.deepEqual(result, ['pptx-caret-blink', 120, false, 'finished']);
  });

  await t.test('week columns change width once and slide neighbours without scaling', async () => {
    const result = await p.evaluate(() => {
      const mi = (window as any).mi;
      document.body.innerHTML = '<div class="mi-root"><div class="mi-jr"><div data-layout="week" class="jr-days"></div></div></div>';
      const host = document.querySelector<HTMLElement>('.jr-days')!;
      host.style.cssText = 'display:flex;width:1100px;--jr-u:1px';
      host.innerHTML = ['a','b','c'].map(key => '<div class="jr-day" data-day="' + key + '"></div>').join('');
      const [first, middle, last] = [...host.children];
      first.classList.add('selected');
      const wide = first.getBoundingClientRect().width;
      mi.selectWeekColumn(host, 'c');
      const frames = middle.getAnimations().flatMap(a => (a.effect as KeyframeEffect).getKeyframes());
      const selected = [last.classList.contains('selected'), Math.abs(last.getBoundingClientRect().width - wide) < .1, last.getAnimations().length];
      mi.applyMotion(document, false);
      mi.selectWeekColumn(host, 'a');
      const running = host.getAnimations({subtree:true}).filter(a => a.playState === 'running').length;
      mi.applyMotion(document, true);
      document.body.replaceChildren();
      return { selected, running, from: frames[0]?.transform };
    });
    assert.deepEqual(result.selected, [true, true, 0]);
    assert.match(String(result.from), /^translateX/);
    assert.equal(result.running, 0);
  });

  await t.test('off closes a native dialog once and returns focus', async () => {
    const result = await p.evaluate(async () => {
      const mi = (window as any).mi;
      mi.applyMotion(document, false);
      const trigger = document.body.appendChild(document.createElement('button'));
      trigger.focus();
      const dialog = document.body.appendChild(document.createElement('dialog'));
      let count = 0;
      mi.bindTopLayerMotion(dialog, () => { count++; dialog.remove(); });
      dialog.showModal();
      const backdrop = getComputedStyle(dialog, '::backdrop').animationName;
      dialog.close();
      await Promise.resolve();
      mi.applyMotion(document, true);
      return [backdrop, count, dialog.isConnected, document.activeElement === trigger];
    });
    assert.deepEqual(result, ['none', 1, false, true]);
  });

  await t.test('missing, invalid and explicit choices round trip', async () => {
    assert.deepEqual(await p.evaluate(`[undefined, 'false', false, true].map(advancedMotion =>
      mi.readSettings(JSON.parse(JSON.stringify(mi.readSettings({advancedMotion})))).advancedMotion)`),
      [undefined, undefined, false, true]);
  });
  await t.test('welcome defaults on and saves the selected value', async () => {
    for (const value of [true, false]) {
      await p.evaluate(`document.body.replaceChildren(mi.createWelcome(document, mi.readSettings({}),
        async settings => window.answer = settings.advancedMotion))`);
      const choice = p.locator('[name=advancedMotion]');
      assert.equal(await choice.inputValue(), 'true');
      await choice.selectOption(String(value));
      await p.locator('[name=user]').fill('합성');
      await p.locator('button[type=submit]').first().click();
      assert.equal(await p.evaluate('window.answer'), value);
    }
  });
  await t.test('only an unanswered, completed setup asks, once per saved choice', async () => {
    await p.evaluate(`window.ask = settings => {
      const bar = mi.motionQuestion(document, mi.readSettings(settings), async advancedMotion => {
        window.saved = {...settings, advancedMotion};
      });
      if (bar) document.body.append(bar);
    }; ask({})`);
    const bar = p.locator('.mi-welcome');
    assert.equal(await bar.count(), 0);
    for (const label of ['사용', '끄기']) {
      await p.evaluate('ask({firstRunDone:true})');
      await bar.getByRole('button', { name: label }).click();
      assert.equal(await p.evaluate('saved.advancedMotion'), label === '사용');
      await p.evaluate('ask(saved)');
      assert.equal(await bar.count(), 0);
    }
  });
  await t.test('instant finish, explicit cancellation and ghost cleanup preserve callbacks', async () => {
    const result = await p.evaluate(async () => {
      const mi = (window as any).mi;
      document.body.classList.add('mi-motion-off');
      const el = document.body.appendChild(document.createElement('div'));
      const frames = [{opacity: 0}, {opacity: 1}];
      const events: string[] = [];
      const a = mi.play(el, frames, mi.M.page);
      const finish = a.onfinish;
      a.onfinish = () => { events.push('finish'); finish(); };
      a.oncancel = () => events.push('cancel');
      const b = mi.play(el, frames, mi.M.open);
      b.onfinish = () => events.push('unexpected');
      b.oncancel = () => events.push('interrupted');
      b.cancel();
      const ghost = mi.picture(el, document.body);
      mi.leave(ghost, frames, mi.M.out);
      const state = [a.playState, ghost.isConnected, document.getAnimations().filter(a => a.playState === 'running').length];
      for (let i = 0; i < 8 && events.length < 3; i++) await new Promise(requestAnimationFrame);
      return { state, events };
    });
    assert.deepEqual(result.state, ['finished', false, 0]);
    assert.deepEqual(result.events.filter(e => e !== 'interrupted'), ['finish', 'cancel']);
    assert.equal(result.events.filter(e => e === 'interrupted').length, 1);
  });
});
