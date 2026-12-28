import type { Issue, Plan } from '../contract';
import { basename, dirname, notesRoot, type TreeNode } from '../core/noteTree';
import { noteFolder, type Definitions } from '../core/structure/definitions';

// MI_Planner f04aa8c web/js/tree.js:145–196, pagedialog.js:90–174.
export const systemRoot = (path: string) => [notesRoot + '/일지', notesRoot + '/MI 공정업무'].includes(path);

export function pageFamily(nodes: Map<string, TreeNode>, path: string) {
  const node = nodes.get(path);
  const parent = nodes.get(dirname(path));
  if (!node || !parent) throw Error('페이지가 이동했어요. 트리에서 다시 선택하세요.');
  const at = parent.children.indexOf(node);
  const root = parent.path === notesRoot;
  const descendants: TreeNode[] = [...node.children];
  for (const child of descendants) descendants.push(...child.children);
  const linked = [node, ...descendants].find(item => item.note?.issue);
  const blocked = systemRoot(path) ? '시스템 트리는 지울 수 없어요.' :
    linked ? linked.note!.issue + ' 이슈 페이지는 구조에서 관리하세요.' :
    root && node.file !== path && parent.children.every(child => child === node || child.file === child.path) ? '최상위 트리를 하나 이상 남기세요.' : '';
  return { node, parent, root, prev: parent.children[at - 1], next: parent.children[at + 1],
    outdent: !root && (node.file === path || dirname(parent.path) !== notesRoot), count: descendants.length,
    files: [node,...descendants].flatMap(child => child.file ? [child.file] : []), blocked };
}

export function pageName(value: string) {
  const title = value.trim();
  if (!title || /[<>:"/\\|?*#^[\]\x00-\x1f]|^\.|[. ]$/.test(title) ||
    /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(title)) {
    throw Error('파일 이름으로 쓸 수 있는 제목을 입력하세요.');
  }
  return title;
}

export function pageFolder(input: string) {
  const path = input.trim();
  if (!path) throw Error('폴더를 고르거나 경로를 입력하세요.');
  if (path === notesRoot) return path;
  const relative = path.startsWith(notesRoot + '/') ? path.slice(notesRoot.length + 1) : path;
  if (relative.split('/').some(part => pageName(part) !== part)) throw Error('폴더 이름 앞뒤의 공백을 지우세요.');
  return notesRoot + '/' + relative;
}

export function placement(mode: string, folder: string, today: string, issue: Partial<Issue>,
  definitions: Definitions, type = '', plan?: Plan) {
  if (mode === 'folder') return { folder: pageFolder(folder), by: '지정한 폴더' };
  if (mode === 'journal') {
    const date = issue.planned || issue.due || today;
    return { folder: notesRoot + '/일지/' + date.slice(0, 4) + '/' + date.slice(0, 7), by: '이슈 날짜가 속한 월' };
  }
  const values = Object.fromEntries(Object.entries(issue.fields ?? {}).map(([key, value]) =>
    [key, String(Array.isArray(value) ? value[0] ?? '' : value ?? '')]));
  const path = noteFolder(definitions.locations, {
    ...values, issue: issue.id ?? '', level: issue.level || 'issue', status: issue.status || 'todo',
    priority: issue.priority || 'normal', requester: issue.requester ?? '', type,
    product: plan?.productName ?? '', plan: plan?.plan ?? '', step: issue.step ?? '',
  });
  return { folder: pageFolder(path), by: path === notesRoot ? '기본 위치' : '첫 번째로 맞은 규칙' };
}

export function previewFolders(path: string, nodes: Map<string, TreeNode>): string[] {
  const missing = [];
  for (let part = path; part && part !== notesRoot && !nodes.has(part); part = dirname(part)) missing.unshift(basename(part));
  return missing;
}
