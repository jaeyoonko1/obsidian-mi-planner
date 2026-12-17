import { dDay, todayInSeoul } from '../dates';
import type { Step } from '../model';

export type StepRisk = 'none' | 'warn' | 'bad' | 'ok';
type SetupStep = Pick<Step, 'kind' | 'stage' | 'next_lot'>;

export function stepRisk(step: SetupStep, today: string = todayInSeoul()): StepRisk {
  if (step.kind !== 'mi') return 'none';
  if (step.stage !== null && step.stage >= 5) return 'ok';
  const days = dDay(step.next_lot, today);
  if (days === null) return 'none';
  if (days < 0) return 'bad';
  return days <= 3 ? 'warn' : 'none';
}

export function summarizeSetup(rows: Iterable<SetupStep>, today: string = todayInSeoul()) {
  let total = 0;
  let ready = 0;
  let warn = 0;
  let bad = 0;
  const byStage: [number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0];
  for (const row of rows) {
    if (row.kind !== 'mi') continue;
    total++;
    if (row.stage !== null) byStage[row.stage - 1]++;
    const risk = stepRisk(row, today);
    if (risk === 'ok') ready++;
    if (risk === 'warn') warn++;
    if (risk === 'bad') bad++;
  }
  return { total, ready, ratio: total ? ready / total : 0, byStage, warn, bad };
}
