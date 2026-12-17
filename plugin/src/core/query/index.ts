import type { Issue } from '../../contract';

export type Status = Issue['status']
export type Priority = Issue['priority']
export type Mark = Issue['mark']
export type DateField = 'due' | 'created' | 'updated'
export type Facet = 'project' | 'product' | 'status' | 'assignee' | 'requester' | 'priority' | 'labels' | 'mark'
export type Field = Facet | DateField | 'key' | 'title' | 'text'
export type Sort = { field: Exclude<Field, 'text' | 'labels'>; dir: 'asc' | 'desc' }
export type Range = { from?: string; to?: string }
export type Basic = Partial<Record<Facet, readonly string[]>> &
  Partial<Record<DateField, Range>> & { text?: string }
export type Value = { literal: string } | { fn: 'currentUser' | 'now' | 'startOfWeek' }
export type Expr =
  | { kind: 'and' | 'or'; left: Expr; right: Expr }
  | { kind: 'not'; child: Expr }
  | { kind: 'test'; field: Field; op: '=' | '!=' | 'IN' | '~' | '<' | '>' | '<=' | '>='; values: readonly Value[] }
export type Query = { where: Expr | null; order: readonly Sort[] }
export type Problem = { offset: number; length: number; message: string }
export type Result<T> = { ok: true; value: T } | { ok: false; error: Problem }
export type Env = { me: string; nowMs: number }
export type StepRef = { productId: string; productName: string; planId: string; planName: string; stepName: string }
export type Row = { issue: Issue; projectId: string; projectName: string; ref?: StepRef }
export type SavedFilter = { id: string; name: string; query: string }
export type FilterFile = { v: 1; filters: readonly SavedFilter[] }
export type Snapshot<T> = { value: T; raw: string | null }

export { makeRows } from './rows';
export { parseQuery, formatQuery } from './parser';
export { fromBasic, toBasic } from './basic';
export { runQuery } from './evaluate';
export { parseFilters, serializeFilters } from './saved';
