// 되돌리기 직후 빠르게 친 글자의 순서가 바뀌던 문제(0.8.25). 모든 글은 지어낸 것이다.
import assert from 'node:assert/strict';
import { NOTE, scenario } from './editor-bughunt-helper';

const typed = '가나다라마바사아자차';
for (const undos of [1, 3]) scenario('되돌리기 ' + undos + '번 직후 친 글의 순서가 그대로다', NOTE, '첫째 글\n- 셋째 항목\n끝 글\n', async e => {
  // 실제 디스크처럼 읽고 쓰는 데 몇 ms가 걸리게 한다. 시간은 정해진 차례로 바뀐다.
  await e.p.evaluate(() => {
    const data = (window as any).t.data, { commit, read } = data;
    let n = 0;
    const wait = () => new Promise(done => setTimeout(done, n = (n * 7 + 5) % 23));
    data.commit = async (...args: any[]) => { await wait(); await commit(...args); await wait(); };
    data.read = async (path: string) => { const text = await read(path); await wait(); return text; };
  });
  const wrong: string[] = [];
  for (let n = 0; n < 25; n++) {
    await e.row('셋째', 'End');
    await e.keys('Enter');
    await e.p.keyboard.type('새');
    await e.keys('Enter', 'Backspace');
    for (let i = 0; i < undos; i++) await e.p.keyboard.press('Control+z');
    // 글자 사이를 조금씩 바꿔 되돌리기가 끝나는 순간과 겹치게 한다.
    await e.p.keyboard.type(typed, { delay: n % 3 * 12 });
    await e.p.waitForTimeout(400);
    const file = await e.file();
    if (!file.includes(typed)) wrong.push(file);
    for (let i = 0; i < 12 && await e.file() !== '첫째 글\n- 셋째 항목\n끝 글\n'; i++) { await e.p.keyboard.press('Control+z'); await e.p.waitForTimeout(60); }
  }
  assert.deepEqual(wrong, []);
});
