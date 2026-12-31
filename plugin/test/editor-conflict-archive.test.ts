// 충돌 화면의 "내 글로 저장"이 덮어쓴 글은 이전 글 보기에 남아야 한다.
// 0.8.25의 일지에서 실패한다. 모든 글은 지어낸 것이다.
// 시험 페이지에는 저장소가 없다. 그래서 편집기가 보낸 저장 기록에 data/store.ts의 보관 규칙을 적용하고, keepVersion으로 넘긴 글을 더한다.
// 규칙: 이름이 '노트 편집'이나 '일지 편집'인 저장은 BackupWindow가 허락할 때만 보관하고, 나머지는 언제나 보관한다.
import assert from 'node:assert/strict';
import { BackupWindow } from '../src/data/backup';
import { JOURNAL, NOTE, scenario } from './editor-bughunt-helper';

interface Saved { label: string; path: string; before: string | null; text: string }

function archived(saves: Saved[]) {
  const window = new BackupWindow(), kept: string[] = [];
  for (const { label, path, before, text } of saves) {
    const typing = label === '노트 편집' || label === '일지 편집';
    const keep = before !== null && (!typing || window.shouldSave(path, before));
    if (keep) kept.push(before!);
    if (typing) window.saved(path, text, keep);
    else window.clear(path);
  }
  return kept;
}

for (const [name, path] of [['일지', JOURNAL], ['노트(대조)', NOTE]]) scenario(name + ': 내 글로 저장이 덮어쓴 첫 창의 글이 보관된다', path, '하나\n둘\n셋\n', async e => {
  await e.p.evaluate(() => {
    const w = window as any, commit = w.t.data.commit;
    w.saves = [];
    w.kept = [];
    w.t.data.keepVersion = async (_path: string, text: string) => { w.kept.push(text); };
    w.t.data.commit = async (label: string, writes: any[], ...rest: any[]) => {
      const before = writes.map(write => w.t.read(write.path) ?? null);
      await commit(label, writes, ...rest);
      writes.forEach((write, i) => { if ('text' in write) w.saves.push({ label, path: write.path, before: before[i], text: write.text }); });
    };
  });
  const label = path === JOURNAL ? '일지 편집' : '노트 편집';
  // 첫 창이 저장한 것처럼 같은 저장 길로 파일을 바꾼다.
  const firstPane = (from: string, to: string) => e.p.evaluate(([path, label, from, to]) => {
    const { data, read } = (window as any).t, before = read(path);
    return data.commit(label, [{ path, expected: before, text: before.replace(from, to) }]);
  }, [path, label, from, to]);

  await firstPane('하나', '하나 처음 글');
  await e.p.waitForTimeout(200);
  await e.row('둘', 'End');
  await e.p.keyboard.type('둘째 창의 글');
  await firstPane('셋', '셋 첫 창의 글');
  await e.p.waitForTimeout(1500);
  await firstPane('첫 창의 글', '첫 창의 글과 나중에 친 글');
  await e.p.waitForTimeout(300);
  const mine = e.p.getByRole('button', { name: '내 글로 저장' });
  assert.equal(await mine.isVisible(), true, '충돌 화면이 떠야 한다');
  // 노트는 첫 창이 더 바뀌었으면 처음 한 번은 거절하고 비교를 새로 보여 준다.
  for (let i = 0; i < 2 && await mine.isVisible(); i++) { await mine.click(); await e.p.waitForTimeout(500); }

  const file = await e.p.evaluate(path => (window as any).t.read(path), path);
  assert.ok(file.includes('둘째 창의 글') && !file.includes('나중에 친 글'), '내 글로 저장되어야 한다');
  const kept = [...archived(await e.p.evaluate(() => (window as any).saves)), ...await e.p.evaluate(() => (window as any).kept as string[])];
  assert.ok(kept.some(text => text.includes('나중에 친 글')), '덮어쓴 글이 보관되지 않았다: ' + JSON.stringify(kept));
});
