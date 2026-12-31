import { isDateKey } from '../dates';

export type JournalView = 'day' | 'week' | 'month';
export interface JournalPlace { view: JournalView; date: string }

/** `week:2026-12-23` names one place on the journal page. Anything else is not a place. */
export function parseJournalRef(ref: string): JournalPlace | null {
  const [view, date, extra] = ref.split(':');
  if (extra !== undefined) return null;
  return (view === 'day' || view === 'week' || view === 'month') && isDateKey(date) ? { view, date } : null;
}

export const formatJournalRef = ({ view, date }: JournalPlace): string => `${view}:${date}`;
