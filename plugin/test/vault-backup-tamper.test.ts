// 0.8.25(de2e188b) 볼트 백업 시험. plugin/test/에 복사하고 `npm test`로 돌린다. 자료는 모두 가상이다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm, rename, unlink } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { Engine } from '../src/backup/engine';
import { disk } from '../src/backup/io';

const sha = (s: string | Buffer) => createHash('sha256').update(s).digest('hex');
async function files(root: string) {
  const out = new Map<string, string>();
  if (!existsSync(root)) return out;
  for (const e of await readdir(root, { recursive: true, withFileTypes: true }))
    if (e.isFile()) { const p = join(e.parentPath, e.name); out.set(p.slice(root.length + 1).replaceAll('\\','/'), sha(await readFile(p))); }
  return out;
}
async function space(t: { after(fn: () => unknown): void }) {
  const base = await mkdtemp(join(tmpdir(), 'mi-')); t.after(() => rm(base, { recursive: true, force: true }));
  const v = join(base, 'v'), b = join(base, 'b'); await mkdir(v); await mkdir(b);
  const put = async (p: string, s: string) => { await mkdir(dirname(p), { recursive: true }); await writeFile(p, s); };
  return { base, v, b, put, run: (o = {}) => new Engine(disk, v, b).run(o) };
}

for (const [name, check] of [['없어졌다고 알리지 않는다', 'notice'], ['오래된 날짜를 정리할 때 지우지 않는다', 'prune']]) test('B-05 · 이전 폴더에 멀쩡히 남은 내용을 ' + name, async t => {
  const { v, b, put, run, base } = await space(t);
  await put(join(v, 'a.md'), '가'); await run();
  await put(join(v, 'a.md'), '나나'); await run();            // '가'가 이전으로 간다
  await put(join(v, 'a.md'), '가'); const third = await run();  // '가'가 최신으로 돌아온다
  await put(join(b, '최신/a.md'), '최신에서 고침'); await put(join(v, 'a.md'), '다다다');
  const r = await run(), e = new Engine(disk, v, b);
  assert.deepEqual(await e.extract(third.id, join(base, 'x1')), [], '꺼낼 수 있어야 한다');
  if (check === 'notice') return assert.equal(r.lost, 0, '이전에 남아 있는데 없어졌다고 알린다');
  await put(join(v, 'a.md'), '라라라라'); await run();
  await e.prune((await e.summaries()).find(d => d.id === third.id)!.finished);
  assert.ok((await e.summaries()).some(d => d.id === third.id));
  assert.deepEqual(await new Engine(disk, v, b).extract(third.id, join(base, 'x2')), [], '남긴 날짜의 내용이 지워졌다');
});

for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) test('무작위 · 볼트와 최신을 함께 고치고 도중에 끊는다 ' + seed, async t => {
  let s = seed * 7919; const rnd = (n: number) => (s = (s * 1103515245 + 12345) & 0x7fffffff) % n;
  const { v, b, put, run, base } = await space(t);
  const live = async (root: string) => [...(await files(root)).keys()];
  const name = () => `f${rnd(3)}/n${rnd(9)}.md`;
  const stat = { runs: 0, stops: 0, gone: 0, checked: 0, tampered: 0 };
  for (let i = 0; i < 6; i++) await put(join(v, name()), 'x' + rnd(9));
  for (let day = 0; day < 40; day++) {
    for (let k = rnd(4); k >= 0; k--) {
      const all = await live(v), p = all[rnd(all.length || 1)];
      const what = rnd(5);
      if (what < 2 || !p) await put(join(v, name()), 'x' + rnd(12));
      else if (what === 2) await unlink(join(v, p));
      else if (what === 3) { const q = name(); await mkdir(dirname(join(v, q)), { recursive: true }); await rename(join(v, p), join(v, q)); }
      else await put(join(v, p), 'x' + rnd(12));
    }
    if (day && rnd(3) === 0) {
      const all = await live(join(b, '최신')), p = all[rnd(all.length || 1)]; stat.tampered++;
      if (p && rnd(2)) await put(join(b, '최신', p), '바깥' + rnd(50)); else if (p) await unlink(join(b, '최신', p)); else await put(join(b, '최신/f0/덧.md'), '덧');
    }
    const stop = rnd(3) === 0 ? rnd(60) : Infinity; let n = 0;
    try { await run({ step: async () => { if (n++ >= stop) throw Error('끊김'); } }); stat.runs++; }
    catch (error) { if ((error as Error).message !== '끊김') throw error; stat.stops++; continue; }
    const vault = await files(v), mirror = await files(join(b, '최신'));
    assert.deepEqual([...mirror].sort(), [...vault].sort(), '최신이 볼트와 다르다');
    if (rnd(4) === 0) { const rows = await new Engine(disk, v, b).summaries(); await new Engine(disk, v, b).prune(rows[Math.max(0, rows.length - 6)].finished); }
    const e = new Engine(disk, v, b), bytes = new Set((await files(b)).values());
    for (const row of await e.lists()) {
      const dest = join(base, 'x' + day + row.id), gone = new Set(await e.extract(row.id, dest)), got = await files(dest);
      for (const [p, f] of row.files) { stat.checked++; if (gone.has(p)) { stat.gone++; assert.ok(!bytes.has(f.hash), '남아 있는 내용을 없다고 한다 ' + p); } else assert.equal(got.get(p), f.hash); }
      await rm(dest, { recursive: true });
    }
  }
  t.diagnostic('통계 ' + JSON.stringify(stat));
});
