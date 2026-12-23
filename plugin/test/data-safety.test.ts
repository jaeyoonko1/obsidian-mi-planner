import assert from 'node:assert/strict';
import test from 'node:test';
import { quickAdd } from '../src/actions';
import type { Context, Write } from '../src/contract';

test('hidden defaults from an earlier session never enter a new task or journal', async () => {
  const writes: Write[] = [];
  const ctx = { today: '2026-12-15', data: {
    issues: new Map(), read: async () => null,
    state: (key: string) => key === 'quickAddRemember' || { requester: '합성인', product: '합성제품' },
    commit: async (_label: string, changes: Write[]) => writes.push(...changes),
  } } as unknown as Context;
  const issue = await quickAdd(ctx, '새 기록');
  assert.equal(issue.requester, '');
  assert.equal(issue.fields.f_product, undefined);
  assert.doesNotMatch(JSON.stringify(writes), /합성인|합성제품/);
});
