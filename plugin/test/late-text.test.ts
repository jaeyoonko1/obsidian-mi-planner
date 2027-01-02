import assert from 'node:assert/strict';
import test from 'node:test';
import { timesHeld } from '../src/actions';

test('a late text is counted as whole lines only', () => {
  assert.equal(timesHeld(null,'글'),0);
  assert.equal(timesHeld('앞 글\r\n글\r\n글\r\n','글'),2);
  assert.equal(timesHeld('앞\n첫 줄\n둘째 줄\n뒤\n','첫 줄\n둘째 줄\n'),1);
  assert.equal(timesHeld('긴 글\n글 뒤\n','글'),0);
});
