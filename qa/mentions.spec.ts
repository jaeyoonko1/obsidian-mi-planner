import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { frontmatter, repo } from '../tools/vault-fixtures.mjs';
import { closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from './harness';

const shots = join(repo, 'qa/screens/WP-69');
for (const theme of ['dark', 'light']) test('WP69 이 노트를 언급한 곳 · ' + theme, async ({}, info) => {
  test.setTimeout(180_000);
  let vault = '';
  const target = 'MI/노트/측정 조건.md';
  const note = (id: string, body: string) => frontmatter({ mi_type: 'note', mi_id: id }, body);
  const write = (path: string, text: string) => writeFile(join(vault, path), text);
  await withIsolatedVault('MI-Mentions', info, async root => {
    vault = root;
    await copyBuiltPlugin(root);
    for (const folder of ['MI/노트', 'MI/이슈', 'MI/일지/2026', '자료']) await mkdir(join(root, folder), { recursive: true });
    await write('.obsidian/community-plugins.json', '["mi-planner"]');
    await write('.obsidian/app.json', '{"alwaysUpdateLinks":true}');
    await write('.obsidian/appearance.json', JSON.stringify({ theme: theme === 'light' ? 'moonstone' : 'obsidian' }));
    await write('.obsidian/plugins/mi-planner/data.json', JSON.stringify({ name: '합성', firstRunDone: true, updateCheck: false }));
    await write(target, note('N-7200', '## 결과\n\n- 첫 문장\n- 둘째 문장'));
    await write('MI/노트/혼자 있는 글.md', note('N-7201', '연결 없음'));
    await write('MI/노트/검증 기록.md', note('N-7202', Array.from({ length: 60 }, (_, i) => '- 줄 ' + i).join('\n') + '\n- 새 값은 **[[측정 조건]]**의 표를 기준으로 잡았다.\n- 다시 [[N-7200]]'));
    await write('자료/일반 글.md', '일반 글에서 [[측정 조건|기준 표]]를 본다. 이 문장은 창이 좁을 때 끝이 줄어드는지 보려고 일부러 아주 길게 썼다. 이어지는 문장도 있다.\n');
    await write('MI/이슈/T-7201.md', frontmatter({ mi_type: 'issue', mi_id: 'T-7201', title: '초안 검토', level: 'issue', status: 'todo', priority: 'normal' }, '완료 조건: [[측정 조건]]과 값이 같을 것'));
    await write('MI/일지/2026/2026-12-14.md', frontmatter({ mi_type: 'journal', mi_id: 'jr/2026-12-14' }, '- 오후에 [[측정 조건]] 2차 측정'));
  }, async p => {
    await p.setViewportSize({ width: 1440, height: 900 });
    await p.getByRole('button', { name: /작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/ }).click();
    await closeTrustSettings(p);
    await mkdir(shots, { recursive: true });
    const nav = p.locator('[data-type=mi-nav]:visible');
    const row = (path: string) => nav.locator('[data-node="' + path + '"]');
    const view = p.locator('[data-type=mi-note]:visible');
    const box = view.locator('.mi-mentions'), head = box.locator('.mn-head'), rows = box.locator('.mn-row');
    const shot = (name: string) => p.screenshot({ path: join(shots, theme + '-' + name + '.png'), animations: 'disabled' });

    await row('MI/노트/혼자 있는 글.md').click();
    await expect(view.locator('.le-t').first()).toContainText('연결 없음');
    await expect(box).toBeHidden();
    await row(target).click();
    await expect(head).toHaveText(/이 노트를 언급한 곳4노트 2 · 일지 1 · 이슈 1/);
    await expect(rows).toHaveCount(0);
    const left = await view.locator('.le-l').first().evaluate(el => el.getBoundingClientRect().left);
    expect(Math.abs((await box.boundingBox())!.x - left)).toBeLessThanOrEqual(1);
    const low = () => box.evaluate(el => el.closest('.pscroll')!.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom);
    expect(Math.abs(await low())).toBeLessThanOrEqual(1);
    await expect(head.locator('small')).toBeHidden();
    await shot('closed');
    await head.hover();
    await expect(head.locator('small')).toBeVisible();
    await head.click();
    await expect(rows).toHaveCount(4);
    const at = (path: string) => box.locator('[data-path="' + path + '"]');
    await expect(at('MI/노트/검증 기록.md')).toContainText('새 값은 측정 조건의 표를 기준으로 잡았다.외 1줄오늘');
    await expect(at('자료/일반 글.md').locator('em')).toHaveText('기준 표');
    await expect(at('MI/이슈/T-7201.md')).toContainText('초안 검토');
    await expect(rows.last()).toContainText('12월 14일 일지');
    await shot('open');

    for (const [name, width, height] of [['narrow', 640, 800], ['fhd', 1920, 1080], ['4k', 3840, 2160]] as const) {
      await p.setViewportSize({ width, height });
      await p.waitForTimeout(400);
      expect(await box.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      const line = rows.first();
      expect(await line.evaluate(el => [...el.children].every(child => child.getBoundingClientRect().right <= el.getBoundingClientRect().right + 1))).toBe(true);
      await box.scrollIntoViewIfNeeded();
      await shot(name);
    }
    await p.setViewportSize({ width: 1440, height: 900 });
    // Obsidian folds the side pane in a narrow window and leaves it folded.
    await p.evaluate(() => (window.app as any).workspace.leftSplit.expand());
    p.setDefaultTimeout(8000);

    // A file written by another program appears without reopening the note, and the text being typed stays.
    await view.locator('.le-t').last().click();
    await p.keyboard.press('End');
    await p.keyboard.insertText(' 입력');
    await write('자료/새 글.md', '밖에서 쓴 [[측정 조건]] 글\n');
    await expect(head.locator('b')).toHaveText('5');
    await expect(rows).toHaveCount(5);
    await expect(view.locator('.le-t').last()).toContainText('입력');
    await expect.poll(() => readFile(join(vault, target), 'utf8')).toContain('둘째 문장 입력');
    expect(await readFile(join(vault, target), 'utf8')).not.toContain('언급한 곳');

    // Renaming mounts the editor again and Obsidian rewrites the links.
    const title = view.locator('[data-note-title]');
    await title.fill('바뀐 이름');
    await title.press('Enter');
    await expect.poll(() => readFile(join(vault, '자료/새 글.md'), 'utf8')).toContain('[[바뀐 이름]]');
    await expect(head.locator('b')).toHaveText('5');

    await at('MI/노트/검증 기록.md').click();
    const found = view.locator('.le-t').filter({ hasText: '새 값은' });
    await expect(view.locator('[data-note-title]')).toHaveValue('검증 기록');
    await expect(found).toBeInViewport();
    await row('MI/노트/바뀐 이름.md').click();
    await expect(head).toHaveAttribute('aria-expanded', 'true');
    await at('MI/이슈/T-7201.md').click();
    await expect(view.locator('[data-note-title]')).toHaveValue('초안 검토');
    await expect(view.locator('.mi-mentions')).toHaveCount(0);
    await row('MI/노트/바뀐 이름.md').click();
    await rows.last().click();
    await expect(p.locator('.mi-jr:visible .le-t').filter({ hasText: '2차 측정' }).first()).toBeInViewport();
    await row('MI/노트/바뀐 이름.md').click();
    await head.focus();
    await p.keyboard.press('Enter');
    await expect(rows).toHaveCount(0);
  });
});
