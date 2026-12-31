import { isDeepStrictEqual } from 'node:util';
import type { Context, Data, Note, TreeMove, Write } from '../contract';
import { replaceFrontmatter, splitDocument, workspaceParser } from './document';
import { sha256 } from '../core/hash';
import {
  ancestorColor, iconStatePath, noteIconKey, ownNoteIcon, readNoteIcon, readSaturation, saturationKey, assertMove, available, basename, conversion, dirname, extension, folderBody, isBody, isPresentation, join, nodePath,
  notesRoot, noteTree, remap, treePath, type FolderOrder, type NoteIcon, type Zone,
} from '../core/noteTree';

export const pendingChild = new WeakMap<Data, string>();
export const expanded = new WeakMap<Data, Set<string>>();
export const isTreeMoving = (data:Data) => data.tree?.moving() ?? false;
type OpenNote = { path: () => string; flush: () => Promise<boolean> };
const editors = new WeakMap<Data,Set<OpenNote>>();
export function watchNote(data:Data, editor:OpenNote) {
  const entries = editors.get(data) ?? new Set<OpenNote>();
  editors.set(data,entries);
  entries.add(editor);
  return () => entries.delete(editor);
}
export async function saveOpenNotes(data:Data, ...paths:string[]) {
  for (const editor of [...editors.get(data) ?? []]) {
    const file = editor.path();
    if (paths.some(path => path === file || file.startsWith(path + '/')) && !await editor.flush()) {
      throw new Error('편집 내용을 먼저 저장하거나 충돌을 해결한 뒤 다시 시도하세요.');
    }
  }
}
const managed = (path:string) => path.startsWith(notesRoot + '/');
const files = (data:Data) => {
  if (!data.tree) throw new Error('볼트가 준비된 뒤 다시 시도하세요.');
  return data.tree;
};

async function snapshot(data: Data, ...paths:string[]) {
  // A flush may deliver vault events for a replacement at the same path.
  const selection = paths.map(path => {
    const kind = data.tree?.kind(path);
    const file = kind === 'folder' ? folderBody(path) : path;
    return {path,kind,file,id:data.noteIdAt?.(file)};
  });
  await saveOpenNotes(data,...paths);
  const text = await data.read(treePath);
  if (selection.some(({path,kind,file,id}) => data.tree?.kind(path) !== kind || data.noteIdAt?.(file) !== id))
    throw Error('선택한 항목이 바뀌었어요. 트리에서 다시 확인하세요.');
  const order: FolderOrder = JSON.parse(text ?? '{}');
  if (!order || typeof order !== 'object' || Array.isArray(order) || !Object.values(order).every(Number.isFinite))
    throw Error('트리 순서 파일을 확인한 뒤 다시 시도하세요.');
  return { order, nodes: noteTree(data.notes.values(), order, data.tree),
    write: (next:FolderOrder):Write => ({path:treePath, text:JSON.stringify(next,null,2)+'\n', expected:text === null ? null : sha256(text)}) };
}

async function refresh(ctx:Context, from:string, to:string, reveal?:string) {
  const data = ctx.data;
  const open = expanded.get(data) ?? new Set(data.state<string[]>('navigationOpen', ['journals']));
  if (from !== to) for (const path of [...open]) {
    if (path !== from && !path.startsWith(from + '/')) continue;
    open.delete(path);
    if (to) open.add(to + path.slice(from.length));
  }
  if (reveal) open.add(reveal);
  expanded.set(data, open);
  ctx.refresh();
  try {
    if (from !== to) {
      const automatic = data.state<string[]>('autoPageFolders',[]);
      if (automatic.some(path => path === from || path.startsWith(from+'/'))) {
        const next = automatic.flatMap(path => path === from || path.startsWith(from+'/') ?
          (to ? [to + path.slice(from.length)] : []) : [path]);
        await data.remember('autoPageFolders',next);
      }
    }
    await data.remember('navigationOpen', [...open]);
  }
  catch (error) {
    console.error('MI Planner failed to persist expanded nodes.', error);
    ctx.notify('트리 펼침 상태를 저장하지 못했어요.');
  }
}

function convert(data:Data, from:string, moves:TreeMove[], order:FolderOrder) {
  const tree = files(data);
  const plan = conversion(from, tree.kind);
  moves.push({from, to:plan.body, create:plan.created ? plan.folder : undefined});
  if (managed(from)) {
    const note = [...data.notes.values()].find(n => n.path === from);
    order[plan.folder] = order[from] ?? note?.order ?? order[plan.folder] ?? 0;
    delete order[from];
  }
  return plan.folder;
}

function addMove(data:Data, moves:TreeMove[], source:string, dest:string) {
  if (source === dest) return;
  const tree = files(data);
  moves.push({from:source, to:dest});
  if (tree.kind(source) === 'folder' && basename(source) !== basename(dest)) {
    if (tree.kind(join(source,basename(dest)+'.md'))) throw new Error('폴더 안에 같은 이름의 노트가 있어요.');
    const body = [...tree.files].find(path => dirname(path) === source && isBody(path));
    if (!body) return;
    const name = basename(dest) + extension(body);
    if (tree.kind(join(source, name))) throw new Error('폴더 안에 같은 이름의 노트가 있어요.');
    moves.push({from:join(dest, basename(body)), to:join(dest, name)});
  }
}

function between(prev?:number, next?:number):number|undefined {
  const value = prev === undefined ? next === undefined ? 0 : next - 1
    : next === undefined ? prev + 1 : (prev + next) / 2;
  if (![prev,next,value].every(n => n === undefined || (Number.isFinite(n) && Math.abs(n) < 1e12))) return;
  if ((prev !== undefined && value <= prev) || (next !== undefined && value >= next)) return;
  return value;
}

async function readNote(data:Data, note:Note, path = note.path) {
  const text = await data.read(path);
  if (text === null) throw new Error('노트가 이동됐어요. 새로 고친 뒤 다시 시도하세요.');
  const yaml = workspaceParser(data);
  const {fields,prefix,body} = splitDocument(text,yaml);
  if (fields.mi_type !== 'note' || fields.mi_id !== note.id)
    throw Error('노트가 바뀌었어요. 트리에서 다시 확인하세요.');
  return {text,fields,prefix,body,yaml};
}

async function noteOrder(data:Data, note:Note, path:string, order:number, ranks:FolderOrder, writes:Write[]) {
  const {text,fields,prefix,body,yaml} = await readNote(data,note,path);
  const current = typeof fields.mi_order === 'number' && Number.isFinite(fields.mi_order) ? fields.mi_order : 0;
  if (current !== note.order) throw Error('노트 순서가 바뀌었어요. 트리에서 다시 확인하세요.');
  const updated = {...fields,mi_order:order};
  // Keep YAML comments, quoting, line endings and the original document terminator.
  const header = 'mi_order' in fields
    ? prefix.replace(/^(mi_order[ \t]*:[ \t]*)[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?(?=[ \t]*(?:#.*)?$)/im,
        (_,key:string) => key + order)
    : prefix.replace(/^(---[ \t]*)(\r?\n)/,(_,start:string,eol:string) => start + eol + 'mi_order: ' + order + eol);
  let next = header + body;
  if (header === prefix || /^\s*\{/.test(prefix.slice(prefix.indexOf('\n')+1))) {
    // Only serialize a canonical mapping if the unedited round trip is byte-identical.
    if (replaceFrontmatter(text,fields,yaml) !== text) { ranks[path] = order; return; }
    // The tree file holds the order of a note whose header is too unusual to edit safely.
    try { next = replaceFrontmatter(text,updated,yaml); }
    catch { ranks[path] = order; return; }
  }
  if (!isDeepStrictEqual(splitDocument(next,yaml).fields,updated)) { ranks[path] = order; return; }
  writes.push({path,text:next,expected:sha256(text)});
}

interface FilePlacement {
  create?:(path:string)=>Promise<void>;
  exists:(path:string)=>Promise<boolean>;
  apply:NonNullable<Data['tree']>['apply'];
}

export async function moveEntry(ctx:Context, source:string, target:string, zone:Zone, drop?:FilePlacement):Promise<string> {
  const data = ctx.data, tree = files(data);
  if (!drop?.create && (!drop || managed(source)) && isBody(source) && tree.kind(source) === 'file') source = nodePath(source);
  if (isBody(target) && tree.kind(target) === 'file') target = nodePath(target);
  assertMove(source, target);
  const {order, nodes, write} = await snapshot(data,source,...(target===notesRoot ? [] : [target]));
  const moves:TreeMove[] = [];
  const file = !!drop?.create || tree.kind(source) === 'file';
  if ((!drop?.create && !tree.kind(source)) || !tree.kind(target) || (drop && !nodes.has(target)))
    throw new Error('옮길 항목과 대상 경로를 확인하세요.');
  if (zone === 'in' && tree.kind(target) === 'file' && managed(target) && !nodes.get(target)?.note) zone = 'a';
  const convertTarget = zone === 'in' && tree.kind(target) === 'file';
  const src = nodes.get(source);
  const targetNote = nodes.get(target)?.note;
  if (src?.note) await readNote(data,src.note);
  if (convertTarget && targetNote) await readNote(data,targetNote);
  const parent = zone !== 'in' ? dirname(target) : convertTarget ? convert(data,target,moves,order) : target;
  assertMove(source, parent);
  const desired = join(parent, basename(source));
  const occupied = new Set<string>();
  const free = () => available(desired, p => (p !== source && !!tree.kind(p)) || moves.some(move => move.to === p)
    || occupied.has(p) || (file && isBody(p))
    || (!file && basename(source) !== basename(p) && !!tree.kind(join(source, basename(p)+'.md'))), file);
  let path = free();
  while (drop && path !== source && await drop.exists(path)) {
    occupied.add(path);
    path = free();
  }
  if (!drop?.create) addMove(data, moves, source, path);
  const siblings = (nodes.get(parent)?.children ?? []).filter(n => n.path !== source);
  const offset = zone === 'in' ? siblings.length : siblings.findIndex(n=>n.path === target) + Number(zone === 'a');
  const next = drop?.create ? order : remap(order, source, path);
  const id = src?.note?.id;
  const own = id && dirname(source) !== parent && managed(parent) && ownNoteIcon(data,id);
  const originalSaturation = id && own ? data.state(saturationKey(id),null) : null;
  const parentNote = nodes.get(convertTarget ? target : parent)?.note;
  const tint = own && ((parentNote && ownNoteIcon(data,parentNote.id)) ??
    ancestorColor(data,convertTarget ? target : parent));
  // A reorder has no native rename step to run the store's save guard.
  if (path === source && file && isPresentation(source)) await ctx.office?.flush(source);
  const markdown = file && order[source] === undefined ? src?.note : undefined;
  const children = siblings.map(n => ({path:n.path, markdown:n.note?.path === n.path && order[n.path] === undefined ? n.note : undefined, order:n.order}));
  children.splice(offset, 0, {path, markdown, order:src?.order ?? -1});
  const value = offset >= 0
    ? between(children[offset-1]?.order, children[offset+1]?.order) : undefined;
  await (drop?.apply ?? tree.apply)(moves, async () => {
    await drop?.create?.(path);
    const writes:Write[] = [];
    if (managed(source) && !managed(path)) for (const key of Object.keys(next)) {
      if (key === path || key.startsWith(path+'/')) delete next[key];
    }
    if (managed(path) && value !== undefined) {
      if (markdown) await noteOrder(data,markdown,path,value,next,writes);
      else next[path] = value;
    } else if (managed(path)) for (const [index, child] of children.entries()) {
      if (drop || !child.markdown) next[child.path] = index;
      else if (child.order !== index) {
        await noteOrder(data,child.markdown,child.path,index,next,writes);
      }
    }
    if (managed(source) || managed(path)) writes.push(write(next));
    if (id && own && tint && (own.color !== tint.color || own.saturation !== tint.saturation)) {
      const icons = await iconEdit(data);
      icons.set(id,{...tint,shape:own.shape},{shape:own.shape,color:own.color},originalSaturation);
      writes.push(...icons.writes());
    }
    return writes;
  }, (path === source ? '순서를 바꿨어요 · ' : '옮겼어요 · ') + basename(path).replace(/\.md$/i,''));
  if (desired !== path || (convertTarget && parent !== target.slice(0,-3))) {
    ctx.notify('같은 이름이 있어 번호를 붙였어요. ' + (desired !== path ? basename(path) : basename(parent)));
  }
  if (managed(source) || managed(path)) await refresh(ctx,source,path,zone === 'in' ? parent : undefined);
  return path;
}

// Only changed keys participate in replay. An older client may edit the shape
// while a saturation-only change is on the undo stack.
async function iconEdit(data:Data) {
  const expected = await data.read(iconStatePath);
  const state = JSON.parse(expected ?? '{}');
  if (!state || typeof state !== 'object' || Array.isArray(state)) throw new Error('보기 설정 파일의 형식을 확인한 뒤 다시 시도하세요.');
  const iconKeys:string[] = [];
  function put(key:string, value:unknown) {
    if (isDeepStrictEqual(state[key],value)) return;
    if (value === undefined) delete state[key];
    else state[key] = value;
    iconKeys.push(key);
  }
  function set(id:string, choice:NoteIcon|null, original:unknown=data.state(noteIconKey(id),null),
      originalSaturation:unknown=data.state(saturationKey(id),null)) {
    const key = noteIconKey(id), sat = saturationKey(id);
    if (!isDeepStrictEqual(state[key] ?? null, original ?? null) ||
        !isDeepStrictEqual(state[sat] ?? null, originalSaturation ?? null))
      throw Error('다른 창에서 아이콘을 바꿨어요. 다시 열어 확인하세요.');
    const value = readSaturation(choice?.saturation);
    put(key, choice ? {shape:choice.shape,color:choice.color} : undefined);
    put(sat, value === 100 ? undefined : value);
  }
  const writes = ():Write[] => iconKeys.length ? [{path:iconStatePath,expected,text:JSON.stringify(state),iconKeys}] : [];
  return {state,set,writes};
}

export async function copyNoteIcon(data:Data, source:string, id:string):Promise<Write[]> {
  const icons = await iconEdit(data);
  const icon = readNoteIcon(icons.state[noteIconKey(source)]);
  if (icon) icons.set(id,{...icon,saturation:readSaturation(icons.state[saturationKey(source)])},null,null);
  return icons.writes();
}

/** Give a note and every note below it one colour, as a single undo step. Returns how many own colours it replaced. */
export async function setBranchColor(data:Data, noteId:string, choice:NoteIcon|null, original:unknown,
    originalSaturation:unknown=data.state(saturationKey(noteId),null), cascade=true):Promise<number> {
  const root = data.notes.get(noteId);
  if (!root) throw new Error('노트를 찾지 못했어요. 탐색기에서 다시 확인하세요.');
  const branch = nodePath(root.path) + '/';
  const icons = await iconEdit(data);
  icons.set(noteId,choice,original,originalSaturation);
  let replaced = 0;
  if (choice && cascade) for (const note of data.notes.values()) {
    if (note.id === noteId || !nodePath(note.path).startsWith(branch)) continue;
    const own = readNoteIcon(icons.state[noteIconKey(note.id)]);
    if (!own || (own.color === choice.color &&
        readSaturation(icons.state[saturationKey(note.id)]) === readSaturation(choice.saturation))) continue;
    icons.set(note.id,{...choice,shape:own.shape});
    replaced++;
  }
  const writes = icons.writes();
  if (writes.length) await data.commit('노트 아이콘 색',writes);
  return replaced;
}

export async function ensureFolderNote(ctx:Context, path:string):Promise<string> {
  const data = ctx.data, tree = files(data);
  if (tree.kind(path) === 'file' && isBody(path)) return dirname(path);
  let folder = path;
  if (tree.kind(path) === 'file') {
    const {order,write,nodes} = await snapshot(data,path);
    if (managed(path) && !nodes.get(path)?.note) throw Error('일반 파일에는 하위 페이지를 넣을 수 없어요. 폴더를 선택하세요.');
    const note = nodes.get(path)?.note;
    if (note) await readNote(data,note);
    const moves: TreeMove[] = [];
    folder = convert(data,path,moves,order);
    await tree.apply(moves,async () => managed(path) ? [write(order)] : []);
    if (folder !== path.slice(0,-3)) ctx.notify('같은 이름이 있어 번호를 붙였어요. ' + basename(folder));
  } else if (!tree.kind(folderBody(folder)) && ![...tree.files].some(file=>dirname(file)===folder && isBody(file))) {
    if (managed(folder)) await ctx.newNote(basename(folder), undefined, folder);
    else await tree.plain(folderBody(folder));
  }
  if (managed(folder)) await refresh(ctx,path,folder,folder);
  return folder;
}

export async function newChild(ctx:Context, path:string):Promise<void> {
  const tree = files(ctx.data);
  if (tree.kind(path)==='file' && managed(path) && ![...ctx.data.notes.values()].some(note=>note.path===path))
    throw Error('일반 파일에는 하위 페이지를 넣을 수 없어요. 폴더를 선택하세요.');
  ctx.action(managed(path) || path === notesRoot ? 'child-note' : 'child-plain', path);
}

export async function childFolder(ctx:Context,path:string):Promise<string> {
  const kind = files(ctx.data).kind(path);
  if (kind === 'file') return ensureFolderNote(ctx,path);
  if (!kind && path !== notesRoot) throw Error('상위 노트가 이동했어요. 위치를 다시 확인하세요.');
  if (managed(path)) await refresh(ctx,path,path,path);
  return path;
}

export async function renameEntry(ctx:Context,path:string,title:string,expectedId?:string):Promise<string> {
  const data = ctx.data, tree = files(data);
  if (tree.kind(path) === 'file' && isBody(path)) path = dirname(path);
  const folder = tree.kind(path) === 'folder';
  const suffix = folder ? '' : extension(path);
  title = title.trim();
  if (suffix && title.toLowerCase().endsWith(suffix.toLowerCase())) title = title.slice(0,-suffix.length);
  if (!title || /^[.]|[. ]$|[\\/:*?"<>|\x00-\x1f]/.test(title)) throw new Error('사용할 수 있는 이름을 입력하세요.');
  const dest = join(dirname(path), title + suffix);
  if (path === dest) return path;
  if (!folder && isBody(dest)) throw Error('상위 폴더와 다른 이름을 입력하세요.');
  if (tree.kind(dest)) throw new Error('같은 이름이 있어요. 다른 이름을 입력하세요.');
  const {order,write,nodes} = await snapshot(data,path);
  const note = nodes.get(path)?.note;
  if (expectedId && note?.id !== expectedId) throw Error('노트가 이동했어요. 제목을 다시 확인하세요.');
  if (note) await readNote(data,note);
  const moves:TreeMove[] = [];
  addMove(data,moves,path,dest);
  // Tied ranks (including unranked files) sort by name. Freeze the existing
  // sibling sequence only when that tie-break would move the renamed row.
  const siblings = nodes.get(dirname(path))?.children ?? [];
  const index = siblings.findIndex(node => node.path === path);
  const node = siblings[index];
  const name = basename(dest).slice(0, basename(dest).length - suffix.length);
  const before = siblings[index-1], after = siblings[index+1];
  if (node && ((before?.order === node.order && before.name.localeCompare(name,'ko') > 0) ||
      (after?.order === node.order && after.name.localeCompare(name,'ko') < 0))) {
    siblings.forEach((sibling,rank) => { order[sibling.path] = rank; });
  }
  const ranked = Object.keys(order).some(key => key === path || key.startsWith(path+'/'));
  await tree.apply(moves,async () => ranked ? [write(remap(order,path,dest))] : [], '이름을 바꿨어요 · ' + title);
  await refresh(ctx,path,dest);
  return dest;
}

export async function trashEntry(ctx:Context,path:string,confirmed?:readonly string[],confirmedNotes?:ReadonlyMap<string,string>):Promise<boolean> {
  if (!managed(path)) throw new Error('노트 트리 안에서 선택하세요.');
  const data = ctx.data, tree = files(data);
  const {order,write,nodes} = await snapshot(data,path);
  const inside = (p:string) => p === path || p.startsWith(path+'/');
  const ranked = Object.keys(order).filter(inside);
  for (const key of ranked) delete order[key];
  const other = [...nodes.values()].flatMap(node => node.file && inside(node.file) ? [node.file] : []);
  if (confirmed) {
    const expected = new Set(confirmed);
    if (other.length !== expected.size || other.some(file => !expected.has(file))) {
      throw Error('파일이 바뀌었어요. 트리에서 다시 확인하세요.');
    }
  }
  const notes = [...data.notes.values()].filter(note => inside(note.path));
  if (confirmedNotes && (confirmedNotes.size !== notes.length || notes.some(note => confirmedNotes.get(note.path) !== note.id)))
    throw Error('노트가 바뀌었어요. 트리에서 다시 확인하세요.');
  const writes:Write[] = [];
  for (const note of notes) {
    const {text} = await readNote(data,note);
    writes.push({path:note.path,trash:true,expected:sha256(text)});
  }
  if (other.length || !notes.length) {
    await tree.trashBranch(path,[...other,...notes.map(note=>note.path)],ranked.length ? write(order) : undefined);
    await refresh(ctx,path,'');
    return false;
  }
  await data.commit('페이지 휴지통', [...writes,write(order)]);
  for (const key of [...nodes.keys()].filter(inside).sort((a,b) => b.length-a.length)) {
    if (tree.kind(key) === 'folder') await tree.prune(key);
  }
  await refresh(ctx,path,'');
  return true;
}
