import assert from 'node:assert/strict';
import test from 'node:test';
import { ownPart } from '../src/editor/save';

test('둘 다 남기기는 내 글에서 달라진 줄만 더한다',()=>{
  const outside = '첫 줄\n둘째 줄 바깥\n그대로\n내 글 09:00:00\n첫 줄 전\n';
  assert.equal(ownPart('첫 줄 나\n둘째 줄\n그대로\n내 글 09:00:00\n첫 줄 전\n',outside),'첫 줄 나\n둘째 줄\n');
  assert.equal(ownPart('첫 줄\n둘째 줄 나\n더 쓴 줄\n그대로\n내 글 09:00:00\n첫 줄 전\n',outside),'둘째 줄 나\n더 쓴 줄\n');
  assert.equal(ownPart('가\r\n나\r\n','가\n다\n'),'나\r\n','line ends do not count as a change');
});

test('딸린 줄과 표는 윗줄과 함께, 블록이 있는 글은 통째로 남긴다',()=>{
  assert.equal(ownPart('- 부모\n  - 자식 나\n  - 둘째\n끝\n','- 부모\n  - 자식\n  - 둘째\n끝\n'),'- 부모\n  - 자식 나\n  - 둘째\n');
  assert.equal(ownPart('|a|\n|-|\n|나|\n','|a|\n|-|\n|다|\n'),'|a|\n|-|\n|나|\n');
  const code = '위\n```js\nmine\n```\n';
  assert.equal(ownPart(code,'위\n```js\nother\n```\n'),code);
  assert.equal(ownPart('가\n','가\n나\n'),'가\n','nothing of mine is missing outside');
  assert.equal(ownPart('mine','outside'),'mine');
});
