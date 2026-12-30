import assert from 'node:assert/strict';
import test from 'node:test';
import { cardDragStarted, moveRank, parseKanban, rankedIds, serializeKanban, targetStatus, type BoardFile } from '../src/core/kanban';

test('loop1 D1 starts a card drag at four CSS pixels in any direction', () => {
  assert.equal(cardDragStarted(0, 0), false);
  assert.equal(cardDragStarted(-3, 2), false);
  assert.equal(cardDragStarted(0, -4), true);
  assert.equal(cardDragStarted(4, 0), true);
  assert.equal(cardDragStarted(-3, -3), true);
});

function defaults(): BoardFile {
  const result = parseKanban(null);
  assert.ok(result.ok);
  return result.value;
}

test('kanban_v1_missing_and_invalid', () => {
  const board = defaults();
  assert.deepEqual(board.columns.map(column => column.statuses), [['todo'], ['doing'], ['hold'], ['done']]);
  assert.ok(board.columns.every(column => column.wip === null));
  assert.equal(board.lane, 'none');
  assert.deepEqual(board.rank, []);
  for (const raw of ['', '{', 'null', '[]', 'false']) assert.equal(parseKanban(raw).ok, false);
  const [first, ...others] = board.columns;
  const invalid = [
    { v: 2 }, { lane: 'project' }, { rank: ['A', 'A'] }, { rank: [' '] }, { rank: [null] },
    { columns: others }, { columns: [] }, { columns: [null] },
    ...[{ name: '  ' }, { id: '' }, { id: others[0].id }, { statuses: [] },
      { statuses: ['todo', 'doing'] }, { statuses: ['unknown'] },
      ...[0, -1, 1.5, '2', undefined].map(wip => ({ wip }))]
      .map(patch => ({ columns: [{ ...first, ...patch }, ...others] })),
  ];
  for (const patch of invalid) {
    const value = { ...board, ...patch };
    assert.equal(parseKanban(JSON.stringify(value)).ok, false, JSON.stringify(patch));
    assert.equal(serializeKanban(value as BoardFile).ok, false, JSON.stringify(patch));
  }
});

test('hidden_rank_anchor', () => {
  const ids = ['T-0001', 'T-0004', 'T-0002', 'T-0003'];
  const next = moveRank(ids, 'T-0003', 'T-0002', 'before');
  assert.deepEqual(next, ['T-0001', 'T-0004', 'T-0003', 'T-0002']);
  assert.deepEqual(moveRank(next, 'T-0003', 'T-0002', 'after'), ids);
  assert.deepEqual(moveRank(next, 'T-0003', null, 'before'), ids);
  assert.deepEqual(moveRank(ids, 'T-0002', 'T-0002', 'before'), ids);
  assert.deepEqual(moveRank(ids, 'T-0002', 'missing', 'before'), ids);
  assert.equal(ids[3], 'T-0003');
});

test('mapped_column_preserves_status', () => {
  const column = { ...defaults().columns[0], statuses: ['hold', 'doing'] as const };
  assert.equal(targetStatus(column, 'doing'), 'doing');
  assert.equal(targetStatus(column, 'todo'), 'hold');
  assert.equal(targetStatus(column), 'hold');
});

test('missing_id_restore', () => {
  const rank = ['T-0003', 'T-0001', 'T-0004'];
  const live = ['T-0004', 'T-10000', 'T-0003', 'T-0010'];
  assert.deepEqual(rankedIds(rank, live), ['T-0003', 'T-0004', 'T-0010', 'T-10000']);
  const full = rankedIds(rank, [...rank, ...live]);
  const moved = moveRank(full, 'T-0010', 'T-0004', 'before');
  assert.deepEqual(rankedIds(moved, [...live, 'T-0001']), ['T-0003', 'T-0001', 'T-0010', 'T-0004', 'T-10000']);
});

test('roundtrip_v1', () => {
  const board: BoardFile = { v: 1, lane: 'product', rank: ['T-0002', 'T-0001'], columns: [
    { id: 'queue', name: '검토 & 대기', wip: 3, statuses: ['doing', 'todo', 'hold'] },
    defaults().columns[3],
  ] };
  const saved = serializeKanban(board);
  assert.ok(saved.ok);
  assert.deepEqual(parseKanban(saved.value), { ok: true, value: board });
});
