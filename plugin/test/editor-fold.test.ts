// 접은 상태의 편집 시험. 0.8.22(565bcdd0)에서 "대조"를 뺀 모든 시험이 실패한다.
// editor-bughunt-helper.ts 와 함께 plugin/test/ 에 넣고 npm test 로 실행한다. 모든 글은 지어낸 것이다.
import assert from 'node:assert/strict';
import { fold, JOURNAL, NOTE, foldScenario as scenario, type Editor } from './editor-bughunt-helper';

const LIST = '맨 윗줄\n- 부모\n  - 숨은 하나\n  - 숨은 둘\n- 다음 줄\n끝 줄\n';
const HEAD = '맨 윗줄\n# 부모\n숨은 하나\n숨은 둘\n# 다음 줄\n끝 줄\n';
const TASK = '- 맨 윗줄\n- [!] 부모 [[T-0513]]\n  - 숨은 하나\n  - 숨은 둘\n- 다음 줄\n- 끝 줄\n';

// 커서가 있던 줄에 글이 들어가고, 다른 줄은 그대로이며, 보이던 줄은 계속 보여야 한다.
async function check(e: Editor, seen: string[]) {
  await e.p.waitForTimeout(30);
  await e.p.keyboard.type('XYZ');
  const file = await e.p.evaluate(() => (window as any).t.text() as string);
  const shown = await e.seen();
  assert.match(file, /^(?:- )?맨 윗줄$/m, '맨 윗줄은 그대로여야 한다');
  assert.match(file, /XYZ/, '친 글이 모두 남아야 한다');
  assert.match(shown, /XYZ/, '친 글이 보여야 한다');
  for (const line of ['숨은 하나', '숨은 둘']) assert.ok(file.includes(line), '접힌 글이 남아야 한다: ' + line);
  for (const line of seen) assert.ok(shown.includes(line), '보이던 줄이 계속 보여야 한다: ' + line);
}
function folded(name: string, body: string, act: (e: Editor) => Promise<void>, seen = ['다음 줄', '끝 줄'], path = NOTE) {
  scenario('접힘 ' + name, path, body, async e => { await fold(e, '부모'); await act(e); await check(e, seen); });
}
const press = (row: string, at: string, ...keys: string[]) => async (e: Editor) => { await e.row(row, at); await e.keys(...keys); };

folded('대조: 접힌 줄 끝에 치기 (지금도 통과해야 한다)', LIST, press('부모', 'End'));
folded('대조: 접힌 줄 끝에서 Enter (지금도 통과해야 한다)', LIST, press('부모', 'End', 'Enter'));

// 가. 커서 줄이 접힌 부분으로 들어간다
folded('가: 목록 아래 줄에서 Tab', LIST, press('다음', 'End', 'Tab'));
folded('가: 목록 아래 글에서 백스페이스', LIST.replace('- 다음', '다음'), press('다음', 'Home', 'Backspace'));
folded('가: 일지 이슈 아래 줄에서 Tab', TASK, press('다음', 'End', 'Tab'), undefined, JOURNAL);
folded('가: 다음 제목 맨 앞에서 Enter', HEAD, press('다음', 'Home', 'Enter'));
for (const key of ['Backspace', 'Control+1', 'Control+.', 'Control+Alt+2', 'Control+Alt+0'])
  folded('가: 다음 제목 맨 앞에서 ' + key, HEAD, press('다음', 'Home', key));
folded('가: 제목 끝에 목록 붙이기', HEAD, async e => { await e.row('부모', 'End'); await e.paste('- 붙인 하나\n- 붙인 둘'); });
folded('가: 제목 끝에 두 줄 붙이기', HEAD, async e => { await e.row('부모', 'End'); await e.paste('붙인 하나\n붙인 둘'); });
folded('가: 바깥 변경으로 커서 줄이 접힌 안에 들어감', LIST, async e => {
  await e.row('다음', 'End');
  await e.p.evaluate(() => { const t = (window as any).t; t.outside(t.file().replace('- 다음 줄', '  - 다음 줄')); });
  await e.p.waitForTimeout(200);
});
scenario('접힘 가: 안에서 친 뒤 접고 되돌리기', NOTE, LIST, async e => {
  await e.row('숨은 둘', 'End'); await e.p.keyboard.type('abc');
  await fold(e, '부모'); await e.keys('Control+z');
  await e.p.waitForTimeout(100);
  await e.p.keyboard.type('XYZ');
  const file = await e.p.evaluate(() => (window as any).t.text() as string);
  assert.match(file, /^맨 윗줄$/m); assert.match(file, /숨은 둘XYZ/);
});

folded('가: 단을 나눈 노트에서 Tab', '왼쪽 위\n<!-- column -->\n' + LIST, press('다음', 'End', 'Tab'));
folded('가: 접은 뒤 Tab을 되돌리고 다시 실행', LIST, press('다음', 'End', 'Tab', 'Control+z', 'Control+Shift+z'));

// 나. 안 보이는 글이 알림 없이 지워진다.
// 정한 규칙: 고른 범위에 접힌 글이 있으면 첫 조작은 펼치기만 한다. 그래서 조작을 한 번만 하고 본다.
function crossing(name: string, body: string, act: (e: Editor) => Promise<void>, path = NOTE) {
  scenario('접힘 나: ' + name, path, body, async e => {
    await fold(e, '부모'); await act(e); await e.p.waitForTimeout(50);
    const file = await e.p.evaluate(() => (window as any).t.text() as string), shown = await e.seen();
    for (const line of ['부모', '숨은 하나', '숨은 둘', '다음 줄']) {
      assert.ok(file.includes(line), '글이 남아야 한다: ' + line);
      assert.ok(shown.includes(line), '펼쳐서 보여야 한다: ' + line);
    }
  });
}
for (const key of ['X', 'Enter', 'Backspace', 'Delete', 'Control+x']) {
  crossing('접힌 줄 끝에서 줄바꿈만 고르고 ' + key, LIST, press('부모', 'End', 'Shift+ArrowRight', key));
  crossing('접힌 줄부터 다음 줄 앞까지 고르고 ' + key, LIST, press('부모', 'Home', 'Shift+ArrowDown', key));
}
crossing('접힌 제목부터 다음 줄 앞까지 고르고 Backspace', HEAD, press('부모', 'Home', 'Shift+ArrowDown', 'Backspace'));
crossing('접힌 줄부터 다음 줄 앞까지 고르고 붙이기', LIST, async e => { await e.row('부모', 'Home'); await e.keys('Shift+ArrowDown'); await e.paste('붙임'); });
crossing('접힌 상자(콜아웃) 끝에서 줄바꿈만 고르고 X', '맨 윗줄\n> [!note]+ 부모\n> 숨은 하나\n> 숨은 둘\n다음 줄\n끝 줄\n', press('부모', 'End', 'Shift+ArrowRight', 'X'));
crossing('일지 이슈 줄 끝에서 줄바꿈만 고르고 X', TASK, press('부모', 'End', 'Shift+ArrowRight', 'X'), JOURNAL);

// 다. 접힘이 넓어져 보이던 줄이 숨는다
folded('다: 접힌 목록을 제목으로 바꾸기', LIST, press('부모', 'End', 'Control+Alt+1'));
folded('다: 안쪽 목록의 접힌 줄에서 Shift+Tab', '맨 윗줄\n- 바깥\n  - 부모\n    - 숨은 하나\n    - 숨은 둘\n  - 다음 줄\n- 끝 줄\n',
  press('부모', 'End', 'Shift+Tab'));

// 라. 접힌 제목이 안의 글을 두고 혼자 움직인다
for (const [name, row, key, expected] of [
  ['접힌 제목에서 Alt+위', '부모', 'Alt+ArrowUp', '# 부모\n숨은 하나\n숨은 둘\n맨 윗줄'],
  ['접힌 제목에서 Alt+아래', '부모', 'Alt+ArrowDown', '# 부모\n숨은 하나\n숨은 둘'],
] as const) scenario('접힘 라: ' + name, NOTE, HEAD, async e => {
  await fold(e, '부모'); await e.row(row, 'End'); await e.keys(key);
  // 옮긴 자리는 정하기 나름이다. 제목과 안의 글이 붙어 있는지만 본다.
  assert.ok((await e.p.evaluate(() => (window as any).t.text() as string)).includes(expected.split('\n').slice(0, 3).join('\n')));
  assert.match(await e.seen(), /맨 윗줄/);
});
scenario('접힘 라: 윗줄을 Alt+아래로 옮겨도 그 줄이 보인다', NOTE, HEAD, async e => {
  await fold(e, '부모'); await e.row('맨 윗줄', 'End'); await e.keys('Alt+ArrowDown');
  assert.match(await e.seen(), /맨 윗줄/);
});

// 마. 옮긴 뒤 커서가 없어진다
// 펼치기만 하면 고른 것이 남으므로 End로 풀고 친다.
folded('마: 접힌 줄부터 다음 줄 앞까지 고르고 Alt+아래', LIST, press('부모', 'Home', 'Shift+ArrowDown', 'Alt+ArrowDown', 'End'));

// 바. 한글이 저장되지 않는다
scenario('접힘 바: 접힌 줄 끝에서 줄바꿈만 고르고 한글 치기', NOTE, LIST, async e => {
  await fold(e, '부모'); await e.row('부모', 'End'); await e.keys('Shift+ArrowRight'); await e.korean();
  const file = await e.p.evaluate(() => (window as any).t.text() as string), shown = await e.seen();
  // 한글이 저장되거나, 펼치기만 하고 글이 모두 보여야 한다.
  assert.ok(file.includes('한글') || ['부모', '숨은 하나', '숨은 둘', '다음 줄'].every(line => file.includes(line) && shown.includes(line)), shown);
});

// 사. 접기 단추를 누른 뒤 친 글이 없어진다
scenario('접힘 사: 보이는 줄에 커서를 두고 다른 줄을 접은 뒤 치기', NOTE, LIST, async e => {
  await e.row('끝 줄', 'End'); await fold(e, '부모');
  await e.p.keyboard.type('XYZ');
  assert.match(await e.p.evaluate(() => (window as any).t.text()), /끝 줄XYZ/);
});
