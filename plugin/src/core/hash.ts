import { createHash } from 'node:crypto';

export function sha256(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

export function shortHash(data: string | Uint8Array, length = 12): string {
  if (!Number.isInteger(length) || length < 1 || length > 64) {
    throw new RangeError('Short hash length must be an integer from 1 through 64.');
  }
  return sha256(data).slice(0, length);
}
