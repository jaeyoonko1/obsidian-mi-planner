import type { Block } from '../../core/markdown/blocks';
import type { Area, Sheet as Table } from '../../core/ribbonTable';
export type { Area, Table };
export interface Chart {
  version: 1;
  id: string;
  kind: 'bar' | 'line' | 'scatter';
  source: { tableId: string; rowIds: string[]; xColumnId: string; yColumnIds: string[];
    xAxis: 'category' | 'number'; headerRowId?: string | null };
}
export interface Grid extends HTMLElement {
  _source: string;
  _prepareRefresh?(source: string): { error?: string; value?: string };
  _selection?(): Area;
  _rememberRange?(): () => void;
  _ribbon?(command: string, value?: string): void;
  _ribbonState?(): Record<string,boolean>;
  _gridKey?(event: KeyboardEvent): void;
  _tableHistory?: { canUndo(): boolean; canRedo(): boolean; undo(): void; redo(): void; editing(): boolean };
}
export interface Command { label: string; keys?: string; danger?: boolean; disabled?: string | false; items?: Command[]; run?(): void }
export type Commands = (context: { target: HTMLElement }) => (Command | null)[][] | null;
export interface Chip {
  message: string; notes: string[]; canFormat?: boolean; plainLabel?: string;
  onFormat?(format: boolean): boolean | void; onUndo(): void;
}
interface Host {
  changed(replay?: import('../save').TableReplay): void;
  toast(message: string, options?: { action?: Command }): void;
  registerContext(node: Grid, commands: Commands): void;
}
export function mountNoteExcel(block: Grid, host: Host & {
  canRefresh(): boolean;
  showPasteChip(options: Chip): void; hidePasteChip(): void;
  preview?(source?: string): void;
  current(): Table | null; update(model: Table): void;
}): void;
export function mountTable(block: Grid, table: object, host: Host & {
  tablePictures(text:string):string;
  excelCopy(command:'merge'|'graph',cells:string[][],range:Area): void;
  leave(element: Grid, direction: number): void; removeBlock(): void;
  inMenu(target: Node | null): boolean; pasteClipboard(plain: boolean): void;
}): void;
export function fitExcelText(root: Element): void;
export function excelGridHtml(table: Table): string;
export function parseNoteTable(src: string): object | null;
export function noteTableBlockHtml(src: string): string | null;
export function excelTableBlockHtml(block: Block): string | null;
export function excelClipboardDocument(html: string): string;
export function inspectExcelTableBlock(block: Block): { id: string; table: Table | null } | null;
export function serializeExcelTable(table: Table | null, eol: string): string | null;
interface Paste { excel?: object; rows: unknown[]; cols: number; hasFormat: boolean; truncated?: object }
export function excelTableFromPaste(block: Paste, ids: {id: string; rowIds: string[]; columnIds: string[]}): Table | null;
export function tableBlockToSource(block: Paste, options: {format: boolean; eol: string}): string;
export const PASTE_LIMITS: {cells:number;rows:number;cols:number};
export function pasteNotes(block: Paste, options: {preserveMerges: boolean}): string[];
export function planPaste(input: {html: string; text: string; keepSingleExcelCell: boolean}): {kind:'table'; block: Paste} | {kind:'doc'} | null;
export function readPayload(block: Block): unknown;
export function validChart(value: unknown): value is Chart;
export function serializeExcelChart(chart: Chart, eol: string): string | null;
export function resolveExcelChart(table: Table | undefined, source: Chart['source']):
  { status: 'unavailable-table' | 'missing-reference' | 'invalid-source' } |
  { status: 'ready'; series: { columnId: string; label: string | null }[];
    rows: {rowId: string; x: number | string | null; y: (number | null)[]}[] };
