import {performance as P} from 'node:perf_hooks';
import crypto from 'node:crypto';
const t=(n,f,k=30)=>{for(let i=0;i<2;i++)f();const a=[];for(let i=0;i<k;i++){const s=P.now();f();a.push(P.now()-s)}a.sort((x,y)=>x-y);return {n,med:+a[k>>1].toFixed(2),p95:+a[Math.floor(k*.95)].toFixed(2)}};
const R=[];
// ---- Plan md table ----
const COLS=['id','code','name','kind','method','tool_group','tool','ppid','stage','owner','next_lot','note'];
const rid=()=>'S-'+crypto.randomBytes(4).toString('hex').slice(0,6).toUpperCase();
function genPlan(n){const rows=[];for(let i=0;i<n;i++){const proc=i%5===0;rows.push(proc?[ 'G-'+(700000+i*10),String(700000+i*10),'Process '+i,'proc','','','','','','','','']:[rid(),String(700000+i*10),'2D INSP '+i,'mi','광학 검사','OP','OP-'+(i%20),'PPID_'+i,String(1+i%6),'김도윤','2026-12-'+String(1+i%28).padStart(2,'0'),''])}return rows}
const esc=c=>c.replace(/\|/g,'\\|').replace(/\n/g,'<br>');
const ser=(fm,rows)=>`---\n${fm}\n---\n| ${COLS.join(' | ')} |\n|${COLS.map(()=>'---').join('|')}|\n`+rows.map(r=>'| '+r.map(esc).join(' | ')+' |').join('\n')+'\n';
function parse(md){const s=md.indexOf('\n---\n',4);const body=md.slice(s+5);const lines=body.split('\n');const out=[];for(let i=2;i<lines.length;i++){const l=lines[i];if(!l.startsWith('|'))continue;const cells=[];let cur='',j=1;for(;j<l.length;j++){const c=l[j];if(c==='\\'&&l[j+1]==='|'){cur+='|';j++;continue}if(c==='|'){cells.push(cur.trim());cur='';continue}cur+=c}out.push(cells)}return out}
for(const n of [200,1000,9549]){const rows=genPlan(n);const md=ser('mi_type: plan',rows);
 R.push({...t(`plan parse ${n}`,()=>parse(md)),kb:Math.round(md.length/1024)});
 R.push(t(`plan serialize ${n}`,()=>ser('mi_type: plan',rows)));
 R.push(t(`plan cell edit full cycle ${n}`,()=>{const r=parse(md);r[3][8]='5';ser('mi_type: plan',r)}));
 R.push(t(`plan sha256 ${n}`,()=>crypto.createHash('sha256').update(md).digest('hex')));}
// ---- issues index ----
const fmParse=s=>{const o={};for(const l of s.split('\n')){const k=l.indexOf(':');if(k>0)o[l.slice(0,k)]=l.slice(k+1).trim()}return o};
const issueFm=i=>`mi_type: issue\nmi_id: T-${String(i).padStart(4,'0')}\ntitle: 이슈 제목 ${i}\nlevel: issue\nparent: "[[T-${String(Math.floor(i/5)).padStart(4,'0')}]]"\nmi_order: ${i%17}\nstatus: todo\npriority: normal\nmark: \nplanned: 2026-12-15\ndue: 2026-12-2${i%9}\nrequester: 정TD\nstep: S-ABC${i%999}`;
for(const n of [1000,10000]){const fms=Array.from({length:n},(_,i)=>issueFm(i+1));const parsed=fms.map(fmParse);
 R.push(t(`issue frontmatter parse ${n} (Obsidian이 대신 함, 참고)`,()=>fms.map(fmParse),10));
 R.push(t(`index build from cached fm ${n}`,()=>{const m=new Map(),kids=new Map();for(const f of parsed){m.set(f.mi_id,f);const p=f.parent.slice(3,9);(kids.get(p)||kids.set(p,[]).get(p)).push(f.mi_id)}}));
 // tree DFS visible rows
 const kids=new Map();for(const f of parsed){const p=f.parent.slice(3,9);(kids.get(p)||kids.set(p,[]).get(p)).push(f)}
 R.push(t(`structure visible rows DFS ${n}`,()=>{const out=[];const w=(p,d)=>{for(const c of (kids.get(p)||[]).slice().sort((a,b)=>a.mi_order-b.mi_order)){out.push(c);if(d<6)w(c.mi_id,d+1)}};w('T-0000',0)}));
}
// ---- search 16k ----
const items=[...Array(1000)].map((_,i)=>`T-${i} 이슈 제목 ${i} 정TD`).concat([...Array(10000)].map((_,i)=>`S-X${i} ${700000+i} 2D INSP PPID_${i} OP-${i%20}`),[...Array(5000)].map((_,i)=>`노트 제목 ${i} 설비사 평가`));
const low=items.map(s=>s.toLowerCase());
R.push(t('search 16k "ppid_77 op"',()=>{const q=['ppid_77','op'];low.filter(s=>q.every(w=>s.includes(w)))}));
// ---- journal: title change sync across 365 days, backlinks-driven ----
const days=[...Array(365)].map((_,d)=>Array.from({length:40},(_,i)=>`- [ ] 할일 ${i} [[T-${String((d*7+i)%1000).padStart(4,'0')}]]`).join('\n'));
R.push(t('journal: find links T-0123 by scan 365 files',()=>days.filter(x=>x.includes('[[T-0123]]'))));
console.table(R);
