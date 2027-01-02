const DAY_MS = 86_400_000;
const seoulDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul',
  calendar: 'gregory',
  numberingSystem: 'latn',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

// Planning lists and Step risk calculations repeatedly compare the same few dates.
const dayNumbers = new Map<string, number>();
function dayNumber(date: string): number {
  const cached = dayNumbers.get(date);
  if (cached !== undefined) return cached;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith('0000-')) return NaN;
  const ms = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== date) return NaN;
  if (dayNumbers.size >= 2048) dayNumbers.clear();
  dayNumbers.set(date,ms / DAY_MS);
  return ms / DAY_MS;
}

function fromDayNumber(day: number): string {
  const date = new Date(day * DAY_MS).toISOString().split('T')[0];
  if (!isDateKey(date)) throw new RangeError('Calendar date is outside years 0001–9999.');
  return date;
}

export function isDateKey(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(dayNumber(value));
}

/** A date field reads the year 2 or 202 while 2026 is still being typed. */
export const isTypedDate = (value: string) => isDateKey(value) && value >= '1000';

export function todayInSeoul(at: Date | number = Date.now()): string {
  const parts = seoulDate.formatToParts(at);
  const year = parts.find(part => part.type === 'year')!.value.padStart(4, '0');
  const month = parts.find(part => part.type === 'month')!.value;
  const day = parts.find(part => part.type === 'day')!.value;
  return `${year}-${month}-${day}`;
}

export function addDays(date: string, days: number): string {
  if (!isDateKey(date) || !Number.isSafeInteger(days)) throw new RangeError('Invalid calendar date or day count.');
  return fromDayNumber(dayNumber(date) + days);
}

export function nextWeekday(today:string, day:string):string {
  const weekday = new Date(today + 'T00:00:00Z').getUTCDay();
  return addDays(today, ('일월화수목금토'.indexOf(day) - weekday + 7) % 7);
}

export function nearestMonthDay(today:string, month:string, day:string):string | undefined {
  const year = Number(today.slice(0, 4));
  const suffix = '-' + month.padStart(2, '0') + '-' + day.padStart(2, '0');
  // Leap days can be eight years apart across a non-leap century.
  const offsets = suffix === '-02-29' ? [0, 1, -1, 2, -2, 3, -3, 4, -4] : [0, 1, -1];
  const dates = offsets.map(offset => String(year + offset).padStart(4, '0') + suffix).filter(isDateKey);
  const distance = (date: string) => Math.abs(Date.parse(date) - Date.parse(today));
  if (dates.length) return dates.reduce((best, date) => distance(date) < distance(best) ? date : best);
}

export function dateChoices(kind: 'planned' | 'due', today: string): Array<[date: string, label: string]> {
  const choices: Array<[string, string]> = [['', '없음'], [today, '오늘'], [addDays(today, 1), '내일']];
  if (kind === 'due') choices.push([addDays(today, 3), '3일 후']);
  const monday = addDays(isoWeek(today).monday, 7);
  if (!choices.some(([date]) => date === monday)) choices.push([monday, '다음 주 월']);
  return choices;
}

/** Negative when the target has passed. */
export function dDay(target: string, today: string = todayInSeoul()): number | null {
  const difference = dayNumber(target) - dayNumber(today);
  return Number.isFinite(difference) ? difference : null;
}

export function isoWeek(date: string): { year: number; week: number; monday: string; sunday: string } {
  if (!isDateKey(date)) throw new RangeError('Invalid calendar date.');
  const day = dayNumber(date);
  const weekday = new Date(day * DAY_MS).getUTCDay();
  const monday = day - ((weekday + 6) % 7);
  const thursday = new Date((monday + 3) * DAY_MS);
  const year = thursday.getUTCFullYear();
  const januaryFirst = dayNumber(`${String(year).padStart(4, '0')}-01-01`);
  return {
    year,
    week: Math.floor((monday + 3 - januaryFirst) / 7) + 1,
    monday: fromDayNumber(monday),
    sunday: fromDayNumber(monday + 6),
  };
}

export function mentionDay(date: string, today: string): string {
  if (date === today) return '오늘';
  if (date === addDays(today, -1)) return '어제';
  const [year, month, day] = date.split('-').map(Number);
  return (date.slice(0, 4) === today.slice(0, 4) ? '' : year + '. ') + month + '. ' + day + '.';
}
