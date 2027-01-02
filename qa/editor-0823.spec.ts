import { join } from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import { desktop, note, openNote } from './auroraHarness';
import { expect, test } from './harness';

for (const theme of ['light','dark'] as const) test('Editor · formula line, address and icon link keep every letter · '+theme,async({},info)=>{
  await desktop(info,async(p,vault)=>{
    const file=join(vault,note);
    const header=(await readFile(file,'utf8')).match(/^---[\s\S]*?\n---\n/)![0];
    const text=async()=>(await readFile(file,'utf8')).slice(header.length);
    await writeFile(file,header+'$a+b$ 첫 줄\n참고 https://example.com/_next_/?a==b==c\n[설명](https://example.com/a "풍선말") 뒤\n끝 $a+b$\n');
    await openNote(p);
    const le=p.locator('.le:visible').filter({hasText:'참고'});
    // 열면 커서가 글 끝에 있다. 커서가 닿은 수식은 원문으로 보이고, 다른 줄로 가면 다시 수식으로 보인다.
    await expect(le.locator('.mi-math-preview')).toHaveCount(1,{timeout:20000});
    await le.locator('.le-t').filter({hasText:'참고'}).click();
    await expect(le.locator('.mi-math-preview')).toHaveCount(2);
    await p.keyboard.press('End');
    await p.keyboard.press('Enter');
    await expect.poll(text).toContain('참고 https://example.com/_next_/?a==b==c\n');
    await p.keyboard.type('https://example.com/a에서 ');
    await expect.poll(text).toContain('[https://example.com/a](https://example.com/a)에서');
    await p.keyboard.press('Control+End');
    await p.keyboard.type(' hello');
    await expect.poll(text).toContain('끝 $a+b$ hello');
    await p.keyboard.press('Control+Home');
    await p.keyboard.type('hi ');
    await expect.poll(text).toContain('hi $a+b$ 첫 줄');
    for (const words of ['🔗','설명']) {
      await le.locator('.md-link').filter({hasText:words==='🔗'?'설명':'🔗'}).click({button:'right'});
      await p.locator('.menu.mi-overlay').getByText('아이콘으로 표시').click();
      await expect(le.locator('.md-link').filter({hasText:words})).toBeVisible();
      if (words==='🔗') await p.screenshot({path:info.outputPath('icon-link.png')});
    }
    await expect.poll(text).toContain('[설명](https://example.com/a "풍선말") 뒤');
    await p.screenshot({path:info.outputPath('editor.png')});
  },theme);
});
