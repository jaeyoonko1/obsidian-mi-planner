// 0.8.23에 있던 편집 문제의 시험. "대조"를 뺀 모든 시험이 0.8.23에서 실패했다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { pageLinkIcon } from '../src/editor/pageFormat';
import { fold, JOURNAL, NOTE, scenario, type Editor } from './editor-bughunt-helper';

const LIST = '맨 윗줄\n- 부모\n  - 숨은 하나\n  - 숨은 둘\n- 다음 줄\n끝 줄\n';
const TASK = '- 맨 윗줄\n- [!] 부모 [[T-0513]]\n  - 숨은 하나\n  - 숨은 둘\n- 다음 줄\n- 끝 줄\n';
const text = (e: Editor) => e.p.evaluate(() => (window as any).t.text() as string);

// 1. 첫 글자는 펼치기만 하지만 고른 것이 남아, 둘째 글자가 안쪽 줄을 지운다.
for (const [name, path, body] of [['노트', NOTE, LIST], ['일지', JOURNAL, TASK]] as const)
  scenario('문제 1: ' + name + '에서 접힌 줄 끝에 Shift+오른쪽을 누르고 낱말을 쳐도 안쪽 줄이 남는다', path, body, async e => {
    await fold(e, '부모'); await e.row('부모', 'End'); await e.keys('Shift+ArrowRight');
    await e.p.keyboard.type('hello', { delay: 30 });
    const file = await text(e);
    for (const line of ['숨은 하나', '숨은 둘']) assert.ok(file.includes(line), '안쪽 줄이 남아야 한다: ' + file);
  });

// 2. 주소 안의 서식 기호가 링크로 바뀔 때 없어진다.
scenario('문제 2: 있던 줄 끝에서 Enter를 눌러도 주소가 그대로다', NOTE, '참고 https://example.com/_next_/?a==b==c\n끝\n', async e => {
  await e.row('참고', 'End'); await e.keys('Enter');
  assert.ok((await text(e)).includes('https://example.com/_next_/?a==b==c'), await text(e));
});
scenario('문제 2: 손으로 친 주소의 밑줄이 남는다', NOTE, '참고\n', async e => {
  await e.row('참고', 'End'); await e.p.keyboard.type(' https://example.com/_a_/b z');
  assert.ok((await text(e)).includes('https://example.com/_a_/b'), await text(e));
});
scenario('대조: 보통 주소는 링크가 된다', NOTE, '참고\n', async e => {
  await e.row('참고', 'End'); await e.p.keyboard.type(' https://example.com/a z');
  assert.match(await text(e), /참고 \[https:\/\/example\.com\/a\]\(https:\/\/example\.com\/a\) z/);
});

// 3. 링크가 된 뒤 띄어쓰기를 지우고 주소를 이어 치면 보이는 주소와 열리는 주소가 다르다.
scenario('문제 3: 주소를 이어 치면 열리는 주소도 따라간다', NOTE, '참고\n', async e => {
  await e.row('참고', 'End'); await e.p.keyboard.type(' https://example.com/a '); await e.keys('Backspace'); await e.p.keyboard.type('bc ');
  const file = await text(e);
  assert.doesNotMatch(file, /\(https:\/\/example\.com\/a\)bc/, '보이는 주소는 abc인데 a로 열린다: ' + file);
});

// 4. 이미 설명(title)이 있던 링크를 아이콘으로 켰다 끄면 그 설명이 없어진다.
test('문제 4: 아이콘 표시를 켰다 꺼도 원래 설명이 남는다', () => {
  const on = pageLinkIcon('앞 [설명](https://example.com/a "풍선말") 뒤', 2, 4);
  assert.match(pageLinkIcon(on.text, 2, on.end).text, /"풍선말"/);
});

scenario('문제 3: 주소에 붙은 조사는 링크에 들지 않고, 한글 주소는 그대로 든다', NOTE, '참고\n', async e => {
  await e.row('참고', 'End'); await e.p.keyboard.type(' https://example.com/a에서 https://example.com/wiki/한글 z');
  assert.match(await text(e), /\(https:\/\/example\.com\/a\)에서 \[https:\/\/example\.com\/wiki\/한글\]/);
});

// 5. 줄 앞이나 끝이 수식일 때 Ctrl+Home, Ctrl+End, 노트를 열고 바로 치기가 듣지 않는다.
for (const [key, body] of [['Control+Home', '$a+b$ 는 값\n둘째\n끝\n'], ['Control+End', '첫 글\n둘째\n값 $a+b$\n']] as const)
  scenario('문제 5: 수식이 있는 줄로 ' + key + ' 뒤에 친 글이 남는다', NOTE, body, async e => {
    await e.p.waitForTimeout(200);
    await e.row('둘째', 'Home'); await e.keys(key); await e.p.waitForTimeout(50);
    await e.p.keyboard.type('hello', { delay: 15 });
    assert.match(await text(e), /hello/);
  });
scenario('문제 5: 수식으로 끝나는 노트를 열고 바로 친 글이 남는다', NOTE, '첫 글\n값 $a+b$\n', async e => {
  await e.p.waitForTimeout(200);
  await e.p.evaluate(() => (window as any).t.resume('h')); await e.p.keyboard.type('ello', { delay: 15 });
  assert.match(await text(e), /hello/);
});
