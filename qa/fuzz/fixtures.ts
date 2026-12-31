import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Screen } from './operations';

export const folder = 'MI/노트/Fuzz84';
export const plan = 'MI/제품/Fuzz84/F84.steps.tsv';
export const issue = 'MI/이슈/T-9841.md';
export const task = 'MI/이슈/T-9842.md';
export const note = (name: string) => folder + '/F84-' + name + '.md';
export type Files = Record<string,string>;
const excel = JSON.stringify({version:1,id:'t1',columns:['c1','c2'],rows:['a','b'].map(id=>({
  id, cells:['1','2'].map(n=>({displayText:id+n,value:{type:'text',raw:id+n}}))
}))},null,2);
const blocks = {
  plain:'F84 alpha\nF84 beta\nF84 gamma',
  split:'F84 left\nF84 middle\nF84 right',
  columns:'F84 left\n<!-- column -->\nF84 right',
  table:'| first | second |\n| --- | --- |\n| A | B |',
  excel:'```mi-excel-table\n'+excel+'\n```',
  code:'```js\nconst x = 84;\n```',
  ppt:'F84 introduction\n![[F84.pptx]]\nF84 caption', picture:'12.35 nm',
  quote:'> F84 quote\n> - [ ] F84 list',
  callout:'> [!note] F84\n> F84 callout',
  fold:'> [!note]+ F84 fold\n> folded text\n\nF84 end',
  kill:'F84 atomic', treeProbe:'F84 tree',
  race:'F84 outside\nF84 stable',
};

export function fixtures(date: string): Files {
  const journal = 'MI/일지/'+date.slice(0,4)+'/'+date+'.md';
  const files: Files = {
    [journal]:'---\nmi_type: "journal"\nmi_id: "jr/'+date+'"\n---\nF84 today\nF84 journal',
    'MI/제품/Fuzz84/_제품.md':'---\nmi_type: "product"\nmi_id: "P-FZAA84"\nname: "Fuzz84"\nmi_pack: {"owner":"나","ver":1}\n---\n',
    'MI/제품/Fuzz84/F84.md':'---\nmi_type: "plan"\nmi_id: "PL-FZAA84"\nproduct: "P-FZAA84"\nplan: "F84"\nmi_pack: {"owner":"나","ver":1}\nsource: {"file":"F84.xlsx","sheet":"F84","header_row":1,"imported":"2026-12-15T09:00:00+09:00"}\nsteps_file: "F84.steps.tsv"\n---\nStep 표는 같은 폴더의 F84.steps.tsv에 있어요. Excel이나 메모장으로 열 수 있어요.\n',
    [plan]:'id\tcode\tname\tkind\tmethod\ttool_group\ttool\tppid\tstage\towner\tnext_lot\tnote\n'+
      'S-FZAA81\t840010\tAlpha\tmi\tOptical\tA\tA1\tBASE84\t1\t\t\t\nS-FZAA82\t840020\tBeta\tmi\tOptical\tB\tB2\tOTHER84\t2\t\t\t\n',
  };
  for (const id of ['T-9841','T-9842']) files['MI/이슈/'+id+'.md'] =
    '---\nmi_type: "issue"\nmi_id: "'+id+'"\ntitle: "Fuzz84 '+id+'"\nlevel: "'+(id==='T-9842'?'issue':'task')+'"\nmi_order: -84\nstatus: "todo"\npriority: "normal"\ncreated: "2026-12-15T09:00:00+09:00"\nupdated: "2026-12-15T09:00:00+09:00"\n---\nF84 body';
  Object.entries(blocks).forEach(([name,body],i)=>{
    files[note(name)] = '---\nmi_type: "note"\nmi_id: "N-84'+String(i).padStart(3,'0')+'"\nmi_order: '+i+'\n'+
      (name==='plain'?'mi_issue: "T-9841"\n':'')+'---\n'+body;
  });
  files[folder+'/F84-nested/F84-inner.md']='---\nmi_type: "note"\nmi_id: "N-84112"\n---\nF84 nested';
  return files;
}

export function source(screen: Screen, journal: string) {
  if (screen in blocks) return note(screen);
  if (['day','week','month'].includes(screen)) return journal;
  if (screen === 'plan') return plan;
  return screen === 'finder' ? '' : issue;
}

export function read(root: string, file: string) {
  try { return readFileSync(join(root,file),'utf8'); }
  catch(e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw e; }
}

export function restore(root: string, files: Files) {
  for (const [file,value] of Object.entries(files)) {
    if (read(root,file) === value) continue;
    mkdirSync(dirname(join(root,file)),{recursive:true});
    writeFileSync(join(root,file),value);
  }
}

export function trash(root: string, file: string) {
  if (!existsSync(join(root,file))) return;
  mkdirSync(join(root,'.trash'),{recursive:true});
  renameSync(join(root,file),join(root,'.trash','F84-'+Date.now()+'-'+file.split('/').pop()));
}
