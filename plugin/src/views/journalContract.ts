import type { Context } from '../contract';

type Report = (error: unknown) => void;

/** The tool slot in the top bar, shared by every journal editor. The editor owns its ribbon; the slot only shows it. */
export interface JournalBar {
  host: HTMLElement;
  /** Called when an editor gains focus, before its ribbon must be shown. */
  activate(ribbon: HTMLElement): void;
}

export interface JournalPeriod { view: 'day' | 'week' | 'month'; date: string }

export interface JournalListOptions {
  /** .jr-list-head and the scrolling .jr-list, both inside .jr-pane. */
  head: HTMLElement;
  list: HTMLElement;
  view: HTMLElement;
  ctx: Context;
  signal: AbortSignal;
  /** Saves every open journal editor. Rejects when one cannot be saved. */
  flush(): Promise<void>;
  report: Report;
}
/** The list is the same in day, week and month. New tasks are planned for today. */
export interface JournalList {
  refresh(): void;
  /** Focuses the new task input. */
  add(): void;
}

export interface JournalMonthOptions {
  /** .jr-month, and .jr-month-tools in the title row. */
  host: HTMLElement;
  tools: HTMLElement;
  /** Slot in the top bar for the ribbon of the day panel editor. */
  ribbons: HTMLElement;
  view: HTMLElement;
  ctx: Context;
  signal: AbortSignal;
  date: string;
  report: Report;
  /** The selected cell changed. */
  select(date: string): void;
  /** Open a date in the day view. */
  openDay(date: string): void;
  /** PageUp, PageDown or T asked the shell to move. */
  navigate(to: 'prev' | 'today' | 'next'): void;
}
export interface JournalMonth {
  /** The grid can contain a selected day outside this month. */
  readonly displayedMonth: string;
  /** Shows the month of `date` and selects it. The grid is in the DOM when it resolves. Rejects when the open editor cannot be saved. */
  show(date: string, displayedMonth?: string): Promise<void>;
  /** Re-reads `calendarWeekends` and draws again. */
  weekends(): Promise<void>;
  focus(): void;
  /** Saves and closes the day editor. False when it cannot be saved. */
  close(): Promise<boolean>;
  /** Saves the open day editor without closing it. */
  flush(): Promise<void>;
  /** One line for the title tooltip, such as `일지 19일 · 이슈 191 · 완료 75 · 지남 63`. */
  summary(): string;
}
