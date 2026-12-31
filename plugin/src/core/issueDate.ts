import { dDay, isDateKey } from './dates';

export type DateMode = 'list' | 'planned' | 'done';
export function dateParts(date: string, today: string, mode: DateMode = 'list') {
  const days = isDateKey(date) ? dDay(date,today) : null;
  if (days === null) return {label:date || '—',extra:'',tone:''};
  const year = date.slice(0,4);
  const prefix = year !== today.slice(0,4) && Math.abs(days) > 183 ? year + '/' : '';
  const short = prefix + Number(date.slice(5,7)) + '/' + Number(date.slice(8));
  const label = mode === 'done' ? short : days === 0 ? '오늘' : days === 1 ? '내일'
    : mode === 'list' && days < 0 ? -days + '일 지남' : short;
  const extra = mode === 'list' && days > 1 ? ' · D-' + days : '';
  const tone = mode !== 'list' ? '' : days < 0 ? 'over' : days <= 1 ? 'today' : days === 2 ? 'soon' : '';
  return {label,extra,tone};
}

export function issueDate(date: string, today: string, mode?: DateMode): string {
  const {label,extra} = dateParts(date,today,mode);
  return label + extra;
}
