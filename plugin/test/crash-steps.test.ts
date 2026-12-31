import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import type { Context } from '../src/contract';
import { actions } from '../src/actions';
import type { App, Plugin } from 'obsidian';
import { splitDocument } from '../src/data/document';
import { createWorkspaceData } from '../src/data/workspace';

// Coerces bare numbers like Obsidian's YAML reader does.
const yaml = {
  parse: (text: string) => Object.fromEntries(text.split(/\r?\n/).filter(line => /^\w+:/.test(line)).map(line => {
    const at = line.indexOf(':'), raw = line.slice(at + 1).trim();
    return [line.slice(0, at), /^["[{]/.test(raw) ? JSON.parse(raw) : /^\d+(\.\d+)?$/.test(raw) ? Number(raw) : raw];
  })),
  stringify: (fields: object) => Object.entries(fields).map(([key, value]) =>
    key + ': ' + (typeof value === 'string' && !/^\d/.test(value) ? value : JSON.stringify(value))).join('\n') + '\n',
};

// Files are bytes, so a wrong decode is as destructive here as on disk.
function fixture(initial: Record<string, string | Uint8Array>) {
  const snaps: Map<string,Buffer>[] = [];
  const files = new Map(Object.entries(initial).map(([path, value]) => [path, Buffer.from(value as string)]));
  const set0=files.set.bind(files), del0=files.delete.bind(files); let armed=false;
  const snap=()=>{ if(armed) snaps.push(new Map(files)); };
  files.set=(k:string,v:Buffer)=>{ const old=files.get(k); if(armed&&!(old&&old.equals(v))){ for(const cut of [0,Math.floor(v.length/2),v.length-1]){ if(k.includes('/.mi/')) continue; const m=new Map(files); m.set(k,v.subarray(0,cut)); (m as any).torn=k+'@'+cut+'/'+v.length; snaps.push(m);} } set0(k,v); snap(); return files; };
  files.delete=(k:string)=>{ const r=del0(k); if(r) snap(); return r; };
  const folders = new Set(['MI', 'MI/.mi', 'MI/노트', 'MI/이슈', 'MI/제품', 'MI/제품/합성']);
  const metadata = new EventEmitter(), events = new EventEmitter();
  const notices: string[] = [], cleanups: (() => void)[] = [];
  const hidden = (path: string) => path.split('/').some(part => part.startsWith('.'));
  const read = (path: string) => { assert.ok(files.has(path), 'missing ' + path); return files.get(path)!.toString('utf8'); };
  const stats = new Map<string, object>();
  const entry = (path: string) => {
    if (!stats.has(path)) stats.set(path, { path, stat: { mtime: 1, ctime: 1, size: files.get(path)!.length } });
    return stats.get(path)!;
  };
  const file = (path: string) => files.has(path) && !hidden(path) ? entry(path) : null;
  const folder = (path: string) => folders.has(path) ? { path, children: [] } : null;
  const put = (path: string, text: string) => { files.set(path, Buffer.from(text)); };
  const visible = () => [...files.keys()].filter(path => !hidden(path));
  const vault = {
    adapter: {
      exists: async (path: string) => files.has(path) || folders.has(path),
      read: async (path: string) => read(path), write: async (path: string, text: string) => put(path, text),
      readBinary: async (path: string) => new Uint8Array(files.get(path)!).buffer,
      process: async (path: string, fn: (text: string) => string) => { const next = fn(read(path)); put(path, next); return next; },
      mkdir: async (path: string) => { folders.add(path); },
      copy: async (from: string, to: string) => { files.set(to, files.get(from)!); },
      rename: async (from: string, to: string) => { files.set(to, files.get(from)!); files.delete(from); },
      trashSystem: async () => false, trashLocal: async (path: string) => { files.delete(path); },
      list: async () => ({ files: [], folders: [] }),
    },
    getFileByPath: file, getFolderByPath: folder, getAbstractFileByPath: (path: string) => file(path) ?? folder(path),
    getFiles: () => visible().map(entry), getAllFolders: () => [...folders].map(folder),
    getMarkdownFiles: () => visible().filter(path => path.endsWith('.md')).map(entry),
    read: async ({ path }: { path: string }) => read(path), cachedRead: async ({ path }: { path: string }) => read(path),
    readBinary: async ({ path }: { path: string }) => new Uint8Array(files.get(path)!).buffer,
    createFolder: async (path: string) => { folders.add(path); }, trash: async ({ path }: { path: string }) => { files.delete(path); },
    create: async (path: string, text: string) => { assert.ok(!files.has(path)); put(path, text); return entry(path); },
    createBinary: async (path: string, bytes: ArrayBuffer) => { files.set(path, Buffer.from(bytes)); return entry(path); },
    copy: async ({ path }: { path: string }, to: string) => { files.set(to, files.get(path)!); return entry(to); },
    process: async ({ path }: { path: string }, fn: (text: string) => string) => { const next = fn(read(path)); put(path, next); return next; },
    on: events.on.bind(events),
  };
  const app = {
    vault, fileManager: { trashFile: async ({ path }: { path: string }) => { files.delete(path); return true; } },
    metadataCache: { on: metadata.on.bind(metadata), resolvedLinks: {}, getFileCache: ({ path }: { path: string }) => {
      try { return { frontmatter: splitDocument(read(path), yaml).fields }; } catch { return {}; }
    } },
  } as unknown as App;
  const plugin = { registerEvent() {}, register: (fn: () => void) => cleanups.push(fn) } as unknown as Plugin;
  return { snaps, arm(){ armed=true; snaps.length=0; }, disarm(){ armed=false; }, files, read, notices, app, close: () => cleanups.forEach(fn => fn()),
    setup: () => createWorkspaceData(app, plugin, yaml, (message => { notices.push(message); }) as never) };
}

const notePath = 'MI/노트/합성.md';
const note = '---\nmi_type: note\nmi_id: N-0001\n---\n처음 글\n';

const R='MI/.mi/recovery.json', B='MI/노트/둘째.md';
const id='11111111-1111-4111-8111-111111111111', id2='22222222-2222-4222-8222-222222222222';
const h='---\nmi_type: note\nmi_id: N-0001\n---\n', h2=h.replace('0001','0002');
const rec=(writes:any[],before:any[],o:any={saving:true,finish:true})=>({label:'노트 편집',writes,before,...o});

const J='MI/일지/2026/2026-12-31.md';
const vis=(f:Map<string,Buffer>)=>JSON.stringify([...f].filter(([p])=>!p.includes('/.mi/')&&!p.startsWith('MI/보관/')).map(([p,b])=>[p,b.toString('utf8').replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g,'TS')]).sort());
const issue=(n:number,t:string,x='')=>`---\nmi_type: issue\nmi_id: T-000${n}\ntitle: ${t}\nlevel: issue\nstatus: todo\n${x}---\n본문 ${n}\n`;
const base:Record<string,string>={[notePath]:h+'처음 글\n둘째 줄\n',[B]:h2+'둘째 노트\n','MI/이슈/T-0001.md':issue(1,'가나'),'MI/이슈/T-0002.md':issue(2,'다라'),'MI/.mi/ids.json':'{"T":2,"N":2}',
 [J]:'---\nmi_type: journal\nmi_id: jr/2026-12-31\n---\n- [ ] 가나 [[T-0001]]\n- [ ] 다라 [[T-0002]]\n'};
const ctx=(data:any)=>({data,notify(){},me:'합성인'}) as unknown as Context;
const ops:Record<string,(d:any)=>Promise<unknown>>={
 '노트 편집':async d=>{const x=await d.read(notePath);await d.commit('노트 편집',[{path:notePath,text:x+'새로 쓴 글\n',expected:x}])},
 '이슈 만들기':d=>actions(ctx(d)).createIssue({title:'합성 새 이슈'}),
 '이슈 제목 바꾸기':d=>actions(ctx(d)).patchIssue('T-0001',{title:'바뀐 제목',status:'doing'}),
 '이슈 휴지통':d=>actions(ctx(d)).trashIssue('T-0001'),
 '두 노트 저장':async d=>{const a=await d.read(notePath),b=await d.read(B);await d.commit('노트 바꾸기',[{path:notePath,text:a+'하나\n',expected:a},{path:B,text:b+'둘\n',expected:b}])},
 '두 노트 저장 되돌리기':async d=>d.undo(),
 '속성과 글 함께':async d=>{const a=await d.read(notePath),b=await d.read(B);await d.commit('노트 Step 연결',[{path:notePath,text:a+'하나\n',expected:a},{path:B,fields:{mi_step:'S-000001'},expected:b}])},
};
for(const [name,op] of Object.entries(ops)) test('중단 · '+name,async()=>{
 const f=fixture(base);const d:any=await f.setup();
 if(name.includes('되돌리기'))await ops['두 노트 저장'](d);
 const before=vis(f.files);f.arm();await op(d);f.disarm();const after=vis(f.files);f.close();
 const run=async(s:Map<string,Buffer>,nest:boolean)=>{const g=fixture(Object.fromEntries(s));if(nest)g.arm();const e=console.error;console.error=()=>{};let dd:any;try{dd=await g.setup()}finally{console.error=e}g.disarm();g.close();return g};
 const bad:Record<string,number>={};let n=0,nest=0;const ex:any={};
 const judge=(g:any,where:string)=>{const v=vis(g.files);const key=v===after?'ok-after':v===before?'ok-before':where+(g.notices.length?' (알림 있음)':' (알림 없음)');bad[key]=(bad[key]??0)+1;if(!key.startsWith('ok'))ex[key]??={알림:g.notices,파일:JSON.parse(v).filter((x:any)=>!after.includes(JSON.stringify(x))).map((x:any)=>[x[0],x[1].slice(-60)]),없음:JSON.parse(after).filter((x:any)=>!v.includes(JSON.stringify(x))).map((x:any)=>x[0])}};
 for(const s of f.snaps){n++;const g=await run(s,true);judge(g,(s as any).torn?'잘림':'중간');
  for(const s2 of g.snaps){nest++;judge(await run(s2,false),(s as any).torn||(s2 as any).torn?'2차 잘림':'2차 중간');}}
 console.log('##',name,'지점',n,'복구 중 지점',nest,JSON.stringify(bad));for(const [k,v] of Object.entries(ex))console.log('   ',k,JSON.stringify(v));
});
