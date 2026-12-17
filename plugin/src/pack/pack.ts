
import type { RecordFields, Write } from '../contract';
import { isObject as record } from '../core/model';
import { sha256 } from '../core/hash';
import { readZip, safeSegment, writeZip } from '../import/zip';

interface Manifest {
  format: 'mi-pack';
  format_version: 1;
  product: { id: string; name: string };
  owner: string;
  ver: number;
  exported_at: string;
  files: { path: string; sha256: string }[];
}

type ParseFields = (text: string) => RecordFields;
export type Pack = { manifest: Manifest; files: Map<string, string> };
export type PackStatus = 'new' | 'same' | 'changed' | 'local';
type PackEntry = { name: string; path: string; text: string; previous: string | null; status: PackStatus };
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const encoder = new TextEncoder();

function requireFileName(path: string): boolean {
  return safeSegment(path) && !path.startsWith('.') && path.length <= 160 && /\.(?:md|steps\.tsv)$/.test(path);
}

export function validProductName(value: string): boolean {
  return safeSegment(value) && !value.startsWith('.') && value === value.trim() && value.length <= 140;
}

function validateMetadata(manifest: Manifest, files: ReadonlyMap<string, string>, parse: ParseFields): void {
  if (!files.has('_제품.md')) throw new Error('팩에 제품 정보 파일이 없어요.');
  const referenced = new Set<string>();
  const planIds = new Set<string>();
  let plans = 0;
  for (const [name, text] of files) {
    if (!name.endsWith('.md')) continue;
    const fields = parse(text);
    const pack = fields.mi_pack;
    if (!record(pack) || pack.owner !== manifest.owner || Number(pack.ver) !== manifest.ver) {
      throw new Error('팩과 파일의 담당 또는 버전이 달라요. (' + name + ')');
    }
    if (name === '_제품.md') {
      if (fields.mi_type !== 'product' || fields.mi_id !== manifest.product.id || fields.name !== manifest.product.name) {
        throw new Error('팩에 기록된 제품과 파일의 제품이 달라요.');
      }
      continue;
    }
    if (fields.mi_type !== 'plan' || fields.product !== manifest.product.id || typeof fields.mi_id !== 'string'
        || !/^PL-[A-Za-z0-9]+$/.test(fields.mi_id) || planIds.has(fields.mi_id)
        || typeof fields.plan !== 'string' || fields.plan + '.md' !== name) throw new Error('팩 안의 Plan 정보를 확인하세요. (' + name + ')');
    planIds.add(fields.mi_id);
    plans++;
    if (fields.steps_file !== undefined) {
      const sidecar = fields.steps_file;
      if (typeof sidecar !== 'string' || !requireFileName(sidecar) || !sidecar.endsWith('.steps.tsv')
          || !files.has(sidecar) || referenced.has(sidecar)) throw new Error('팩 안의 Step 옆 파일을 확인하세요. (' + name + ')');
      referenced.add(sidecar);
    }
  }
  if (!plans || [...files.keys()].some(path => path.endsWith('.steps.tsv') && !referenced.has(path))) {
    throw new Error('팩에 Plan이 없거나 연결되지 않은 Step 옆 파일이 있어요.');
  }
}

function parseManifest(text: string): Manifest {
  const value: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
  if (!record(value) || value.format !== 'mi-pack' || value.format_version !== 1 || !record(value.product)
      || typeof value.product.id !== 'string' || !/^P-[A-Za-z0-9]+$/.test(value.product.id)
      || typeof value.product.name !== 'string' || !validProductName(value.product.name)
      || typeof value.owner !== 'string' || !value.owner.trim() || value.owner.length > 200
      || typeof value.ver !== 'number' || !Number.isSafeInteger(value.ver) || value.ver < 1
      || typeof value.exported_at !== 'string' || !Number.isFinite(Date.parse(value.exported_at))
      || !Array.isArray(value.files) || value.files.length < 2) {
    throw new Error('제품 팩의 형식, 제품, 담당 또는 버전을 확인하세요.');
  }
  const paths = new Set<string>();
  for (const file of value.files) {
    if (!record(file) || typeof file.path !== 'string' || !requireFileName(file.path)
        || typeof file.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(file.sha256)) {
      throw new Error('제품 팩에 사용할 수 없는 파일 경로 또는 해시가 있어요.');
    }
    const key = file.path.normalize('NFC').toLowerCase();
    if (paths.has(key)) throw new Error('제품 팩에 같은 파일 이름이 있어요.');
    paths.add(key);
  }
  return value as unknown as Manifest;
}

export async function unpack(bytes: Uint8Array, parse: ParseFields): Promise<Pack> {
  const zipped = await readZip(bytes);
  const header = zipped.get('pack.json');
  if (!header) throw new Error('제품 팩의 pack.json을 찾을 수 없어요.');
  const manifest = parseManifest(decoder.decode(header));
  if (zipped.size !== manifest.files.length + 1) throw new Error('제품 팩에 목록에 없는 파일이 있어요.');
  const files = new Map<string, string>();
  for (const file of manifest.files) {
    const data = zipped.get(file.path);
    if (!data || sha256(data) !== file.sha256) throw new Error('제품 팩의 파일 해시가 달라요. 팩을 다시 받으세요. (' + file.path + ')');
    files.set(file.path, decoder.decode(data));
  }
  validateMetadata(manifest, files, parse);
  return { manifest, files };
}

export function buildPack(
  metadata: Omit<Manifest, 'files' | 'format' | 'format_version'>,
  files: Map<string, string>,
  parse: ParseFields,
): { manifest: Manifest; bytes: Uint8Array<ArrayBuffer> } {
  const zipped = new Map([...files].map(([name, text]) => [name, encoder.encode(text)]));
  const manifest = parseManifest(JSON.stringify({
    format: 'mi-pack', format_version: 1, ...metadata,
    files: [...zipped].map(([path, bytes]) => ({ path, sha256: sha256(bytes) })),
  }));
  validateMetadata(manifest, files, parse);
  zipped.set('pack.json', encoder.encode(JSON.stringify(manifest, null, 2)));
  return { manifest, bytes: writeZip(zipped) };
}

export const packLogPath = 'MI/.mi/packs.json';

interface PackLogEntry { ver: number; owner: string; files: Record<string, string> }
type PackLog = Record<string, PackLogEntry>;

function parseLog(text: string | null): PackLog {
  if (text === null) return {};
  const parsed: unknown = JSON.parse(text);
  if (!record(parsed) || Object.entries(parsed).some(([key, value]) => !/^P-[A-Za-z0-9]+$/.test(key)
      || !record(value) || !record(value.files) || typeof value.ver !== 'number' || typeof value.owner !== 'string')) {
    throw new Error('가져온 팩 기록의 형식을 확인하세요.');
  }
  return parsed as PackLog;
}

export async function previewPack(pack: Pack, read: (path: string) => Promise<string | null>) {
  const { manifest, files } = pack;
  const directory = 'MI/제품/' + manifest.product.name + '/';
  const originalLog = await read(packLogPath);
  const log = parseLog(originalLog);
  const last = log[manifest.product.id];
  const entries: PackEntry[] = await Promise.all(manifest.files.map(async ({ path: name, sha256: digest }) => {
    const path = directory + name;
    const previous = await read(path);
    const oldDigest = previous === null ? null : sha256(previous);
    const lastDigest = last?.files[name] ?? last?.files[path];
    const status: PackStatus = oldDigest === digest ? 'same'
      : previous === null ? 'new'
      : oldDigest === lastDigest ? 'changed' : 'local';
    return { name, path, text: files.get(name)!, previous, status };
  }));
  const nextEntry = { ver: manifest.ver, owner: manifest.owner, files: Object.fromEntries(manifest.files.map(file => [file.path, file.sha256])) };
  const nextLog = JSON.stringify({ ...log, [manifest.product.id]: nextEntry }, null, 2);
  const logWrite: Write = { path: packLogPath, text: nextLog, expected: originalLog };
  return { entries, logWrite, priorVersion: last?.ver };
}

export function packWrites(preview: Awaited<ReturnType<typeof previewPack>>): Write[] {
  const toWrite = preview.entries.filter(entry => entry.status !== 'same');
  // Sidecars must exist before Markdown indexing observes the new Plan.
  toWrite.sort((left, right) => Number(right.name.endsWith('.steps.tsv')) - Number(left.name.endsWith('.steps.tsv')));
  return [...toWrite.map(entry => ({ path: entry.path, text: entry.text, expected: entry.previous })), preview.logWrite];
}
