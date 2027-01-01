import type { Data, Note } from '../contract';

export const notesRoot = 'MI/노트';
export const treePath = 'MI/.mi/tree.json';
export type FolderOrder = Record<string, number>;
export type Zone = 'in' | 'b' | 'a';
export interface TreeNode { path: string; name: string; note?: Note; file?: string; children: TreeNode[]; order: number }
export const inNoteTree = (path:string) => path.startsWith(notesRoot + '/') &&
  path.split('/').every(part => part && !part.startsWith('.'));
export const isAttached = (path:string) => /^MI\/첨부\/[^/\\]+$/.test(path);
export const extension = (path:string) => path.match(/\.[^./]+$/)?.[0] ?? '';
export const isPresentation = (path: string) => /\.pptx$/i.test(path);
export const isBranch = (node: TreeNode) => node.file !== node.path && node.note?.path !== node.path;
export const nodeKey = (node: TreeNode) => node.note?.id ?? node.path;
export function sameNoteDisplay(previous: Note, current?: Note): boolean {
  return !!current && previous.path === current.path && previous.title === current.title &&
    previous.order === current.order && previous.page === current.page && previous.issue === current.issue;
}
export const dirname = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')));
export const basename = (path: string) => path.slice(path.lastIndexOf('/') + 1);
export const join = (dir: string, name: string) => dir ? dir + '/' + name : name;
export const folderBody = (path: string) => join(path, basename(path) + '.md');
export const isBody = (path: string) => dirname(path) !== notesRoot && !!dirname(path) && path.replace(/\.md$/i,'.md') === folderBody(dirname(path));
export const nodePath = (file: string) => isBody(file) ? dirname(file) : file;
export const logicalPath = (file: string) => nodePath(file).replace(/\.md$/i, '');
export const zone = (fraction: number): Zone => fraction < .3 ? 'b' : fraction > .7 ? 'a' : 'in';
export function assertMove(source: string, target: string) {
  if (target === source || target.startsWith(source + '/')) throw new Error('자기 자신이나 자기 하위로 옮길 수 없어요.');
}

export function available(path: string, occupied: (path:string)=>boolean, file = true) {
  const suffix = file ? extension(path) : '';
  const stem = path.slice(0,path.length-suffix.length);
  let result = path;
  for (let n = 2; occupied(result); n++) result = stem + ' (' + n + ')' + suffix;
  return result;
}

export function conversion(file: string, kind: (path:string)=>'folder'|'file'|undefined) {
  const base = file.replace(/\.md$/i, '');
  if (base === file) throw new Error('마크다운 노트를 선택하세요.');
  const folder = available(base, p => kind(p) === 'file' || !!kind(folderBody(p)), false);
  return { folder, body: folderBody(folder), created: !kind(folder) };
}

export function remap(order: FolderOrder, from: string, to: string) {
  const next: FolderOrder = {};
  for (const [path, value] of Object.entries(order)) {
    next[path === from || path.startsWith(from + '/') ? to + path.slice(from.length) : path] = value;
  }
  return next;
}

export function noteTree(notes: Iterable<Note>, order: FolderOrder, tree?: {files:Iterable<string>; folders:Iterable<string>; duplicates?:ReadonlyMap<string,string>}): Map<string, TreeNode> {
  const root: TreeNode = { path: notesRoot, name: '노트', children: [], order: 0 };
  const nodes = new Map<string, TreeNode>([[notesRoot, root]]);
  function folder(path: string): TreeNode {
    const existing = nodes.get(path);
    if (existing) return existing;
    const node = { path, name: basename(path), children: [], order: order[path] ?? Number.MAX_SAFE_INTEGER };
    folder(dirname(path)).children.push(node);
    nodes.set(path, node);
    return node;
  }
  for (const path of tree?.folders ?? []) if (inNoteTree(path)) folder(path);
  for (const note of notes) {
    if (!inNoteTree(note.path)) continue;
    if (isBody(note.path)) {
      const node = folder(dirname(note.path));
      node.note = note;
      node.order = order[node.path] ?? note.order;
    } else {
      // A raw Markdown import can acquire metadata after the binary write.
      const node = { path: note.path, name: note.title, note, children: [], order: order[note.path] ?? note.order };
      folder(dirname(note.path)).children.push(node);
      nodes.set(note.path, node);
    }
  }
  for (const path of tree?.files ?? []) {
    if (!inNoteTree(path) || nodes.has(path)) continue;
    if (isBody(path)) {
      const node = folder(dirname(path));
      if (!node.note) node.file = path;
      continue;
    }
    const node = {path, name:basename(path).replace(/\.[^.]+$/, ''), file:path, children:[],
      order:order[path] ?? Number.MAX_SAFE_INTEGER};
    folder(dirname(path)).children.push(node);
    nodes.set(path,node);
  }
  // Conflict copies outside the notes directory keep their real path and open as source.
  for (const path of tree?.duplicates?.keys() ?? []) {
    if (inNoteTree(path)) continue;
    const node = {path, name:basename(path).replace(/\.md$/i,''), file:path, children:[], order:Number.MAX_SAFE_INTEGER};
    root.children.push(node);
    nodes.set(path,node);
  }
  for (const node of nodes.values()) node.children.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'ko'));
  return nodes;
}

export function noteBranchPaths(nodes: ReadonlyMap<string, TreeNode>): string[] {
  return [...nodes.values()].filter(node => node.path !== notesRoot && isBranch(node)).map(node => node.path);
}

export const noteIconGroups = [
  ['문서', 'file-text 문서', 'notebook 공책', 'book-open 펼친책', 'library 서재', 'bookmark 책갈피', 'files 파일', 'clipboard 클립보드', 'archive 보관함'],
  ['업무', 'briefcase 서류가방', 'calendar 달력', 'clock 시계', 'list-checks 체크리스트', 'check-circle 완료', 'flag 깃발', 'target 목표', 'milestone 이정표'],
  ['실험', 'flask-conical 플라스크', 'microscope 현미경', 'test-tube 시험관', 'atom 원자', 'magnet 자석', 'ruler 자', 'scan-line 스캔', 'activity 파형'],
  ['분석', 'table 표', 'calculator 계산기', 'sigma 합계', 'database 데이터베이스', 'chart-line 선그래프', 'chart-pie 원그래프', 'binary 이진수', 'network 네트워크'],
  ['협업', 'user 사용자', 'users 팀', 'message-circle 대화', 'mail 메일', 'phone 전화', 'presentation 발표', 'share-2 공유', 'link 링크'],
  ['표시', 'star 별', 'heart 하트', 'lightbulb 전구', 'zap 번개', 'tag 태그', 'pin 핀', 'diamond 다이아몬드', 'layers 레이어'],
  ['보조', 'box 상자', 'package 패키지', 'pencil 연필', 'image 이미지', 'code 코드', 'lock 자물쇠', 'sun 해', 'moon 달'],
].map(([group, ...items]) => ({ group, items: items.map(item => {
  const [shape, label] = item.split(' ');
  return { shape, label };
}) }));

export const noteIconColors = {
  red: '빨강', orange: '주황', amber: '호박', lime: '연두', green: '초록', teal: '청록',
  sky: '하늘', blue: '파랑', indigo: '남색', violet: '보라', fuchsia: '자홍', pink: '분홍',
};
const shapes = new Set(noteIconGroups.flatMap(group => group.items.map(item => item.shape)));
export type NoteTint = { color: keyof typeof noteIconColors; saturation?: number };
export type NoteIcon = NoteTint & { shape: string };
export const noteIconKey = (id: string) => 'noteIcon:' + id;
// 0.8.23 rejects a third icon field and reserves the whole noteIcon: prefix.
export const saturationKey = (id: string) => 'noteSaturation:' + id;
export const maxSaturation = 150;
export function readSaturation(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= maxSaturation ? value : 100;
}
export function readNoteIcon(value: unknown): NoteIcon | null {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 2) return null;
  const {shape, color} = value as NoteIcon;
  return shapes.has(shape) && typeof color === 'string' && Object.prototype.hasOwnProperty.call(noteIconColors, color)
    ? {shape, color} : null;
}

export const iconStatePath = 'MI/.mi/state.json';

export function ownNoteIcon(data: Data, id: string) {
  const icon = readNoteIcon(data.state(noteIconKey(id), null));
  if (icon) icon.saturation = readSaturation(data.state(saturationKey(id), null));
  return icon;
}

// The workspace already indexes files by path. Only visit the ancestor chain.
export function ancestorColor(data: Data, path: string): NoteTint | undefined {
  for (let dir = dirname(nodePath(path)); dir.startsWith(notesRoot + '/'); dir = dirname(dir)) {
    const id = data.noteIdAt?.(folderBody(dir));
    const icon = id && ownNoteIcon(data, id);
    if (icon) return {color:icon.color, saturation:icon.saturation};
  }
}
