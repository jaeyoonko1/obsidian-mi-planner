import { sha256 } from '../core/hash';

export class Conflict extends Error {
  constructor(readonly path: string, readonly expected: string | null, readonly actual: string | null) {
    super(`다른 곳에서 파일을 바꿨어요. 내용을 비교한 뒤 다시 저장하세요. (${path})`);
    this.name = 'Conflict';
  }
}

export function assertCurrent(path: string, expected: string | null, actual: string | null): void {
  if (expected === actual) return;
  // Callers may supply the original text or a full SHA-256 of the text.
  if (expected !== null && actual !== null && /^[a-f0-9]{64}$/.test(expected) && sha256(actual) === expected) return;
  throw new Conflict(path, expected, actual);
}

export function assertExact(path: string, expected: string | null, actual: string | null): void {
  if (expected !== actual) throw new Conflict(path, expected, actual);
}

export function assertVaultPath(path: string): void {
  if (!path.startsWith('MI/') || path.split('/').some(part => !part || part === '.' || part === '..') ||
      /[\\:\u0000-\u001f]/.test(path)) throw new Error('MI 볼트 경로를 확인하세요.');
}
