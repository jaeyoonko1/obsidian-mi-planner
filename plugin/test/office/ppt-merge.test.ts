import assert from 'node:assert/strict';
import type { Page } from '@playwright/test';

export async function pptMergeCases(page: Page, check: (name: string, run: () => Promise<void>) => Promise<unknown>) {
  const slide = page.locator('.pptx-canvas .pptx-slide');
  const thumbs = page.locator('.pptx-thumb');
  const shapes = slide.locator('[data-selectable]');
  const key = (key: string) => page.keyboard.press(key);

  await check('WP-72 · 셀 서식과 Tab 뒤 입력을 역순으로 취소한다', async () => {
    await thumbs.nth(3).click();
    const cells = () => page.evaluate(() => Array.from(window.officeView.context().slide.shapes
      .find(s => s.kind === 'table').source.querySelectorAll('tc'), cell => cell.outerHTML));
    const before = await cells();
    await slide.locator('td').first().click();
    await key('Control+a');
    await key('Control+b');
    const bold = await cells();
    assert.notEqual(bold[0], before[0]);
    assert.deepEqual(bold.slice(1), before.slice(1));
    await key('Tab');
    const next = slide.locator('td').nth(1).locator('[contenteditable=true]');
    assert.equal(await next.count(), 1);
    const original = await next.textContent();
    await page.keyboard.insertText('next');
    assert.equal(await next.textContent(), 'next');
    await key('Control+z');
    assert.equal(await next.textContent(), original);
    assert.deepEqual(await cells(), bold);
    await key('Control+z');
    assert.deepEqual(await cells(), before);
  });

  await check('WP-72 · Ctrl+=는 선택한 한 글자만 아래 첨자로 바꾼다', async () => {
    const title = slide.locator('[data-editable="1"]').first();
    await title.dblclick();
    await key('Control+Home');
    await key('ArrowRight');
    await key('Shift+ArrowRight');
    await key('Control+=');
    const scripts = () => page.evaluate(() => window.officeView.context().slide.shapes
      .flatMap(s => s.text?.paragraphs.flatMap(p => p.runs.filter(r => r.baseline).map(r => [r.text, r.baseline])) ?? []));
    assert.deepEqual(await scripts(), [['b', -25]]);
    await page.locator('.pptx-ribbon-tab').filter({hasText:'홈'}).click();
    await page.locator('.pptx-ribbon-btn:has([data-icon=subscript])').click();
    assert.deepEqual(await scripts(), []);
  });

  await check('WP-72 · Ctrl+D와 Delete가 축소판과 도형의 포커스를 따른다', async () => {
    await thumbs.first().click();
    await thumbs.nth(1).click({modifiers:['Shift']});
    await key('Control+d');
    assert.equal(await thumbs.count(), 7);
    await key('Delete');
    assert.equal(await thumbs.count(), 5);
    await thumbs.first().click();
    await key('Tab');
    const n = await shapes.count();
    await key('Control+d');
    assert.equal(await shapes.count(), n + 1);
    await key('Delete');
    assert.equal(await shapes.count(), n);
    assert.equal(await thumbs.count(), 5);
    await key('Tab');
    await thumbs.first().focus();
    await key('Control+d');
    assert.equal(await thumbs.count(), 6);
    await key('Delete');
    assert.equal(await thumbs.count(), 5);
  });

  await check('WP-72 · 그린 텍스트 상자와 첫 입력은 한 번에 취소하고 복원한다', async () => {
    const n = await shapes.count();
    await page.locator('.pptx-ribbon-tab').filter({hasText:'삽입'}).click();
    await page.getByRole('button', {name:'텍스트 상자 삽입',exact:true}).click();
    const rect = (await slide.boundingBox())!;
    await page.mouse.move(rect.x + 60, rect.y + 60);
    await page.mouse.down();
    await page.mouse.move(rect.x + 240, rect.y + 120, {steps:4});
    await page.mouse.up();
    await page.keyboard.type('Draft');
    assert.equal(await slide.locator('[contenteditable=true]').textContent(), 'Draft');
    await key('Control+z');
    assert.equal(await shapes.count(), n);
    await key('Control+y');
    assert.equal(await shapes.count(), n + 1);
    assert.equal(await shapes.last().textContent(), 'Draft');
  });
}
