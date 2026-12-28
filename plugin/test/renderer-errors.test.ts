import assert from 'node:assert/strict';
import test from 'node:test';
import { ignoreRendererError } from '../../qa/rendererErrors';

test('only the known renderer exception without an MI frame is annotated', () => {
  const annotations: { type: string; description?: string }[] = [];
  for (const message of ['illegal access', 'Uncaught illegal access', 'Uncaught Error: illegal access']) {
    assert.equal(ignoreRendererError({ message, stack: 'at app.js:123' }, annotations), true);
    assert.equal(ignoreRendererError({ message, stack: 'at plugin:mi-planner:2:1' }, annotations), false);
  }
  for (const message of ['Illegal access', 'illegal access ', 'other illegal access', 'illegal access: write', 'illegal access\n', '']) {
    assert.equal(ignoreRendererError({ message }, annotations), false);
  }
  assert.deepEqual(annotations, [{ type: 'obsidian-illegal-access', description: '3' }]);
});
