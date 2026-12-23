import assert from 'node:assert/strict';
import test from 'node:test';
import { dateChoices } from '../src/core/dates';

test('planned and due menus include next Monday, with three days only for due', () => {
  const common = [['', '없음'], ['2026-12-23', '오늘'], ['2026-12-24', '내일']];
  const monday = ['2026-12-28', '다음 주 월'];
  assert.deepEqual(dateChoices('planned', '2026-12-23'), [...common, monday]);
  assert.deepEqual(dateChoices('due', '2026-12-23'), [...common, ['2026-12-26', '3일 후'], monday]);
});

test('the first choice wins when next Monday is tomorrow or three days away', () => {
  assert.deepEqual(dateChoices('planned', '2026-12-27'), [
    ['', '없음'], ['2026-12-27', '오늘'], ['2026-12-28', '내일'],
  ]);
  assert.deepEqual(dateChoices('due', '2026-12-25'), [
    ['', '없음'], ['2026-12-25', '오늘'], ['2026-12-26', '내일'], ['2026-12-28', '3일 후'],
  ]);
});
