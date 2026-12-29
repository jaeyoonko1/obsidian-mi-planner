import assert from 'node:assert/strict';
import test from 'node:test';
import { wheelSteps, zoomScreen } from '../src/util/wheelZoom';

test('one wheel notch is one zoom step and a touchpad pinch adds up', () => {
  const steps = wheelSteps();
  assert.deepEqual([steps(-100, 0, 0), steps(-100, 0, 50), steps(120, 0, 90), steps(3, 1, 130)], [1, 1, -1, -1]);
  const pinch = wheelSteps();
  assert.equal(Array.from({ length: 12 }, (_, i) => pinch(-10, 0, i * 16)).filter(Boolean).length, 2);
  assert.equal(pinch(-40, 0, 1000), 0);
  assert.equal(pinch(-40, 0, 2000), 0);
});

test('zoom stops at a readable size in both directions', () => {
  const run: string[] = [];
  const app = { commands: { executeCommandById: (id: string) => !!run.push(id) } };
  for (const [level, step] of [[0, 1], [0, -1], [6, 1], [-2.5, -1], [6, -1], [0, 0], [0, NaN]]) zoomScreen(app, level, step);
  assert.deepEqual(run, ['window:zoom-in', 'window:zoom-out', 'window:zoom-out']);
});
