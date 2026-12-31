import { readFile, rename, writeFile } from 'node:fs/promises';
import type { Page } from '../plugin/node_modules/@playwright/test/index.js';
import { openZip, writeZip } from '../plugin/src/office/ooxml/zip';
import { join } from 'node:path';
import { repo } from '../tools/vault-fixtures.mjs';
import { desktop, main, nav, note, openNote, setup, tick } from './auroraHarness';
import { openJournal, closeTrustSettings, openInspectorDock, expect, test, withIsolatedVault } from './harness';

// Set MI_README_SCREENSHOTS=1 to refresh tracked images during release preparation.
test.skip(process.env.MI_README_SCREENSHOTS !== '1', 'Release screenshots only');

function captureFor(p: Page) {
  return async (name: string) => {
    const tabStrip = p.locator('.mod-root .workspace-tab-header-container:visible').first();
    const parking = await tabStrip.evaluate(strip => {
      const rect = strip.getBoundingClientRect();
      const y = Math.floor(rect.top + rect.height / 2);
      for (let x = Math.floor(rect.right) - 8; x > rect.left; x -= 8) {
        const hit = document.elementFromPoint(x, y);
        if (hit === strip || hit?.matches('.workspace-tab-header-container-inner, .workspace-tab-header-spacer')) {
          return { x, y };
        }
      }
      throw new Error('No empty space in the tab strip');
    });
    await p.mouse.move(parking.x, parking.y);
    await p.waitForTimeout(400);
    const popups = p.locator('.notice:visible, .tooltip:visible, [role=tooltip]:visible');
    await expect(popups).toHaveCount(0, { timeout: 15_000 });
    await tick(p);
    await p.screenshot({
      path: join(repo, 'design/screens', name + '.png'),
      animations: 'disabled', scale: 'css',
    });
    // Obsidian can raise its indexing notice between the check and the shot.
    expect(await popups.count()).toBe(0);
  };
}

for (const theme of ['dark', 'light']) {
  test('README screenshots · ' + theme, async ({}, info) => {
    await desktop(info, async p => {
      const capture = captureFor(p);
      const sidebar = nav(p);
      const product = sidebar.locator('[data-toggle]').filter({ hasText: 'DEMO-HBM12' });
      if (await product.getAttribute('aria-expanded') === 'false') await product.click();
      await expect(sidebar.getByText('R12A', { exact: true })).toBeVisible();
      if (theme === 'light') {
        await capture('05-오늘-라이트');

        await openJournal(p, 'month');
        await main(p).locator('[data-axis]').click();
        await p.waitForTimeout(600);
        await main(p).locator('.mi-jr .c[data-day="2026-12-15"]').click({ position: { x: 90, y: 14 } });
        await expect(main(p).locator('[data-day-panel]')).toBeVisible();
        await capture('11-월간세로-라이트');
        await p.keyboard.press('Escape');

        await sidebar.locator('[data-nav=issues]').click();
        const search = main(p).locator('.mi-issues');
        await expect(search.locator('tr[data-issue]').first()).toBeVisible();
        await search.getByRole('button', { name: '고급', exact: true }).click();
        const query = search.getByRole('textbox', { name: '고급 조건식' });
        await query.fill('status IN (todo, doing) AND due >= startOfWeek() ORDER BY due ASC');
        await search.getByRole('button', { name: '적용', exact: true }).click();
        await expect(search.locator('tr[data-issue]').first()).toBeVisible();
        await p.evaluate(() => {
          const { leftSplit, rightSplit } = window.app!.workspace;
          leftSplit.collapse();
          rightSplit.collapse();
          // Fit all issue columns at the same 1440×900 capture size.
          const { webFrame } = window.require('electron') as unknown as {
            webFrame: { setZoomFactor(factor: number): void };
          };
          webFrame.setZoomFactor(0.9);
        });
        await expect.poll(() => search.locator('.mi-issues-scroll').evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
        await capture('09-이슈검색-라이트');
        return;
      }
      await openJournal(p, 'week');
      await expect(main(p).locator('.jr-day[data-day="2026-12-15"]')).toBeVisible();
      await capture('07-주간-다크');

      await openJournal(p, 'month');
      await capture('10-월간가로-다크');

      await sidebar.locator('[data-nav=structure]').click();
      for (const issue of ['T-0506', 'T-0507']) {
        await main(p).locator(`[data-issue="${issue}"] button[aria-expanded="true"]`).click();
      }
      await main(p).locator('.str[data-issue="T-0509"] .lvi').click();
      await expect(main(p).locator('.str.sel[data-issue="T-0509"]')).toBeVisible();
      await capture('02-구조-다크');

      await openNote(p);
      await p.evaluate(() => window.app!.workspace.rightSplit.collapse());
      await sidebar.locator('[data-nav=today]').scrollIntoViewIfNeeded();
      await capture('04-노트-다크');

      await openInspectorDock(p);
      await sidebar.getByText('R12A', { exact: true }).click();
      await main(p).locator('.grr[data-step="S-28JT97"] .c-name').click();
      await expect(p.locator('.mi-native-inspector:visible')).toContainText('300010');
      await sidebar.locator('[data-nav=today]').scrollIntoViewIfNeeded();
      await capture('03-제품Plan-다크');

      await sidebar.locator('[data-nav=kanban]').click();
      await expect(main(p).locator('.mi-kanban [data-kb-card]').first()).toBeVisible();
      await p.evaluate(() => window.app!.workspace.rightSplit.collapse());
      await capture('08-칸반-다크');
    }, theme, 'compact');
  });
}

test('README PowerPoint · light', async ({}, info) => {
  const file = 'MI/노트/DEMO 주간 회의.md';
  const zip = openZip(await readFile(join(repo, 'plugin/test/fixtures/office/basic.pptx')));
  const xml = (path: string) => new TextDecoder().decode(zip.read(path)!);
  const changes = new Map<string, Uint8Array | null>();
  const put = (path: string, value: string) => changes.set(path, new TextEncoder().encode(value));
  // The fixture uses a 960 × 540 pt canvas.
  const emu = (pt: number) => pt * 12700;
  function box(id: number, label: string, x: number, y: number, w: number, h: number,
    size: number, color: string, fill: string, geometry = 'rect') {
    return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="DEMO ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
      <p:spPr><a:xfrm><a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${emu(w)}" cy="${emu(h)}"/></a:xfrm>
      <a:prstGeom prst="${geometry}"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="${fill}"/></a:solidFill>
      <a:ln><a:noFill/></a:ln></p:spPr><p:txBody><a:bodyPr anchor="ctr"/><a:lstStyle/>
      <a:p><a:pPr algn="ctr"/><a:r><a:rPr lang="ko-KR" sz="${size * 100}" b="1">
      <a:solidFill><a:srgbClr val="${color}"/></a:solidFill></a:rPr><a:t>${label}</a:t></a:r></a:p></p:txBody></p:sp>`;
  }
  const navy = '173453', teal = '087E83', white = 'FFFFFF';
  const pages = [
    ['주간 진행 보고', '계획  24건', '완료  18건', '진행 중  6건'],
    ['검토 절차', '접수', '확인', '공유'],
    ['진행 현황'],
    ['다음 주 일정', '월  자료 취합', '수  결과 검토', '금  최종 공유'],
  ];
  const table = xml('ppt/slides/slide4.xml').match(/<p:graphicFrame>[^]*?<\/p:graphicFrame>/)![0];
  const rows = [['구분','계획','완료','진행 중'],['검토','12','10','2'],['자료','12','8','4'],['합계','24','18','6']];
  for (const [i, [title, ...labels]] of pages.entries()) {
    const header = box(10, 'DEMO     /     WEEK  51', 0, 0, 960, 78, 22, white, teal);
    const heading = box(11, title, 0, 110, 960, 120, 54, navy, white);
    const content = i === 2
      ? table.replace(/<a:t>(\d)-(\d)<\/a:t>/g, (_, r, c) => `<a:t>${rows[r-1][c-1]}</a:t>`)
        .replace(/<a:off [^>]+\/>/, `<a:off x="${emu(180)}" y="${emu(250)}"/>`)
      : labels.map((label, j) => box(20+j, label, 50+j*294, 268, 272, 134, 29,
        j === 1 ? white : navy, j === 1 ? teal : 'E4F3F4', i === 1 ? 'chevron' : 'roundRect')).join('');
    const base = xml('ppt/slides/slide1.xml').split('</p:grpSpPr>')[0];
    put(`ppt/slides/slide${i+1}.xml`, base + '</p:grpSpPr>' + header + heading + content + '</p:spTree></p:cSld></p:sld>');
    changes.set(`ppt/slides/_rels/slide${i+1}.xml.rels`, zip.read('ppt/slides/_rels/slide1.xml.rels')!);
  }
  // Remove the fixture's unused fifth slide and its package references.
  put('ppt/presentation.xml', xml('ppt/presentation.xml').replace(/<p:sldId id="260"[^>]*\/>/, ''));
  const rels = 'ppt/_rels/presentation.xml.rels';
  put(rels, xml(rels).replace(/<Relationship [^>]*Target="slides\/slide5.xml"[^>]*\/>/, ''));
  const types = '[Content_Types].xml';
  put(types, xml(types).replace(/<Override PartName="\/ppt\/slides\/slide5.xml"[^>]*\/>/, ''));
  changes.set('ppt/slides/slide5.xml', null);
  changes.set('ppt/slides/_rels/slide5.xml.rels', null);
  changes.set('ppt/media/image1.png', null);
  changes.set('ppt/media/image2.png', null);

  await withIsolatedVault('MI-DEMO', info, async vault => {
    await setup(vault, 'light', 'compact');
    await rename(join(vault, note), join(vault, file));
    const header = (await readFile(join(vault, file), 'utf8')).split('---')[1];
    await writeFile(join(vault, file), `---${header}---
## 이번 주 요약
계획한 24건 중 18건을 마쳤습니다. 남은 6건은 다음 주에 검토합니다.

![[주간 보고.pptx]]

## 다음 회의 준비
- [x] 주간 보고 초안 공유
- [ ] 검토 의견 취합
- [ ] 다음 주 일정 확정
`);
    await writeFile(join(vault, '주간 보고.pptx'), writeZip(zip, changes));
  }, async p => {
    await p.setViewportSize({ width: 1440, height: 900 });
    await p.clock.setFixedTime(new Date('2026-12-15T09:10:00+09:00'));
    await p.getByRole('button', { name: /작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/ }).click();
    await expect(nav(p).locator('[data-nav=today]')).toBeAttached({ timeout: 30_000 });
    await closeTrustSettings(p);
    await expect(main(p).locator('.jr-days:not(.mi-ghost) .jr-day.selected .jr-editor:visible .le').first()).toBeVisible();
    await p.evaluate(async file => {
      const { workspace, vault } = window.app!;
      workspace.leftSplit.collapse();
      workspace.rightSplit.collapse();
      await workspace.getLeaf('tab').setViewState({ type: 'mi-note', active: true, state: { file, ref: 'N-0001' } });
      await workspace.getLeaf('split', 'vertical').openFile(vault.getFileByPath('주간 보고.pptx')!, { active: true });
    }, file);
    await expect(p.locator('[data-type=mi-note] [data-office-embed] canvas[data-slide-index="1"]')).toBeVisible();
    await expect(p.locator('.pptx-canvas .pptx-slide')).toContainText('주간 진행 보고');
    await captureFor(p)('12-PPT-라이트');
  });
});
