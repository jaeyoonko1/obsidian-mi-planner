import { randomBytes } from 'node:crypto';

type SequentialPrefix = 'T' | 'N';
type RandomPrefix = 'P' | 'PL' | 'S';
type SequentialId<P extends SequentialPrefix = SequentialPrefix> = `${P}-${number}`;
type RandomId<P extends RandomPrefix = RandomPrefix> = `${P}-${string}`;

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function nextSequentialId<P extends SequentialPrefix>(
  prefix: P,
  savedSequence: number,
  existingIds: Iterable<string>,
): { id: SequentialId<P>; sequence: number } {
  if (!Number.isSafeInteger(savedSequence) || savedSequence < 0) {
    throw new RangeError('Saved ID sequence must be a nonnegative safe integer.');
  }
  const format = new RegExp(`^${prefix}-(\\d{4,})$`);
  let maximum = savedSequence;
  for (const id of existingIds) {
    const match = format.exec(id);
    if (match) maximum = Math.max(maximum, Number(match[1]));
  }
  const sequence = maximum + 1;
  if (!Number.isSafeInteger(sequence)) throw new RangeError('ID sequence exhausted.');
  const id = `${prefix}-${String(sequence).padStart(4, '0')}` as SequentialId<P>;
  return { id, sequence };
}

export function nextRandomId<P extends RandomPrefix>(
  prefix: P,
  hasId: (id: RandomId<P>) => boolean,
  drawBytes: (size: number) => Uint8Array = randomBytes,
): RandomId<P> {
  for (let attempt = 0; attempt < 128; attempt++) {
    const bytes = drawBytes(6);
    if (bytes.length !== 6) throw new RangeError('Random ID source must return six bytes.');
    let suffix = '';
    for (const byte of bytes) suffix += CROCKFORD[byte & 31];
    const id = `${prefix}-${suffix}` as RandomId<P>;
    if (!hasId(id)) return id;
  }
  throw new Error(`Unable to allocate a unique ${prefix} ID after 128 attempts.`);
}
