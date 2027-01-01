import type { Data, Issue } from '../contract';
import { getStepIndex } from '../views/palette';
import { productTone } from './ring';

const tones = new WeakMap<Data, { source: ReturnType<typeof getStepIndex>; steps: Map<string, number> }>();

/** Loads step → product colour. Call again after a product change; it re-reads only a changed index. */
export async function loadTones(data: Data, changed?: () => void): Promise<void> {
  const source = getStepIndex(data);
  if (tones.get(data)?.source === source) return;
  const steps = await source;
  if (tones.get(data)?.source === source) { changed?.(); return; }
  const products = [...new Set([...data.plans.values()].map(plan => plan.productId))].sort();
  tones.set(data, { source, steps: new Map(steps.map(({ step, plan }) =>
    [step, productTone(products, data.plans.get(plan)?.productId ?? '')])) });
  changed?.();
}

export function issueTone(data: Data, issue: Pick<Issue, 'step'>): number {
  return tones.get(data)?.steps.get(issue.step) ?? 0;
}
