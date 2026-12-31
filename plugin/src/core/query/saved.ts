import { isObject } from '../model';
import { formatQuery, parseQuery } from './parser';
import type { FilterFile, Result, SavedFilter } from './index';

function invalid(message: string): Result<never> {
  return { ok: false, error: { offset: 0, length: 0, message } };
}

function validate(file: unknown): Result<FilterFile> {
  if (!isObject(file) || file.v !== 1 || !Array.isArray(file.filters)) {
    return invalid('지원하지 않는 필터 파일이에요. 버전과 목록을 확인하세요.');
  }
  const ids = new Set<string>(), names = new Set<string>();
  const filters: SavedFilter[] = [];
  for (const entry of file.filters) {
    if (!isObject(entry) || typeof entry.id !== 'string' || !entry.id.trim() || ids.has(entry.id) ||
        typeof entry.name !== 'string' || typeof entry.query !== 'string') {
      return invalid('저장 필터 형식이 잘못됐어요. 고유 ID와 이름, 조건식을 확인하세요.');
    }
    const name = entry.name.trim().normalize('NFC');
    const key = name.toLowerCase();
    if (!name || names.has(key)) return invalid('이름이 비었거나 중복돼요. 다른 필터 이름을 입력하세요.');
    const parsed = parseQuery(entry.query);
    if (!parsed.ok) return parsed;
    const query = formatQuery(parsed.value);
    if (query.length > 4096) return invalid('저장할 조건식이 길어요. 조건을 줄여 다시 저장하세요.');
    ids.add(entry.id);
    names.add(key);
    filters.push({ ...entry, id: entry.id, name, query });
  }
  return { ok: true, value: { ...file, v: 1, filters } };
}

export function parseFilters(raw: string | null): Result<FilterFile> {
  if (raw === null) return { ok: true, value: { v: 1, filters: [] } };
  let file: unknown;
  try { file = JSON.parse(raw); }
  catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return invalid('필터 파일을 읽지 못했어요. JSON 형식과 보관본을 확인하세요.');
  }
  return validate(file);
}

export function serializeFilters(file: FilterFile): Result<string> {
  const result = validate(file);
  return result.ok ? { ok: true, value: JSON.stringify(result.value, null, 2) + '\n' } : result;
}
