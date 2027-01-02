import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { desktop, main, nav } from './auroraHarness';
import { expect, test } from './harness';

// 저장 장치가 느릴 때 여는 중에 키나 누름이 끼어도 뒤에 친 글까지 그 노트에 한 번 남는다. 조합은 흉내 낸 것이다.
async function files(vault: string, word: string) {
  const found: string[] = [];
  for (const name of await readdir(join(vault, 'MI'), { recursive: true })) if (name.endsWith('.md')) {
    const n = (await readFile(join(vault, 'MI', name), 'utf8')).split(word).length - 1;
    if (n) found.push(name.replaceAll('\\', '/') + ' ×' + n);
  }
  return found;
}
const slowly = (p: any, time: number) => p.evaluate((time: number) => {
  const vault = (window as any).app.vault;
  for (const owner of [vault, vault.adapter]) for (const name of ['read', 'cachedRead', 'readBinary']) {
    const real = owner[name];
    if (real) owner[name] = async function (...args: unknown[]) { await new Promise(done => setTimeout(done, time)); return real.apply(this, args); };
  }
}, time);
const trace = (p: any) => process.env.TRACE && (p.on('console', (m: any) => m.text().startsWith('TR') && console.log(m.text())), p.evaluate(() => {
  const t0 = performance.now(), log = (...a: any[]) => console.log('TR', Math.round(performance.now() - t0), ...a);
  const leaf = (window as any).app.workspace.activeLeaf.constructor.prototype, set = leaf.setViewState;
  leaf.setViewState = async function (v: any, ...a: any[]) { log('SET', v.type, v.state?.file, v.state?.ref); const r = await set.call(this, v, ...a); log('SETDONE', v.type); return r; };
  const vault = (window as any).app.vault;
  for (const name of ['modify', 'process', 'modifyBinary', 'create', 'writeBinary', 'write']) for (const o of [vault, vault.adapter]) { const real = o[name]; if (real) o[name] = function (f: any, ...a: any[]) { log('WRITE', name, f.path ?? f, typeof a[0] === 'string' ? a[0].slice(-12).replace(/\n/g, '|') : ''); return real.call(this, f, ...a); }; }
  const id = (e: any) => (e?.className?.slice?.(0, 40) ?? '') + '#' + (e?.value ?? e?.dataset?.node ?? '');
  document.addEventListener('focusin', e => log('in', id(e.target), (e.target as any).closest?.('.mi-note')?.dataset.noteId, JSON.stringify((e.target as any).matches?.('.le') ? (e.target as any).innerText : '')), true);
  for (const n of ['beforeinput', 'input']) window.addEventListener(n, e => log(n, (e as any).inputType, (e as any).data, id(e.target), e.defaultPrevented), true);
  window.addEventListener('keydown', e => log('key', e.key, id(e.target), e.defaultPrevented), true);
  window.addEventListener('click', e => log('CLICK', id(e.target)), true);
  new MutationObserver(r => r.forEach(x => { for (const n of x.addedNodes) { if ((n as any).matches?.('textarea')) log('ADD', id(n)); if ((n as any).matches?.('.notice,.notice-container')) log('NOTICE', (n as any).innerText); } for (const n of x.removedNodes) if ((n as any).matches?.('textarea')) log('REMOVE', id(n)); })).observe(document.body, { childList: true, subtree: true });
}));

for (const [slow, gap] of [[0, 150], [150, 0], [150, 300], [400, 0], [400, 300]])
  test('새 노트의 본문을 치다가 그 노트의 행을 눌러도 뒤에 친 글까지 남는다 · ' + slow + ' · ' + gap, async ({}, info) => {
    test.setTimeout(120000);
    await desktop(info, async (p, vault) => {
      await p.waitForTimeout(1500);
      await slowly(p, slow);
      await trace(p);
      await p.evaluate(() => { void (window as any).app.commands.executeCommandById('mi-planner:new-note'); });
      await p.waitForTimeout(500);
      await p.keyboard.type('새로쓴글', { delay: 20 });
      await p.keyboard.press('Enter');
      await p.keyboard.type('q0zz', { delay: 30 });
      const row = nav(p).locator('[data-node$="새로쓴글.md"]').first();
      await row.waitFor({ timeout: 20000 });
      await row.click();
      await p.waitForTimeout(gap);
      await p.keyboard.type('q1zz', { delay: 30 });
      await expect.poll(async () => (await readFile(join(vault, 'MI/노트/새로쓴글.md'), 'utf8')).split('---').pop()!.trim(), { timeout: 20000 }).toBe('q0zzq1zz');
      await expect(p.locator('.mi-first-input, .mi-first-recovery')).toHaveCount(0);
    }, 'light');
  });

for (const [slow, when] of [[150, 1], [150, 3], [400, 1], [400, 3], [400, 9]])
  test('노트가 뜨는 중에 Tab을 눌러도 앞뒤에 친 글이 함께 남는다 · ' + slow + ' · ' + when, async ({}, info) => {
    test.setTimeout(120000);
    await desktop(info, async (p, vault) => {
      const file = join(vault, 'MI/노트/가빠름.md');
      await writeFile(file, '---\nmi_type: note\nmi_id: N-9400\n---\n- 위\n- 처음\n');
      const row = nav(p).locator('[data-node="MI/노트/가빠름.md"]').first();
      await expect(row).toBeVisible({ timeout: 20000 });
      await p.waitForTimeout(1500);
      await slowly(p, slow);
      await trace(p);
      const ime = await p.context().newCDPSession(p);
      const key = () => ime.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Process', code: 'KeyG', windowsVirtualKeyCode: 229 });
      await row.click();
      for (let i = 0; i < when; i++) {
        for (const text of ['ㅎ', '하', '한']) { await key(); await ime.send('Input.imeSetComposition', { text, selectionStart: 1, selectionEnd: 1 }); await p.waitForTimeout(50); }
        // 실제 입력기는 Tab을 누르면 조합을 먼저 끝낸다.
        await ime.send('Input.insertText', { text: '한' });
      }
      await p.keyboard.press('Tab');
      await p.waitForTimeout(40);
      await p.keyboard.type('q1zz', { delay: 30 });
      // 글이 보이는 동안에는 편집기에서처럼 줄을 들여 쓴다. 아직 안 보일 때 누른 Tab은 아무 일도 하지 않는다.
      await expect.poll(async () => (await readFile(file, 'utf8')).replace(/\r/g, '').split('---\n')[2].trimEnd(), { timeout: 20000 })
        .toMatch(new RegExp('^- 위\\n' + (when === 9 ? '\\s+' : '\\s*') + '- 처음' + '한'.repeat(when) + 'q1zz$'));
      await expect(p.locator('.mi-first-input, .mi-first-recovery')).toHaveCount(0);
    }, 'light');
  });

for (const slow of [0, 150, 400])
  test('같은 링크를 Ctrl+클릭으로 두 번 눌러도 친 글이 그 노트에 모두 남는다 · ' + slow, async ({}, info) => {
    test.setTimeout(120000);
    await desktop(info, async (p, vault) => {
      await writeFile(join(vault, 'MI/노트/가빠름.md'), '---\nmi_type: note\nmi_id: N-9400\n---\n처음\n');
      await writeFile(join(vault, 'MI/노트/링크글.md'), '---\nmi_type: note\nmi_id: N-9401\n---\n앞 [[가빠름]] 뒤\n\n끝\n');
      const row = nav(p).locator('[data-node="MI/노트/링크글.md"]').first();
      await expect(row).toBeVisible({ timeout: 20000 });
      await p.waitForTimeout(1500);
      await row.click();
      const link = main(p).locator('.mi-note .le a, .mi-note .le [data-link]').filter({ hasText: '가빠름' }).first();
      await link.waitFor();
      await p.waitForTimeout(800);
      await slowly(p, slow);
      await trace(p);
      const at = (await link.boundingBox())!, press = async () => { await p.keyboard.down('Control'); await p.mouse.click(at.x + at.width / 2, at.y + at.height / 2); await p.keyboard.up('Control'); };
      await press();
      await p.waitForTimeout(60);
      if (slow) await p.keyboard.type('q9zz', { delay: 30 });
      await press();
      await p.waitForTimeout(60);
      await p.keyboard.type('q0zz', { delay: 30 });
      await expect.poll(() => files(vault, 'q0zz'), { timeout: 20000 }).toEqual(['노트/가빠름.md ×1']);
      if (slow) expect(await files(vault, 'q9zz')).toEqual(['노트/가빠름.md ×1']);
      await expect(p.locator('.mi-first-input, .mi-first-recovery')).toHaveCount(0);
    }, 'light');
  });

for (const [slow, text, lines] of [[0, '- 하나\n둘', ['- 하나', '- 둘']], [150, '- 하나\n- 둘', ['- 하나', '- 둘']], [150, '# 제목\n본문', ['# 제목', '본문']], [150, '[] 할 일', ['- [ ] 할 일']], [150, '-5도 - 3', ['-5도 - 3']]] as const)
  test('새 노트가 뜨기 전에 친 줄 머리 표시도 목록이 된다 · ' + slow + ' · ' + text.replace('\n', ' / '), async ({}, info) => {
    test.setTimeout(120000);
    await desktop(info, async (p, vault) => {
      await p.waitForTimeout(1500);
      await slowly(p, slow);
      await p.evaluate(() => { void (window as any).app.commands.executeCommandById('mi-planner:new-note'); });
      await p.waitForTimeout(500);
      await p.keyboard.type('새로쓴글', { delay: 20 });
      await p.keyboard.press('Enter');
      await p.keyboard.type(text, { delay: 20 });
      await expect.poll(async () => (await readFile(join(vault, 'MI/노트/새로쓴글.md'), 'utf8').catch(() => '')).replace(/\r/g, '').split('\n---\n').pop()!.split('\n').filter(Boolean), { timeout: 40000 }).toEqual(lines);
    }, 'light');
  });

for (const [slow, gap] of [[0, 0], [150, 0], [150, 600], [500, 1500]] as const)
  test('새 노트의 본문을 치다가 Tab을 눌러도 뒤에 친 글까지 남는다 · ' + slow + ' · ' + gap, async ({}, info) => {
    test.setTimeout(120000);
    await desktop(info, async (p, vault) => {
      await p.waitForTimeout(1500);
      await slowly(p, slow);
      await p.evaluate(() => { void (window as any).app.commands.executeCommandById('mi-planner:new-note'); });
      await p.waitForTimeout(500);
      await p.keyboard.type('새로쓴글', { delay: 20 });
      await p.keyboard.press('Enter');
      await p.keyboard.type('q0zz', { delay: 20 });
      await p.waitForTimeout(gap);
      await p.keyboard.press('Tab');
      await p.keyboard.type('q1zz', { delay: 20 });
      await expect.poll(async () => (await readFile(join(vault, 'MI/노트/새로쓴글.md'), 'utf8').catch(() => '')).replace(/\r/g, '').split('\n---\n').pop()!.trim(), { timeout: 40000 }).toMatch(/^(- )?q0zzq1zz$/);
      await expect(p.locator('.mi-first-input, .mi-first-recovery')).toHaveCount(0);
    }, 'light');
  });

for (const slow of [0, 150])
  test('지금 열린 노트를 가리키는 링크를 Ctrl+클릭한 뒤에 친 글이 그 노트에 남는다 · ' + slow, async ({}, info) => {
    test.setTimeout(120000);
    await desktop(info, async (p, vault) => {
      await writeFile(join(vault, 'MI/노트/자기.md'), '---\nmi_type: note\nmi_id: N-9601\n---\n앞 [[자기]] 뒤\n끝\n');
      const row = nav(p).locator('[data-node="MI/노트/자기.md"]').first();
      await expect(row).toBeVisible({ timeout: 20000 });
      await p.waitForTimeout(1500);
      await row.click();
      const link = main(p).locator('.mi-note:visible .le [data-link]').first();
      await link.waitFor();
      await p.waitForTimeout(1500);
      await slowly(p, slow);
      await p.keyboard.press('Control+End');
      await p.keyboard.type('q0zz', { delay: 20 });
      await p.waitForTimeout(300);
      await link.click({ modifiers: ['Control'] });
      await p.keyboard.type('q1zz', { delay: 40 });
      await expect.poll(() => files(vault, 'q1zz'), { timeout: 20000 }).toEqual(['노트/자기.md ×1']);
      expect(await files(vault, 'q0zz')).toEqual(['노트/자기.md ×1']);
      await p.screenshot({ path: info.outputPath('self.png') });
    }, 'light');
  });

test('옛 인코딩 노트가 뜨는 중에 치고 떠난 글은 다시 켜면 새 노트로 남는다', async ({}, info) => {
  test.setTimeout(120000);
  await desktop(info, async (p, vault) => {
    // '처음 글'을 CP949로 적은 바이트다.
    await writeFile(join(vault, 'MI/노트/옛글.md'), Buffer.concat([Buffer.from('---\nmi_type: note\nmi_id: N-9410\n---\n'), Buffer.from('c3b3c0bd20b1db0a', 'hex')]));
    const before = await readFile(join(vault, 'MI/노트/옛글.md'));
    await writeFile(join(vault, 'MI/노트/쉼.md'), '---\nmi_type: note\nmi_id: N-9411\n---\n쉼\n');
    const row = (name: string) => nav(p).locator('[data-node="MI/노트/' + name + '.md"]').first();
    await expect(row('쉼')).toBeVisible({ timeout: 20000 });
    await p.waitForTimeout(1500);
    await slowly(p, 400);
    await row('옛글').click();
    await p.keyboard.type('q0zz', { delay: 30 });
    await row('쉼').click();
    await expect(p.locator('.mi-first-recovery')).toHaveValue('q0zz', { timeout: 20000 });
    expect(await files(vault, 'q0zz')).toEqual([]);
    await p.reload();
    await expect.poll(() => files(vault, 'q0zz'), { timeout: 30000 }).toEqual(['노트/옛글 (2).md ×1']);
    expect(await readFile(join(vault, 'MI/노트/옛글.md'))).toEqual(before);
  }, 'light');
});

for (const [slow, composing] of [[0, false], [0, true], [400, false], [400, true]] as const)
  test('새 노트 제목에서 Enter를 친 직후 Ctrl+K를 눌러도 찾기가 열리고 친 글이 남는다 · ' + slow + (composing ? ' · 조합 중' : ''), async ({}, info) => {
    test.setTimeout(120000);
    await desktop(info, async (p, vault) => {
      await p.waitForTimeout(1500);
      await slowly(p, slow);
      await trace(p);
      await p.evaluate(() => { void (window as any).app.commands.executeCommandById('mi-planner:new-note'); });
      await p.waitForTimeout(500);
      await p.keyboard.type('새로쓴글', { delay: 20 });
      await p.keyboard.press('Enter');
      const ime = await p.context().newCDPSession(p);
      const key = (more = {}) => ime.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Process', code: 'KeyG', windowsVirtualKeyCode: 229, ...more });
      for (const text of ['ㅎ', '하', '한']) { await key(); await ime.send('Input.imeSetComposition', { text, selectionStart: 1, selectionEnd: 1 }); await p.waitForTimeout(40); }
      // 조합 중에는 포커스가 옮겨지면서 음절이 끝난다.
      if (composing) await key({ code: 'KeyK', modifiers: 2 });
      else { await ime.send('Input.insertText', { text: '한' }); await p.keyboard.press('Control+k'); }
      const find = p.locator('.mi-palette input');
      await expect(find).toBeFocused({ timeout: 5000 });
      await p.keyboard.type('zq', { delay: 30 });
      await p.waitForTimeout(3000);
      await expect(find).toHaveValue('zq');
      await p.keyboard.press('Escape');
      await expect(find).toHaveCount(0);
      await p.waitForTimeout(500);
      await p.keyboard.type('q1zz', { delay: 30 });
      await expect.poll(async () => (await readFile(join(vault, 'MI/노트/새로쓴글.md'), 'utf8')).split('---').pop()!.trim(), { timeout: 20000 }).toBe('한q1zz');
      await expect(p.locator('.mi-first-input, .mi-first-recovery')).toHaveCount(0);
    }, 'light');
  });
