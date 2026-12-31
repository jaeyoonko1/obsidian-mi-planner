import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { desktop, main, note, openNote } from './auroraHarness';
import { expect, test } from './harness';

// One :has() rule that matches the note's rows makes every letter restyle the whole note.
test('긴 노트에서 한 글자는 그 줄 둘레의 모양만 다시 계산한다', async ({}, info) => {
  await desktop(info, async (p, vault) => {
    await p.locator('[data-nav=today]').first().click();
    const path = join(vault, note);
    const header = (await readFile(path, 'utf8')).match(/^---\r?\n[\s\S]*?\r?\n---\r?\n/)![0];
    await writeFile(path, header + Array.from({ length: 600 }, (_, i) => i % 4 ? '- line ' + i : 'text ' + i).join('\n') + '\n');
    await openNote(p);
    const lines = main(p).locator('[data-editor-host] .le-l');
    await expect(lines).toHaveCount(600);
    await lines.nth(299).locator('.le-t').click();
    await p.keyboard.press('End');
    await p.keyboard.type('warm');
    await p.waitForTimeout(3000);
    const browser = p.context().browser()!;
    await browser.startTracing(p, { categories: ['devtools.timeline', 'blink'] });
    await p.keyboard.type('abcdefghij', { delay: 120 });
    const trace = JSON.parse((await browser.stopTracing()).toString()) as { traceEvents: { name: string; dur?: number; args: { elementCount?: number } }[] };
    const styles = trace.traceEvents.filter(event => event.name === 'UpdateLayoutTree' && event.args.elementCount !== undefined);
    const restyled = styles.reduce((sum, event) => sum + event.args.elementCount!, 0) / 10;
    const ms = styles.reduce((sum, event) => sum + (event.dur ?? 0), 0) / 10000;
    console.log(JSON.stringify({ restyled, ms, events: styles.length }));
    expect(styles.length).toBeGreaterThan(9);
    expect(restyled).toBeLessThan(40);
  }, 'light');
});
