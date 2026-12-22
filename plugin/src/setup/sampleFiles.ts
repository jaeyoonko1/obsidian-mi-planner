import type { Data, Write } from '../contract';
import { sha256 } from '../core/hash';

type Sample = typeof import('mi:sample').default;
const chart = 'MI/첨부/w03-edge-compare.png';
const sampleKey = 'sampleFiles';
const imageBytes = (sample: Sample) => Uint8Array.from(atob(sample.image), char => char.charCodeAt(0));

export async function insertSample(data: Data, sample: Sample): Promise<void> {
  const created = data.state<Record<string,string>>(sampleKey, {});
  const pending = await Promise.all(Object.entries(sample.files).map(async ([path, text]): Promise<Write | null> =>
    await data.read(path) === null ? { path, text, expected: null } : null));
  const writes = pending.filter((entry): entry is Write => entry !== null);
  if (writes.length) {
    await data.commit('합성 샘플 추가', writes);
    for (const {path} of writes) created[path] = sha256(sample.files[path]);
    await data.remember(sampleKey, created);
  }
  if (!data.resource(chart)) {
    const bytes = imageBytes(sample);
    const path = await data.attach(new Blob([bytes], { type: 'image/png' }), 'w03-edge-compare.png');
    created[path] = sha256(bytes);
    await data.remember(sampleKey, created);
  }
}

export async function clearSample(data: Data, sample: Sample): Promise<number> {
  const created = data.state<Record<string,string>>(sampleKey, {});
  if (!created || !Object.keys(created).length) return 0;
  const writes: Write[] = [];
  // Never accept arbitrary paths or hashes from a vault's editable state file.
  for (const [path, text] of Object.entries(sample.files)) {
    const expected = sha256(text);
    if (created[path] !== expected) continue;
    const current = await data.read(path);
    if (current !== null && sha256(current) === expected) writes.push({path, trash:true, expected});
  }
  if (writes.length) await data.commit('예시 데이터 치우기', writes);
  const hash = sha256(imageBytes(sample));
  const image = created[chart] === hash && await data.trashUnchangedAttachment(chart, hash);
  await data.remember(sampleKey, {});
  return writes.length + Number(image);
}
