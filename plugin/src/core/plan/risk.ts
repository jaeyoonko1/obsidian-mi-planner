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
