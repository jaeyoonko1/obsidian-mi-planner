import { GUIDE, SCHEMA } from './guidePaths';

export const steps = [1, 2, 3, 4, 5] as const;
export type Step = typeof steps[number];
export interface GuideState {
  done: Step[];
  active: Step | null;
  folded: boolean;
  closed: boolean;
}

export function readGuide(value: unknown): GuideState | undefined {
  const state = value as Partial<GuideState> | null;
  if (!state || typeof state.closed !== 'boolean' || typeof state.folded !== 'boolean' ||
      !Array.isArray(state.done) || !state.done.every(n => steps.includes(n)) ||
      new Set(state.done).size !== state.done.length ||
      (state.active !== null && (!state.active || !steps.includes(state.active)))) return;
  return { done: state.done, active: state.active, folded: state.folded, closed: state.closed };
}

export function beginGuide(firstRunDone: boolean, saved: GuideState | undefined, paths: string[]) {
  if (saved) return saved.closed ? undefined : saved;
  if (firstRunDone || paths.some(path => path.startsWith('MI/') && path !== GUIDE && path !== SCHEMA)) return;
  return reopenGuide();
}

export function reopenGuide(saved?: GuideState): GuideState {
  if (saved && saved.done.length < steps.length)
    return { ...saved, active: saved.active ?? steps.find(n => !saved.done.includes(n))!, folded:false, closed:false };
  return { done:[], active:1, folded:false, closed:false };
}

export function completeStep(state: GuideState, step: Step): GuideState {
  if (state.closed || state.done.includes(step)) return state;
  const done = [...state.done, step];
  return { ...state, done, active: steps.find(n => !done.includes(n)) ?? null };
}
