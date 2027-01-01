import { issueFileExists } from './stateFiles';
import { trackTitles } from './vaultTitles';
import { ArchiveIndex, archiveVersions, hiddenArchives, migrateBackups } from './backup';
import { isDeepStrictEqual } from 'node:util';
import { coldIndex, readPool, startupRead } from './coldIndex';
import type { App, FileSystemAdapter, Plugin, TFile } from 'obsidian';
import { copyWithPowerPoint } from '../office/source/powerpoint';
import { isZip } from '../office/source/signature';
import type { Data, HistoryNotice, Issue, Note, Plan, RecentFile, RecentKind, RecordFields } from '../contract';
import { taskTitle } from '../core/markdown/lines';
import { sha256 } from '../core/hash';
import { isDateKey, todayInSeoul } from '../core/dates';
import { backlinks, mentionText } from './backlinks';
import { issueMetadata, issueFromFrontmatter, noteFromFrontmatter, planFromFrontmatter } from '../core/model';
import { assertVaultPath, Conflict } from './conflict';
import { propertyLocation, splitDocument, workspaceYaml, type Yaml } from './document';
import { checkedTsv, Plans } from './plans';
import { HtmlStorage } from './html';
import { AgentFiles } from './agents';
import { Drafts } from './drafts';
import { boardPath, parseBoard } from '../core/structure/boards';
import { Store } from './store';
import { fileDrop, inspectSource, readDropTable } from './treeDrop';
import { iconStatePath as STATE, inNoteTree, isPresentation, notesRoot, readNoteIcon, remap, treePath, type FolderOrder } from '../core/noteTree';

const INDEX = 'MI/.mi/cache/index.json';

function indexable(path: string): boolean {
  return path.startsWith('MI/') && !path.includes('/.') &&
    !path.startsWith('MI/보관/') && !path.startsWith('MI/첨부/') && /\.md$/i.test(path);
}

function string(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function linkedId(value: string): string {
  const target = /^\[\[([^|#\]]+)/.exec(value)?.[1] ?? value;
  return target.split('/').pop()?.replace(/\.md$/i, '') ?? '';
}

function titleOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, '');
}

function object(value: unknown): value is RecordFields {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

type IndexStat = Pick<TFile['stat'], 'mtime' | 'size'>;
type SnapshotEntry = IndexStat & { fields: RecordFields };

function snapshotEntry(value: unknown): value is SnapshotEntry {
  return object(value) && Number.isFinite(value.mtime) && Number.isFinite(value.size) && object(value.fields);
}

export async function createWorkspaceData(app: App, plugin: Plugin, yaml: Yaml, historyNotice?: HistoryNotice,
  showMissing?: (path:string,text:string)=>void): Promise<Data> {
  const problems = new Map<string,string>();
  const tables = new Set<string>();
  const missingHeaders = new Set<string>();
  const tableReads = new Map<string,symbol>();
  const isTable = (path: string) => /^MI\/(?!보관\/|\.mi\/).*\.steps\.tsv$/.test(path);
  async function checkTable(path: string) {
    const token = Symbol();
    tableReads.set(path,token);
    let reason = '';
    try {
      const text = await store.read(path);
      if (text !== null) checkedTsv(path,text);
    } catch (error) {
      reason = error instanceof Error && error.message.startsWith(path+' ') ?
        error.message.slice(path.length+1) : '파일을 읽지 못했어요. 원문과 권한을 확인하세요.';
    }
    if (disposed || tableReads.get(path) !== token) return;
    tableReads.delete(path);
    if (reason === (problems.get(path) ?? '')) return;
    if (reason) problems.set(path,reason);
    else problems.delete(path);
    notify(path);
  }
  const issues = new Map<string, Issue>();
  const notes = new Map<string, Note>();
  const files = new Set<string>(), folders = new Set<string>();
  // Link completion includes attachments and decks outside the MI note tree.
  const decks = new Map<string, { file:TFile; title:string; search:string }>();
  function indexDeck(file:TFile) {
    if (file.path.startsWith('MI/보관/') || !isPresentation(file.path)) return;
    const search = file.path.normalize('NFC').toLowerCase();
    decks.set(file.path, {file, search, title:titleOf(search)});
  }
  const unindexed = new Set<string>();
  function indexTree() {
    files.clear();
    for (const path of unindexed) files.add(path);
    folders.clear();
    decks.clear();
    for (const file of app.vault.getFiles?.() ?? []) {
      if (isTable(file.path)) tables.add(file.path);
      indexDeck(file);
      if (inNoteTree(file.path)) files.add(file.path);
    }
    for (const folder of app.vault.getAllFolders?.() ?? []) if (inNoteTree(folder.path)) folders.add(folder.path);
  }
  const plans = new Map<string, Plan>();
  const plansByProduct = new Map<string, Set<string>>();
  const journals = new Map<string, string>();
  const products = new Map<string, { name: string; path: string }>();
  const indexed = new Map<string, {
    id: string; kind: string; file: TFile; title: string; search: string; stat?: IndexStat;
  }>();
  const duplicates = new Map<string,string>();
  const cache = app.metadataCache as App['metadataCache'] & {isUserIgnored?(path:string):boolean};
  const {indexTitle,forgetTitle} = trackTitles(notes,path=>
    !!cache.isUserIgnored?.(path) || indexed.has(path) || duplicates.has(path));
  const waiting = new Map<string,Map<string,number>>();
  const noteTitles = new Map<string, number>();
  const opened = new WeakMap<TFile, number>();
  const recentTime = (file: TFile) => Math.max(file.stat.mtime, opened.get(file) ?? 0);
  // The workspace restores an ordered list, without timestamps. Use file identity across renames.
  let lastOpen = Date.now() - 1;
  function visit(file:TFile|null) {
    if (file && indexable(file.path)) {
      lastOpen = Math.max(Date.now(), lastOpen + 1);
      opened.set(file, lastOpen);
    }
  }
  if (app.workspace) {
    app.workspace.getLastOpenFiles().forEach((path, rank) => {
      const file = app.vault.getFileByPath(path);
      if (file) opened.set(file, lastOpen - rank);
    });
    plugin.registerEvent(app.workspace.on('file-open', visit));
  }
  const metadata = new Map<string, RecordFields>();
  const listeners = new Set<(path: string) => void>();
  const seenContent = new Map<string, string>();
  const pendingMetadata = new Set<string>();
  const verifying = new WeakMap<TFile,symbol>();
  let startupReads: Set<string> | undefined = new Set();
  let cacheTimer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  const store = new Store(app, (path, text, iconKeys) => {
    const saved = iconKeys && JSON.parse(text ?? '{}');
    for (const key of iconKeys ?? []) {
      if (saved[key] === undefined) delete state[key];
      else state[key] = saved[key];
    }
    if (text === null) seenContent.delete(path);
    else if (indexable(path)) seenContent.set(path, sha256(text));
    const file = app.vault.getFileByPath(path);
    if (file && indexable(path) && text !== null) {
      verifying.delete(file);
      pendingMetadata.delete(path);
      indexText(file,text);
    } else if (text === null) forget(path);
    if (indexable(path) && !disposed) scheduleSnapshot();
    notify(path);
  }, yaml, historyNotice, function* () {
    yield* issues.keys();
    yield* notes.keys();
    for (const file of app.vault.getMarkdownFiles()) {
      if (/^MI\/이슈\/T-\d+\.md$/i.test(file.path)) yield titleOf(file.path).toUpperCase();
    }
  });
  const drafts = new Drafts(store,message=>historyNotice?.(message),app);
  const html = new HtmlStorage(store,historyNotice,(from,to)=>store.enqueueState(async()=>{
    const prefixes=['html.draft.','html.state.'];
    if (!prefixes.some(prefix=>prefix+from in state || prefix+to in state)) {
      const latest = await store.loadInternal<RecordFields>(STATE,{});
      if (object(latest) && !prefixes.some(prefix=>prefix+from in latest || prefix+to in latest)) return;
    }
    let moved:RecordFields;
    await store.updateInternal(STATE,latest=>{
      if (!object(latest)) throw Error('저장된 설정의 형식을 확인하세요.');
      for (const prefix of prefixes) {
        const source=prefix+from, target=prefix+to;
        if (prefix==='html.draft.' && latest[target]!=null) {
          if (latest[source]!=null) throw Error('같은 이름의 초안이 있어요. 두 초안을 확인하세요.');
        } else if (source in latest) latest[target]=latest[source];
        else delete latest[target];
        delete latest[source];
      }
      return moved=latest;
    });
    for (const prefix of prefixes) {
      delete state[prefix+from];
      if (prefix+to in moved!) state[prefix+to]=moved![prefix+to];
      else delete state[prefix+to];
    }
  }));
  if (app.workspace) plugin.registerEvent(app.workspace.on('quit',tasks=>{ tasks.add(()=>html.flush()); tasks.add(()=>drafts.flush());
    if (cacheTimer !== undefined) tasks.add(saveSnapshot); }));
  const planStore = new Plans(store, id => plans.get(id)?.path, yaml);
  const main = app.workspace?.containerEl?.ownerDocument.defaultView ?? undefined;

  // A reload can see the previous pane's checkpoint before or after its file save finished.
  async function settleDraft(path: string) {
    const current = await store.read(path).catch(() => null); // An unavailable file still needs its recovery prompt.
    if (current !== null) drafts.settle(path,current);
  }
  function notify(path: string): void {
    if (drafts.paths.includes(path)) void settleDraft(path);
    planStore.invalidate(path);
    if (disposed) return;
    for (const listener of listeners) {
      try { listener(path); }
      catch (error) { console.error('MI Planner subscriber failed.', { path, error }); }
    }
  }

  function unlinkPlan(plan: Plan): void {
    const ids = plansByProduct.get(plan.productId);
    if (ids && ids.delete(plan.id) && !ids.size) plansByProduct.delete(plan.productId);
  }

  function updateProductName(productId: string, name?: string): void {
    const ids = plansByProduct.get(productId);
    if (!ids) return;
    for (const id of ids) {
      const plan = plans.get(id)!;
      plans.set(id, { ...plan, productName: name ?? folderName(plan.path) });
    }
  }

  function forget(path: string, keepId?:string): void {
    problems.delete(path);
    tableReads.delete(path);
    const record = indexed.get(path);
    if (!record) return;
    if (record.kind === 'duplicate') {
      duplicates.delete(path);
      const queue = waiting.get(record.id)!;
      queue.delete(path);
      if (!queue.size) waiting.delete(record.id);
    }
    if (record.kind === 'issue' && issues.get(record.id)?.path === path) issues.delete(record.id);
    if (record.kind === 'note') {
      if (notes.get(record.id)?.path === path) notes.delete(record.id);
      const count = noteTitles.get(record.title) ?? 0;
      if (count > 1) noteTitles.set(record.title, count - 1);
      else noteTitles.delete(record.title);
    }
    if (record.kind === 'plan') {
      const plan = plans.get(record.id);
      if (plan?.path === path) {
        unlinkPlan(plan);
        plans.delete(record.id);
      }
    }
    if (record.kind === 'journal' && journals.get(record.id) === path) journals.delete(record.id);
    if (record.kind === 'product' && products.get(record.id)?.path === path) {
      products.delete(record.id);
      updateProductName(record.id);
    }
    metadata.delete(path);
    indexed.delete(path);
    if (record.id === keepId || (record.kind !== 'note' && record.kind !== 'issue')) return;
    const queue = waiting.get(record.id);
    if (!queue) return;
    // Only compare copies of this ID when it becomes free. Runtime arrivals keep insertion order.
    let next:string|undefined, earliest = Infinity;
    for (const [key,time] of queue) {
      const candidate = indexed.get(key)!;
      if (!indexable(candidate.file.path)) continue;
      if (record.kind === 'issue' && titleOf(key) === record.id) { next = key; break; }
      if (!next || time < earliest || (time === earliest && time !== Infinity && key < next)) {
        next = key;
        earliest = time;
      }
    }
    if (next) {
      const candidate = indexed.get(next)!;
      upsert(candidate.file, metadata.get(next), candidate.stat ?? null, next);
      notify(next);
    }
  }

  function waitForId(path:string, id:string, file:TFile, fields:RecordFields, stat?:IndexStat) {
    let queue = waiting.get(id);
    if (!queue) waiting.set(id, queue = new Map());
    if (!queue.has(path)) queue.set(path,startupReads ? file.stat?.ctime ?? 0 : Infinity);
    duplicates.set(path,id);
    problems.set(path, '속성 · 이슈나 노트 번호가 겹쳐요. mi_id ' + id + '를 확인하세요.');
    metadata.set(path,fields);
    indexed.set(path,{kind:'duplicate',id,file,stat,title:'',search:''});
  }

  function locateProblem(path: string, text: string) {
    const reason = problems.get(path);
    if (!reason?.startsWith('속성 · ') || !text) return;
    const location = propertyLocation(text,duplicates.has(path) ? 'mi_id' : undefined);
    problems.set(path,reason.replace(/^속성/,location));
  }

  function headerError(path:string,text:string,error:unknown) {
    const mark = (error as {mark?:{line:number}})?.mark;
    problems.set(path,propertyLocation(text,undefined,mark?.line) + ' · 머리말 문법을 확인하세요.');
  }

  function indexText(file:TFile, text:string) {
    const {path} = file;
    try {
      const {prefix,fields} = splitDocument(text,yaml);
      upsert(file,fields);
      if (!prefix && /^\uFEFF?---[ \t]*\r?\n/.test(text) && /^mi_(id|type):/m.test(text)) {
        problems.set(path,'머리말을 닫는 --- 줄을 확인하세요.');
      }
      locateProblem(path,text);
    } catch (error) {
      forget(path);
      headerError(path,text,error);
    }
  }

  function folderName(path: string): string { return path.split('/').slice(-2, -1)[0] ?? ''; }

  function upsert(file: TFile, fields: RecordFields | undefined, source: IndexStat | null = file.stat, previous = file.path): boolean {
    const { path } = file;
    if (!indexable(path) || !fields || typeof fields.mi_id !== 'string' || typeof fields.mi_type !== 'string') {
      forget(previous);
      if (indexable(path) && (path.startsWith('MI/이슈/') || fields?.mi_type != null || fields?.mi_id != null))
        problems.set(path, '속성 · 머리말의 형식과 mi_type, mi_id를 확인하세요.');
      return false;
    }
    const issue = fields.mi_type === 'issue' ? issueFromFrontmatter(fields) : null;
    const note = fields.mi_type === 'note' && !path.startsWith('MI/이슈/') ? noteFromFrontmatter(fields) : null;
    const plan = fields.mi_type === 'plan' ? planFromFrontmatter(fields) : null;
    const id = fields.mi_type === 'journal' ? fields.mi_id.slice(3) : fields.mi_id;
    const displayTitle = issue ? taskTitle(issue.title) : note ? titleOf(path) : id;
    const stat = source && Number.isFinite(source.mtime) && Number.isFinite(source.size)
      ? { mtime: source.mtime, size: source.size } : undefined;
    if (previous===path && (issue || note) && duplicates.get(path)===id && (issue ? issues : notes).has(id)) {
      waitForId(path,id,file,fields,stat);
      return true;
    }
    forget(previous, issue || note ? id : undefined);
    if (path.startsWith('MI/이슈/') && !issue) {
      problems.set(path,'속성 · 이슈의 번호, 제목과 속성 형식을 확인하세요.');
      return false;
    }
    const holder = (issue ? issues : note ? notes : undefined)?.get(id);
    // A picker can still hold the pre-refresh snapshot. Only another path can own this ID.
    if (holder && holder.path !== path && holder.path !== previous) {
      const current = indexed.get(holder.path)!;
      const time = file.stat?.ctime ?? 0, other = current.file.stat?.ctime ?? 0;
      // During startup keep the minimum in a single pass, including asynchronous cache misses.
      const named = issue && titleOf(path) === id;
      const holderNamed = issue && titleOf(holder.path) === id;
      if (named !== holderNamed ? named : startupReads && (time < other || (time === other && path < holder.path))) {
        const original = metadata.get(holder.path)!;
        forget(holder.path,id);
        waitForId(holder.path,id,current.file,original,current.stat);
      } else {
        waitForId(path,id,file,fields,stat);
        return true;
      }
    }
    if (issue) {
      const custom: RecordFields = {};
      for (const key in fields) {
        if (key.startsWith('f_') && Object.prototype.hasOwnProperty.call(fields, key)) custom[key] = fields[key];
      }
      issues.set(issue.mi_id, {
        ...issueMetadata(fields),
        id: issue.mi_id, path, title: displayTitle, level: issue.level, parent: linkedId(issue.parent ?? ''),
        order: issue.mi_order ?? 0, status: issue.status, priority: issue.priority ?? 'normal',
        mark: issue.mark ?? '', planned: issue.planned ?? '', due: issue.due ?? '', requester: issue.requester ?? '',
        step: issue.step ?? '', fields: custom,
      });
    } else if (note) {
      notes.set(note.mi_id, {
        id: note.mi_id, ...(fields.mi_page === 'html' ? {page:'html' as const} :
          fields.mi_page === 'table' || note.tags?.includes('mi-table') ? {page:'table' as const} : {}),
        path, title: displayTitle, order: note.mi_order ?? 0,
        step: note.mi_step ?? '', issue: note.mi_issue ?? '',
      });
    } else if (plan) {
      const previous = plans.get(plan.mi_id);
      if (previous) unlinkPlan(previous);
      let ids = plansByProduct.get(plan.product);
      if (!ids) {
        ids = new Set();
        plansByProduct.set(plan.product, ids);
      }
      ids.add(plan.mi_id);
      plans.set(plan.mi_id, {
        id: plan.mi_id, path, productId: plan.product, productName: products.get(plan.product)?.name ?? folderName(path),
        plan: plan.plan, owner: plan.mi_pack?.owner ?? '', packVer: plan.mi_pack?.ver ?? 0,
      });
    } else if (fields.mi_type === 'product') {
      const name = string(fields.name) || folderName(path);
      products.set(fields.mi_id, { path, name });
      updateProductName(fields.mi_id, name);
    } else if (fields.mi_type === 'journal' && fields.mi_id.startsWith('jr/') && isDateKey(fields.mi_id.slice(3))) {
      journals.set(fields.mi_id.slice(3), path);
    } else {
      problems.set(path, '속성 · 문서 종류와 번호, 필수 속성을 확인하세요.');
      return false;
    }
    metadata.set(path, fields);
    const aliases = Array.isArray(fields.aliases) ? fields.aliases.map(string).join(' ') : string(fields.aliases);
    const title = displayTitle.trim().normalize('NFC').toLowerCase();
    if (note) noteTitles.set(title, (noteTitles.get(title) ?? 0) + 1);
    // Lowercasing can make a combining mark composable (e.g. J + caron).
    const searchTitle = /\p{M}/u.test(title) ? title.normalize('NFC') : title;
    const suffix = `${issue ? id : path} ${aliases}`.normalize('NFC').toLowerCase();
    const search = `${searchTitle} ${suffix}`;
    indexed.set(path, { kind: fields.mi_type, id, file, title, search, stat });
    return true;
  }

  async function loadCache(path: string): Promise<RecordFields> {
    try {
      const load = () => store.loadInternal(path, {});
      const saved: unknown = await startupRead(load, load, main);
      if (!object(saved)) throw Error('저장 형식 오류');
      return saved;
    } catch (error) {
      console.warn('MI Planner could not read local state.', { path, error });
      if (path===STATE) historyNotice?.('설정을 읽지 못했어요. state.json과 권한을 확인하세요.');
      return {};
    }
  }

  // Rewriting the whole index after every save makes typing stutter. A stale entry only costs one read at the next start.
  let snapshotPause = 400;
  function scheduleSnapshot(): void {
    if (disposed) return;
    clearTimeout(cacheTimer);
    cacheTimer = setTimeout(() => void saveSnapshot(), snapshotPause);
  }
  function saveSnapshot(): Promise<void> {
    clearTimeout(cacheTimer);
    cacheTimer = undefined;
    return store.enqueue(async () => {
      if (disposed || (startupReads && pendingMetadata.size && !metadata.size)) return;
      const files: Record<string, SnapshotEntry> = {};
      for (const [path, fields] of metadata) {
        const stat = indexed.get(path)?.stat;
        if (stat) files[path] = { mtime: stat.mtime, size: stat.size, fields };
      }
      snapshotPause = 10_000;
      return store.saveInternal(INDEX, { v: 2, files });
    }).catch(error => console.warn('MI Planner index snapshot failed.', error));
  }

  function indexFromMetadata(file: TFile): void {
    const cache = app.metadataCache.getFileCache(file);
    if (!cache) {
      pendingMetadata.add(file.path);
      startupReads?.add(file.path);
      return;
    }
    if (!cache.frontmatter && (inNoteTree(file.path) || file.path.startsWith('MI/이슈/'))) {
      if (startupReads) missingHeaders.add(file.path);
      else void inspectHeader(file.path).then(()=>notify(file.path));
    }
    pendingMetadata.delete(file.path);
    upsert(file, cache.frontmatter);
  }

  // An empty metadata object is authoritative for indexing. Only diagnose its cached source.
  async function inspectHeader(path:string) {
    const file = app.vault.getFileByPath(path);
    if (!file || !app.vault.cachedRead) return;
    const reason = problems.get(path);
    const read = () => app.vault.cachedRead(file);
    const text = await startupRead(read,read,main).catch(()=>null);
    if (disposed || problems.get(path)!==reason || !app.vault.getFileByPath(path)) return;
    if (text === null) {
      problems.set(path,'파일을 읽지 못했어요. 원문과 권한을 확인하세요.');
    } else if (reason) locateProblem(path,text);
    else if (!indexed.has(path) && /^\uFEFF?---[ \t]*\r?\n/.test(text)) {
      try {
        if (!splitDocument(text,yaml).prefix && /^mi_(id|type):/m.test(text))
          problems.set(path,'머리말을 닫는 --- 줄을 확인하세요.');
      } catch (error) { headerError(path,text,error); }
    }
  }

  function reconcile(): void {
    const start = performance.now();
    let updated = 0;
    const pending = pendingMetadata.size;
    for (const path of pendingMetadata) {
      const file = app.vault.getFileByPath(path);
      if (!file) { pendingMetadata.delete(path); continue; }
      const cache = app.metadataCache.getFileCache(file);
      if (!cache?.frontmatter) continue;
      pendingMetadata.delete(path);
      upsert(file, cache.frontmatter);
      updated++;
    }
    performance.measure('mi-planner:index:reconcile', { start, detail: { pending, updated } });
    if (updated) {
      scheduleSnapshot();
      notify('');
    }
  }

  const readState = performance.now();
  const [state, snapshot, ranks] = await Promise.all([
    loadCache(STATE), loadCache(INDEX), 'getBasePath' in app.vault.adapter ? loadCache(treePath) : undefined, drafts.load(),
  ]);
  const archives = new ArchiveIndex(Object.fromEntries(Object.entries(
    object(state.archivePaths) ? state.archivePaths : {}).filter(([,value])=>typeof value==='string')) as Record<string,string>);
  const relocated = new Map<string,string>();
  let movingArchives = Promise.resolve();
  async function archiveFiles() {
    const visible = (app.vault.getFiles?.() ?? []).filter(file=>file.path.startsWith('MI/보관/'));
    return [...visible, ...await hiddenArchives(app.vault)];
  }
  function moveArchives(from:string,to:string) {
    if (!inNoteTree(from)) return;
    // Reading the archive can take seconds. Notes must keep saving meanwhile.
    movingArchives = movingArchives.then(async()=>{
      if (!archives.move(await archiveFiles(),from,to)) return;
      await store.enqueueState(()=>store.updateInternal(STATE,latest=>{
        if (!object(latest)) throw Error('저장된 설정의 형식을 확인하세요.');
        return {...latest,archivePaths:archives.paths};
      }));
    }).catch(error=>{
      console.error('MI Planner could not record archive locations.',error);
      historyNotice?.('이전 글의 이동 기록을 저장하지 못했어요. MI/.mi/archive와 MI/보관을 확인하세요.');
    });
  }
  async function readArchive(path:string) {
    const text = await store.read(relocated.get(path) ?? path);
    if (text !== null) return text;
    const moved = relocated.get(path);
    if (moved) return store.read(moved);
    return path.endsWith('.bak') ? null : store.read(path+'.bak');
  }
  const savedFiles = snapshot.v === 2 && object(snapshot.files) ? snapshot.files : undefined;
  let savedBoardState = structuredClone(state.structureBoards);
  performance.measure('mi-planner:index:state', { start: readState });
  const scan = performance.now();
  let scanned = 0, missing = 0;
  indexTree();
  // Unknown extensions can be absent from Vault.getFiles even after a restart.
  if (ranks) {
    const unknown = Object.keys(ranks).filter(path =>
      inNoteTree(path) && !/[\\:\x00-\x1f]/.test(path) && !files.has(path) && !folders.has(path));
    const found = new Set<string>();
    await readPool(unknown, 8, async path => {
      if ((await app.vault.adapter.stat(path))?.type === 'file') found.add(path);
    }, () => disposed);
    for (const path of unknown) if (found.has(path)) {
      unindexed.add(path);
      files.add(path);
    }
  }
  for (const file of app.vault.getMarkdownFiles()) {
    indexTitle(file.path);
    if (!indexable(file.path)) continue;
    scanned++;
    indexFromMetadata(file);
    if (!pendingMetadata.has(file.path)) continue;
    missing++;
    const entry = savedFiles?.[file.path];
    if (snapshotEntry(entry) && entry.mtime === file.stat?.mtime && entry.size === file.stat.size &&
        upsert(file, entry.fields)) {
      pendingMetadata.delete(file.path);
      startupReads.delete(file.path);
    }
  }
  performance.measure('mi-planner:index:scan', { start: scan, detail: { scanned, missing } });
  let measuredReconcile = false;
  plugin.registerEvent(app.metadataCache.on('resolved', () => {
    if (!measuredReconcile || pendingMetadata.size) reconcile();
    measuredReconcile = true;
  }));
  plugin.registerEvent(app.metadataCache.on('changed', (file, content, cache) => {
    if (!indexable(file.path)) return;
    const {path} = file;
    const current = app.vault.getFileByPath(path);
    if (file.stat?.size !== undefined && current !== file) return;
    verifying.delete(file);
    const existing = pendingMetadata.delete(path);
    // A delayed event can name an older revision of this very same TFile.
    // Resolve competing headers from disk, without blocking unrelated metadata events.
    if (file.stat?.size !== undefined && (!cache.frontmatter || /^\uFEFF?---[ \t]*\r?\n/.test(content))) {
      const live = app.metadataCache.getFileCache(file);
      if (live && !isDeepStrictEqual(live.frontmatter,cache.frontmatter)) {
        const token = Symbol();
        verifying.set(file,token);
        const valid = () => !disposed && verifying.get(file)===token && file.path===path && app.vault.getFileByPath(path)===file;
        void store.read(path).then(text=>{
          if (!valid() || text===null) return;
          seenContent.delete(path);
          indexText(file,text);
          scheduleSnapshot();
          notify(path);
        },()=>{
          if (!valid()) return;
          problems.set(path,'파일을 읽지 못했어요. 원문과 권한을 확인하세요.');
          notify(path);
        });
        return;
      }
    }
    const stat = indexed.get(file.path)?.stat;
    if (existing && stat?.mtime === file.stat?.mtime && stat?.size === file.stat?.size &&
        isDeepStrictEqual(metadata.get(file.path), cache.frontmatter)) return;
    const seen = seenContent.get(file.path);
    if (seen !== undefined && seen === sha256(content)) return;
    seenContent.delete(file.path);
    if (cache.frontmatter) {
      upsert(file, cache.frontmatter);
      locateProblem(file.path,content);
    } else indexText(file,content);
    scheduleSnapshot();
    notify(file.path);
  }));
  plugin.registerEvent(app.vault.on('create', file => {
    if ('stat' in file) { indexDeck(file as TFile); indexTitle(file.path); }
    const inTree = inNoteTree(file.path);
    if (inTree) {
      unindexed.delete(file.path);
      ('children' in file ? folders : files).add(file.path);
      if ('children' in file || !indexable(file.path)) return notify(file.path);
    }
    if (isTable(file.path)) {
      void checkTable(file.path);
      notify(file.path);
      return;
    }
    if (!indexable(file.path)) return;
    const created = app.vault.getFileByPath(file.path);
    if (!created) return;
    indexFromMetadata(created);
    if (!inTree && pendingMetadata.has(file.path)) return;
    scheduleSnapshot();
    notify(file.path);
  }));
  plugin.registerEvent(app.vault.on('delete', file => {
    // A redo may already have recreated this path with a different TFile.
    const current = !('children' in file) && app.vault.getFileByPath(file.path);
    if (current && current !== file) return;
    forgetTitle(file.path,'children' in file);
    moveArchives(file.path,'');
    if ('children' in file) {
      for (const path of decks.keys()) if (path.startsWith(file.path + '/')) decks.delete(path);
    } else decks.delete(file.path);
    if (!file.path.startsWith('MI/') || file.path.startsWith('MI/.mi/') || file.path.startsWith('MI/보관/')) return;
    if ('children' in file) {
      for (const set of [files, folders, unindexed]) for (const path of set) {
        if (path === file.path || path.startsWith(file.path + '/')) set.delete(path);
      }
    } else if (files.delete(file.path) && !indexable(file.path)) { notify(file.path); return; }
    for (const path of pendingMetadata) if (path === file.path || path.startsWith(file.path + '/')) pendingMetadata.delete(path);
    if ('children' in file) for (const path of problems.keys()) if (path.startsWith(file.path+'/')) problems.delete(path);
    if ('children' in file) for (const path of [...metadata.keys()]) if (path.startsWith(file.path + '/')) forget(path);
    forget(file.path);
    seenContent.delete(file.path);
    scheduleSnapshot();
    notify(file.path);
  }));
  plugin.registerEvent(app.vault.on('rename', (file, oldPath) => {
    // Moving old copies to the hidden archive renames thousands of folders. None of them is in the index.
    if (oldPath.startsWith('MI/보관/') && /^MI\/(?:보관|\.mi\/archive)\//.test(file.path)) return;
    moveArchives(oldPath,file.path);
    const folder = 'children' in file;
    problems.delete(oldPath);
    tableReads.delete(oldPath);
    if (isTable(file.path)) void checkTable(file.path);
    // Obsidian can also emit a child event after reindexing the renamed folder.
    if (folder || files.has(oldPath)) void html.rename(oldPath,file.path,folder ? files : undefined);
    forgetTitle(oldPath,folder);
    if (folder) {
      for (const path of [...unindexed]) if (path.startsWith(oldPath+'/')) {
        unindexed.delete(path);
        const next = file.path + path.slice(oldPath.length);
        if (inNoteTree(next)) unindexed.add(next);
      }
      indexTree();
      for (const child of app.vault.getMarkdownFiles()) if (child.path.startsWith(file.path+'/')) indexTitle(child.path);
    } else {
      indexTitle(file.path);
      decks.delete(oldPath);
      indexDeck(file as TFile);
      files.delete(oldPath);
      if (inNoteTree(file.path)) files.add(file.path);
    }
    if (!oldPath.startsWith('MI/') && !file.path.startsWith('MI/')) return;
    if (!metadata.has(oldPath) && (oldPath === notesRoot || inNoteTree(oldPath) || indexable(oldPath) || folder)) notify(oldPath);
    if (oldPath.endsWith('.steps.tsv')) notify(oldPath);
    for (const path of [...pendingMetadata]) {
      if (path !== oldPath && !path.startsWith(oldPath + '/')) continue;
      pendingMetadata.delete(path);
      const movedPath = file.path + path.slice(oldPath.length);
      const moved = indexable(movedPath) && app.vault.getFileByPath(movedPath);
      if (moved && !indexed.has(path)) indexFromMetadata(moved);
    }
    if (!store.moving && inNoteTree(oldPath)) {
      const destination = file.path;
      void store.enqueue(async () => {
        const before = await store.read(treePath);
        if (!before) return;
        const order = JSON.parse(before) as FolderOrder;
        if (!(oldPath in order) && !(folder && Object.keys(order).some(path=>path.startsWith(oldPath+'/')))) return;
        const next = remap(order, oldPath, destination);
        if (!inNoteTree(destination)) for (const path of Object.keys(next)) {
          if (path === destination || path.startsWith(destination + '/')) delete next[path];
        }
        await store.updateInternal(treePath, current => {
          if (JSON.stringify(current) !== JSON.stringify(JSON.parse(before))) throw new Error('트리 순서가 변경됐어요.');
          return next;
        });
        notify(treePath);
      }).catch(error => console.error('MI Planner could not synchronize folder order.', error));
    }
    for (const path of folder ? [...metadata.keys()] : [oldPath]) {
      if (!metadata.has(path)) continue;
      if (path === oldPath || path.startsWith(oldPath + '/')) {
        const fields = metadata.get(path);
        seenContent.delete(path);
        const moved = app.vault.getFileByPath(file.path + path.slice(oldPath.length));
        if (moved) upsert(moved, app.metadataCache.getFileCache(moved)?.frontmatter ?? fields, moved.stat, path);
        else forget(path);
        notify(path);
      }
    }
    const renamed = indexable(file.path) && app.vault.getFileByPath(file.path);
    const cache = renamed && app.metadataCache.getFileCache(renamed);
    if (renamed && cache) upsert(renamed, cache.frontmatter);
    scheduleSnapshot();
    notify(file.path);
  }));
  plugin.registerEvent(app.vault.on('modify', file => {
    if (isTable(file.path)) void checkTable(file.path);
    if (indexable(file.path) || file.path === 'MI/평가/evaluations.json' || (file.path.startsWith('MI/') && file.path.endsWith('.steps.tsv')) ||
        (files.has(file.path) && /\.html?$/i.test(file.path))) notify(file.path);
  }));
  plugin.register(() => {
    disposed = true;
    listeners.clear();
    clearTimeout(cacheTimer);
    void html.flush();
    void drafts.flush();
    planStore.flushAll();
  });

  // A cold vault can reach layout-ready before Obsidian has frontmatter for every file.
  // Read only those misses, keeping metadata listeners live while the bounded reads run.
  const fallbackStart = performance.now();
  let readCount = 0;
  const loaded = new Set<string>();
  const parallel = await coldIndex(app,[...startupReads], (path,text) => {
    if (!pendingMetadata.has(path)) return;
    const file = app.vault.getFileByPath(path);
    if (!file || file.path !== path) return;
    indexText(file,text);
    loaded.add(path);
  }, () => disposed, pendingMetadata);
  performance.measure('mi-planner:index:parallel', { start:fallbackStart, detail:{parallel} });
  const readMissing = async (path: string) => {
    if (disposed || loaded.has(path) || !pendingMetadata.has(path)) return;
    const file = app.vault.getFileByPath(path);
    if (!file) { pendingMetadata.delete(path); return; }
    readCount++;
    let text: string | null;
    try {
      const read = () => store.read(path);
      for (let attempt=0;;attempt++) {
        const mtime=file.stat?.mtime, size=file.stat?.size;
        text = await startupRead(read, read, main);
        if (disposed || !pendingMetadata.has(path) || file.path !== path) return;
        if (size !== undefined && app.vault.getFileByPath(path) !== file) return;
        if (mtime===file.stat?.mtime && size===file.stat?.size) break;
        if (attempt) throw Error('File changed during startup');
      }
    } catch (error) {
      if (disposed || !pendingMetadata.has(path) || file.path !== path) return;
      const entry = savedFiles?.[path];
      const legacy = snapshot.v !== 2 && snapshot[path];
      // Never pair stale fallback fields with the unread file's current stat.
      const fallback = snapshotEntry(entry) ? upsert(file,entry.fields,entry) : object(legacy) && upsert(file,legacy,null);
      problems.set(path,'파일을 읽지 못했어요. 원문과 권한을 확인하세요.');
      if (!fallback) return;
      console.warn('MI Planner used the index snapshot for an unreadable file.', { path, error });
      return;
    }
    if (disposed || !pendingMetadata.has(path) || file.path !== path) return;
    if (text !== null) indexText(file,text);
  };
  while (!disposed && startupReads.size) {
    const batch = [...startupReads];
    startupReads.clear();
    await readPool(batch, 128, readMissing, () => disposed);
  }
  startupReads = undefined;
  for (const path of problems.keys()) if (indexable(path)) missingHeaders.add(path);
  await Promise.all([
    readPool([...missingHeaders], 8, inspectHeader, () => disposed),
    readPool([...tables], 8, checkTable, () => disposed),
  ]);
  performance.measure('mi-planner:index:fallback', { start: fallbackStart, detail: { readCount } });
  scheduleSnapshot();

  app.workspace?.onLayoutReady?.(() => {
    if (!disposed) migrateBackups(app.vault,()=>disposed,historyNotice,(from,to)=>relocated.set(from,to));
  });

  // Staged promotions clone the issue map but share the workspace journal map.
  issueFileExists.set(journals,async path => {
    const {vault} = app;
    if (vault.getAbstractFileByPath?.(path) || vault.getFileByPath(path)) return true;
    if ('getFullPath' in vault.adapter || !vault.adapter.list) return vault.adapter.exists(path);
    if (vault.getFiles?.().some(file=>file.path===path)) return true;
    return !!vault.getFolderByPath('MI/이슈') && (await vault.adapter.list('MI/이슈')).files.includes(path);
  });
  workspaceYaml.set(issues, yaml);
  workspaceYaml.set(journals, yaml);
  await store.recoverInterrupted(showMissing).catch(error => console.error('MI Planner could not check the last save.', error));
  await Promise.all(drafts.paths.map(settleDraft));
  await drafts.flush();
  const folder = 'MI/.mi/boards';
  const unavailable = new Set<string>();
  async function boardFiles() {
    const { adapter } = app.vault;
    if (!await adapter.exists(folder)) return [];
    return (await adapter.list(folder)).files.filter(path =>
      path.startsWith(folder + '/') && /^[^/\\:]+\.json$/i.test(path.slice(folder.length + 1))).sort();
  }
  function boardId(path: string) {
    const id = path.slice(folder.length + 1, -5);
    try { return boardPath(id) === path ? id : undefined; }
    catch { return undefined; } // Sync copies need a new, safe ID.
  }
  async function listBoardIds() {
    const ids = (await boardFiles()).filter(path => !unavailable.has(path)).map(boardId);
    return ['default', ...ids.filter((id): id is string => !!id && id !== 'default')];
  }
  // Views can normalize their saved mode on first paint. Snapshot old arrangements first.
  async function migrateLayouts() {
    const { adapter } = app.vault;
    const saved = object(state.structureBoards) && state.structureBoards.byBoard;
    const names = new Set<string>();
    type Layout = ReturnType<typeof parseBoard>;
    const sources = new Map<string, Layout>();
    const existing = new Map<string, Layout>();
    const failed = new Set<string>();
    const paths = await boardFiles();
    await readPool(paths, 8, async path => {
      const id = boardId(path);
      try {
        assertVaultPath(path);
        let raw = await adapter.read(path);
        const encoded = raw.includes('\uFFFD');
        if (encoded) {
          const bytes = await adapter.readBinary(path);
          try { raw = new TextDecoder('utf-8', { fatal:true }).decode(bytes); }
          catch (error) {
            if (!(error instanceof TypeError)) throw error;
            raw = new TextDecoder('euc-kr', { fatal:true }).decode(bytes);
          }
          if (raw.includes('\uFFFD')) throw Error('보드 파일 인코딩을 확인하세요.');
        }
        raw = raw.replace(/^\uFEFF/, '');
        const value = JSON.parse(raw);
        const original = object(value) && !('scope' in value || 'issueIds' in value);
        const board = parseBoard(raw, original ? 'default' : 'copy', 'display');
        const conflict = !id || original !== (id === 'default') || encoded;
        if (conflict) unavailable.add(path);
        else {
          existing.set(id, board);
          if (board.scope) names.add(board.scope + ':' + board.name.trim().normalize('NFC'));
        }
        const view = id && object(saved) && saved[id];
        if (conflict || (original || object(view) && view.mode === 'free' || 'mode' in board && board.mode === 'free')
            && Object.keys(board.placements).length) sources.set(path, board);
      } catch (error) {
        unavailable.add(path);
        failed.add(path);
        console.warn('MI Planner could not read a previous Structure layout.', path, error);
      }
    }, () => disposed);
    for (const source of paths) {
      if (disposed) return;
      const board = sources.get(source);
      if (!board) continue;
      try {
        const file = source.slice(folder.length + 1);
        const id = boardId(source) ?? file;
        const scope = board.scope ?? 'personal';
        const placements = { ...board.placements };
        if (!board.scope) for (const { id, parent, order } of issues.values()) {
          if (!Object.prototype.hasOwnProperty.call(placements,id)) placements[id] = { parent, order };
        }
        const issueIds = board.issueIds ?? [...new Set([...Object.keys(placements),
          ...Object.values(placements).map(p => p.parent).filter(Boolean)])];
        // Older snapshots have only the source ID. New IDs track explicit positions,
        // so unrelated edits to inherited issue parents never create another copy.
        const prefix = 'legacy-' + sha256(id).slice(0, 32);
        const previous = existing.get(prefix);
        if (previous && previous.scope === scope && isDeepStrictEqual(previous.placements, placements)
            && (!board.issueIds || isDeepStrictEqual(previous.issueIds, issueIds))) continue;
        const positions = Object.entries(board.placements).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0);
        const destination = prefix + '-' + sha256(JSON.stringify([scope,board.issueIds,positions])).slice(0, 32);
        if (existing.has(destination)) continue;
        const changed = previous || paths.some(path => path.startsWith(folder + '/' + prefix + '-'));
        const base = unavailable.has(source) ? '복구한 구조 · ' + file :
          changed ? '이전 자유 배치 · 변경본 · ' + board.name : '이전 자유 배치';
        let name = base;
        for (let n = 2; names.has(scope + ':' + name); n++) name = base + ' (' + n + ')';
        const text = JSON.stringify({ name, scope, issueIds, placements });
        parseBoard(text, destination, 'display');
        const path = boardPath(destination);
        if (unavailable.has(path)) throw Error('복사할 보드 파일을 확인하세요.');
        await store.createBoardCopy(path, text);
        names.add(scope + ':' + name);
      } catch (error) {
        failed.add(source);
        console.warn('MI Planner could not copy a previous Structure layout.', source, error);
      }
    }
    if (failed.size) historyNotice?.('구조를 옮기지 못했어요. ' +
      [...failed].map(path => path.slice(folder.length + 1)).join(', ') + ' 파일을 확인하고 UTF-8 JSON으로 저장한 뒤 다시 여세요.');
  }
  await store.enqueueState(migrateLayouts).catch(error => {
    console.warn('MI Planner could not list previous Structure layouts.', error);
    historyNotice?.('구조 목록을 읽지 못했어요. 보드 폴더를 확인하세요.');
  });
  const pendingCopies = new Set<string>();
  return {
    issues, notes, plans, journals, html, problems, drafts,
    flushBackup: async () => { planStore.flushAll(); await store.enqueue(async()=>{}); },
    keepVersion: (path,text) => store.keepVersion(path,text),
    restoreBackup: (request,guard) => store.restoreBackup(request,guard),
    agents: new AgentFiles(app,store),
    canConvert: path => inNoteTree(path) && indexable(path) && files.has(path) && !indexed.has(path),
    duplicateTitle: path => duplicates.has(path) ? string(metadata.get(path)?.title) : undefined,
    documentIdAt(path) {
      const record = indexed.get(path);
      return record?.kind==='note' || record?.kind==='issue' ? record.id : undefined;
    },
    noteIdAt(path) {
      const record = indexed.get(path);
      return record?.kind === 'note' && notes.get(record.id)?.path === path ? record.id : undefined;
    },
    readHtml: path => store.enqueue(()=>store.readHtml(path)),
    presentationPaths: () => decks.keys(),
    mentions: {
      find: path => backlinks(app, path, indexed.get(path)?.id).flatMap(source => {
        const file = app.vault.getFileByPath(source);
        if (!file) return [];
        const record = indexed.get(source);
        const kind: RecentKind = record?.kind === 'journal' || record?.kind === 'issue' ? record.kind : 'note';
        const title = kind === 'issue' ? issues.get(record!.id)?.title : kind === 'note' ? titleOf(source) : record!.id;
        return [{ path: source, kind, title: title || titleOf(source), mtime: file.stat.mtime,
          date: kind === 'journal' ? record!.id : todayInSeoul(file.stat.mtime) }];
      }).sort((a, b) => b.date.localeCompare(a.date) || b.mtime - a.mtime).map(({ mtime, ...item }) => item),
      async text(source, path) {
        const file = app.vault.getFileByPath(source);
        // The store reads only MI/ files. A mention can be anywhere in the vault.
        const text = source.startsWith('MI/') || !file ? await store.read(source) : await app.vault.cachedRead(file);
        return text === null ? undefined : mentionText(app, source, text, path, indexed.get(path)?.id);
      },
      watch(listener) {
        const ref = app.metadataCache.on('resolved', listener);
        return () => app.metadataCache.offref(ref);
      },
    },
    visitJournal(date) {
      const path = journals.get(date);
      if (path) visit(app.vault.getFileByPath(path));
    },
    recentFiles(limit, filter, excludePath) {
      const top: RecentFile[] = [];
      if (!Number.isInteger(limit) || limit <= 0) return top;
      for (const [path, { id, file, kind }] of indexed) {
        if (kind !== 'note' && kind !== 'journal' && kind !== 'issue') continue;
        if (path === excludePath || (filter === 'documents' ? kind === 'issue' : filter && filter !== kind)) continue;
        const recent = recentTime(file);
        if (top.length === limit && recent <= top[limit - 1].recent) continue;
        if (filter === 'documents' && ((kind === 'journal' && journals.get(id) !== path) || !app.vault.getFileByPath(path))) continue;
        let at = top.length;
        while (at && top[at - 1].recent < recent) at--;
        const title = kind === 'issue' ? issues.get(id)?.title : kind === 'note' ? notes.get(id)?.title : id;
        top.splice(at, 0, { id, path, kind, title: title ?? titleOf(path), recent, mtime: file.stat.mtime });
        if (top.length > limit) top.pop();
      }
      return top;
    },
    linkInfo(path) {
      const record = indexed.get(path) ?? decks.get(path);
      if (!record || ('kind' in record && record.kind === 'duplicate')) return;
      const { file, title, search } = record;
      const duplicate = 'kind' in record && record.kind === 'note' && (noteTitles.get(title) ?? 0) > 1;
      return { title, search, recent: recentTime(file), created:file.stat.ctime, duplicate };
    },
    listBoardIds,
    tree: {
      files, folders, duplicates,
      dropTable: source=>readDropTable(app,source),
      inspectDrop: source=>inspectSource(app,source),
      drop: fileDrop(app,store,undefined,(path,exists)=>{
        if (exists) {
          files.add(path);
          if (!app.vault.getFileByPath(path)) unindexed.add(path);
        } else {
          files.delete(path);
          unindexed.delete(path);
        }
        notify(path);
      }),
      setPresentationGuard: flush => { store.flushPresentations = flush; },
      trashBranch: (path, files, order) => store.trashBranch(path, files, order),
      kind: path => app.vault.getFolderByPath(path) ? 'folder' : app.vault.getFileByPath(path) || unindexed.has(path) ? 'file' : undefined,
      moving: () => store.moving,
      canReplay: redo => store.canReplayTree(redo),
      apply: (moves, writes) => store.treeCommit(moves, writes),
      plain: path => store.enqueue(async () => {
        if (!path.endsWith('.md') || path.split('/').some(part => !part || part.startsWith('.') || /[\\:*?"<>|]/.test(part))
          || /^MI\/(보관|첨부)\//.test(path)) throw new Error('폴더 노트 경로를 확인하세요.');
        await app.vault.create(path, '');
      }),
      prune: path => store.enqueue(async () => {
        if (!path.startsWith('MI/노트/')) throw new Error('폴더 경로를 확인하세요.');
        assertVaultPath(path);
        const folder = app.vault.getFolderByPath(path);
        if (folder && !folder.children.length) await app.fileManager.trashFile(folder);
      }),
    },
    archives: async (path,id) => {
      await movingArchives;
      const files = await archiveFiles();
      if (!path.endsWith('.md')) return archiveVersions(path,files);
      return archives.versions(files,path,id,async name=>{
        const text = await readArchive(name);
        if (text === null) return 'missing';
        try { return string(splitDocument(text,yaml).fields.mi_id); }
        catch { return 'invalid'; }
      });
    },
    read: path => path.startsWith('MI/보관/') ? readArchive(path) : store.read(path),
    steps: id => planStore.steps(id),
    writeSteps: (id, rows, previous) => planStore.write(id, rows, previous),
    commit: (label, writes, detail) => {
      if (!writes.some(write => write.path.startsWith('MI/.mi/boards/'))) return store.commit(label, writes, detail);
      const submitted = structuredClone(writes);
      return store.enqueue(async () => {
        const latest = await store.loadInternal<RecordFields>(STATE, {});
        if (!object(latest) || !isDeepStrictEqual(latest.structureBoards, savedBoardState)) {
          throw new Conflict(STATE, null, null);
        }
        await store.commitQueued(label, submitted, undefined, undefined, detail);
      });
    },
    reviewNoteIcons: () => store.enqueue(async () => {
      const latest = await store.loadInternal<RecordFields>(STATE,{});
      if (!object(latest)) throw new Error('저장된 설정의 형식을 확인하세요.');
      for (const key of new Set([...Object.keys(state),...Object.keys(latest)])) {
        if (!key.startsWith('noteIcon:') && !key.startsWith('noteSaturation:')) continue;
        if (key in latest) state[key] = latest[key];
        else delete state[key];
      }
    }),
    reviewBoardViews: () => store.enqueue(async () => {
      const latest = await store.loadInternal<RecordFields>(STATE, {});
      if (!object(latest)) throw new Error('저장된 설정의 형식을 확인하세요.');
      if (isDeepStrictEqual(latest.structureBoards, savedBoardState)) return false;
      savedBoardState = structuredClone(latest.structureBoards);
      state.structureBoards = structuredClone(savedBoardState);
      return true;
    }),
    isDropAppend: (path,before,after) => store.isDropAppend(path,before,after),
    captureUndo: createdPath => store.captureUndo(createdPath),
    undo: path => store.undo(path),
    redo: path => store.redo(path),
    state: <T>(key: string, fallback: T): T => Object.prototype.hasOwnProperty.call(state, key)
      ? structuredClone(state[key]) as T : fallback,
    remember: (key, value, guard) => store.enqueueState(async () => {
      if (key.startsWith('noteIcon:')) {
        const id = key.slice('noteIcon:'.length);
        const icon = readNoteIcon(value);
        if (!guard || (value !== null && !icon)) throw new Error('아이콘 모양과 색을 다시 선택하세요.');
        await store.updateBackedState(STATE, latest => {
          if (!object(latest)) throw new Error('보기 설정 파일의 형식을 확인한 뒤 다시 시도하세요.');
          if (!isDeepStrictEqual(latest[key] ?? null, guard.expected)) {
            if (key in latest) state[key] = latest[key];
            else delete state[key];
            throw new Error('다른 창에서 아이콘을 바꿨어요. 다시 열어 확인하세요.');
          }
          if (icon === null) {
            if (!(key in latest)) return false;
            delete latest[key];
          } else {
            if (isDeepStrictEqual(latest[key], icon)) return false;
            latest[key] = icon;
          }
          return true;
        }, () => {
          if (!notes.has(id)) throw new Error('노트를 찾지 못했어요. 탐색기에서 다시 확인하세요.');
        });
      } else await store.updateInternal(STATE, latest => {
        if (!object(latest)) throw new Error('저장된 설정의 형식을 확인하세요.');
        if (key.startsWith('html.draft.') && !isDeepStrictEqual(latest[key] ?? null,state[key] ?? null)) {
          throw new Conflict(STATE,null,null);
        }
        if (key === 'structureBoards' && !isDeepStrictEqual(latest.structureBoards, savedBoardState)) {
          throw new Error('다른 창에서 보드 보기 설정을 바꿨어요. 현재 보기는 유지됩니다. 재실행 후 저장된 설정을 확인하세요.');
        }
        return { ...latest, [key]: value };
      });
      if (key === 'structureBoards') savedBoardState = JSON.parse(JSON.stringify(value));
      const next = await store.loadInternal<RecordFields>(STATE, {});
      for (const old of Object.keys(state)) delete state[old];
      for (const [entry, saved] of Object.entries(next)) {
        Object.defineProperty(state, entry, { value: saved, enumerable: true, writable: true, configurable: true });
      }
    }),
    async attach(file, name, ppt) {
      const sanitized = name.replace(/[<>:"/\\|?*#[\]^\u0000-\u001f]/g, '_').replace(/^[. ]+|[. ]+$/g, '');
      const original = sanitized || 'attachment';
      const folder = ppt?.folder ?? 'MI/첨부';
      const candidate = folder + '/' + original;
      assertVaultPath(candidate);
      if (ppt && (!isPresentation(original) || folder !== 'MI/첨부' && !folder.startsWith(notesRoot+'/'))) {
        throw Error('PPT를 넣을 노트와 파일 이름을 확인하세요.');
      }
      const binary = ppt?.powerPointSource ? undefined : await file.arrayBuffer();
      if (ppt && binary && !isZip(new Uint8Array(binary))) throw Error('파일이 바뀌었어요. 다시 끌어 놓으세요.');
      const adapter = app.vault.adapter as FileSystemAdapter;
      const path = await store.enqueue(async () => {
        const pathname = ppt ? candidate : await app.fileManager.getAvailablePathForAttachment(original, 'MI/첨부/attachment.md');
        const base = ppt || pathname.startsWith('MI/첨부/') ? pathname : candidate;
        const extension = base.lastIndexOf('.');
        const suffixAt = extension > base.lastIndexOf('/') ? extension : base.length;
        let next = base;
        assertVaultPath(next);
        for (let collision = 1; app.vault.getAbstractFileByPath(next) || pendingCopies.has(next.toLowerCase()) ||
            ppt && await adapter.exists(next); collision++) {
          next = base.slice(0, suffixAt) + ' ' + collision + base.slice(suffixAt);
        }
        await store.ensureParent(next);
        if (binary) await app.vault.createBinary(next, binary);
        else pendingCopies.add(next.toLowerCase());
        return next;
      });
      if (!ppt?.powerPointSource) return path;
      // Do not block the vault write queue while PowerPoint is waiting on company policy.
      try {
        await copyWithPowerPoint(ppt.powerPointSource,adapter.getFullPath(path));
        for (let i = 0; i < 100; i++) {
          if (app.vault.getFileByPath(path)) return path;
          await new Promise(resolve => setTimeout(resolve,100));
        }
        throw Error('저장 (VAULT) · 볼트에 아직 파일이 보이지 않아요. 폴더를 확인하세요.');
      } finally { pendingCopies.delete(path.toLowerCase()); }
    },
    resource(path) {
      assertVaultPath(path);
      const file = app.vault.getFileByPath(path);
      return file ? app.vault.getResourcePath(file) : '';
    },
    trashEmptySampleFolder: path => store.trashEmptySampleFolder(path),
    attachmentMatches: (path, hash) => store.attachmentMatches(path, hash),
    trashUnchangedAttachment: (path, hash) => store.trashUnchangedAttachment(path, hash),
    move: (path, to) => store.enqueue(async () => {
      assertVaultPath(path);
      assertVaultPath(to);
      if (path === to) return;
      const entry = app.vault.getAbstractFileByPath(path);
      if (!entry || app.vault.getAbstractFileByPath(to)) throw new Error('이동할 파일과 대상 경로를 확인하세요.');
      await store.flushPresentations?.(path);
      await store.ensureParent(to);
      await store.renameEntry(entry, to);
    }),
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export { readIssueHeader, workspaceParser } from './document';

export function searchIndex(data: Data, query: string, limit = 50): Array<Issue | Note | Plan> {
  const text = query.trim().toLowerCase().normalize('NFC');
  if (!text || limit <= 0) return [];
  const results: Array<Issue | Note | Plan> = [];
  for (const records of [data.issues.values(), data.notes.values(), data.plans.values()]) {
    for (const record of records) {
      const title = 'title' in record ? record.title : `${record.productName} ${record.plan}`;
      if (!`${record.id} ${title}`.toLowerCase().normalize('NFC').includes(text)) continue;
      results.push(record);
      if (results.length >= limit) return results;
    }
  }
  for (const [path,id] of data.tree?.duplicates ?? []) {
    const title = data.duplicateTitle?.(path) || titleOf(path);
    if (!`${id} ${title} ${path}`.toLowerCase().normalize('NFC').includes(text)) continue;
    results.push({id:path,path,title,order:0,step:'',issue:''});
    if (results.length >= limit) break;
  }
  return results;
}
