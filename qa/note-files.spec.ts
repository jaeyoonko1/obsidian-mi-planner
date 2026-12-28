import { mkdir, readFile, rename, rmdir, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { desktop, nav } from './auroraHarness';
import { expect, test } from './harness';

test('외부에서 추가·변경·삭제한 폴더와 파일, 격리 HTML 실행과 원본 보존', async ({}, info) => {
  await desktop(info, async (p, vault) => {
    const base = join(vault, 'MI/노트');
    const node = (path: string) => nav(p).locator('[data-node="MI/노트/' + path + '"]');
    async function expand(folder: string) {
      const row = node(folder);
      await expect(row).toBeVisible();
      if (await row.getAttribute('aria-expanded') === 'false') await row.locator('.tw').click();
      await expect(row).toHaveAttribute('aria-expanded', 'true');
    }
    const attempts: string[] = [];
    // Fail closed even if the document's own CSP regresses.
    await p.context().route('https://mi-qa.invalid/**', async route => {
      attempts.push(route.request().url());
      await route.abort();
    });
    const files = new Map([
      ['본문.md', Buffer.from('\uFEFF# 합성 기록\r\n앞뒤 공백  \r\n')],
      ['첨부.pdf', Buffer.from('%PDF-1.4\r\n%\x80\x81\x82\x83\r\n%%EOF\r\n', 'latin1')],
      ['실행.html', Buffer.from('\uFEFF<!doctype html>\r\n<meta charset="utf-8"><output></output>\r\n' +
        '<script>localStorage.setItem("mi-qa", "격리 성공");' +
        'document.querySelector("output").textContent=localStorage.getItem("mi-qa");' +
        'document.addEventListener("securitypolicyviolation", e => document.body.dataset.blocked=e.effectiveDirective);' +
        'fetch("https://mi-qa.invalid/probe").then(()=>document.body.dataset.request="sent",' +
        '()=>document.body.dataset.request="rejected");</script>\r\n')],
    ]);
    const folder = '합성 가져오기', renamed = '합성 변경';
    await mkdir(join(base, folder));
    await expect(node(folder)).toBeVisible();
    for (const [name, content] of files) await writeFile(join(base, folder, name), content);
    await expand(folder);
    for (const name of files.keys()) await expect(node(folder + '/' + name)).toBeVisible();

    await node(folder + '/실행.html').click();
    const outer = p.locator('iframe[data-html-file]:visible');
    await expect(outer).toHaveAttribute('sandbox', 'allow-scripts');
    const inner = outer.contentFrame().locator('iframe[title="HTML 본문"]');
    await expect(inner).toHaveAttribute('sandbox', 'allow-scripts');
    const body = inner.contentFrame().locator('body');
    await expect(body.locator('output')).toHaveText('격리 성공');
    await expect(body).toHaveAttribute('data-request', 'rejected');
    await expect(body).toHaveAttribute('data-blocked', 'connect-src');
    expect(attempts).toEqual([]);
    await nav(p).locator('[data-nav=today]').click();
    await expect(outer).toBeHidden();

    for (const [name, content] of files) {
      expect(await readFile(join(base, folder, name))).toEqual(content);
      await rename(join(base, folder, name), join(base, folder, '새 ' + name));
      await expect(node(folder + '/새 ' + name)).toBeVisible();
      await expect(node(folder + '/' + name)).toHaveCount(0);
    }
    await rename(join(base, folder), join(base, renamed));
    await expand(renamed);
    await expect(node(folder)).toHaveCount(0);
    for (const [name, content] of files) {
      const path = renamed + '/새 ' + name;
      await expect(node(path)).toBeVisible();
      expect(await readFile(join(base, path))).toEqual(content);
      await unlink(join(base, path));
      await expect(node(path)).toHaveCount(0);
      await expect(node(renamed)).toBeVisible();
    }
    await rmdir(join(base, renamed));
    await expect(node(renamed)).toHaveCount(0);
    expect(attempts).toEqual([]);
  });
});
