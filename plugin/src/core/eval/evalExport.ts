import { writeZip } from '../../import/zip';
import type { boardData } from './evalData';

type Value = string | number | null | undefined;
const text = (v:Value) => String(v??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g,'')
  .replace(/_(?=x[0-9a-fA-F]{4}_)/g,'_x005F_')
  .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
function column(n:number):string {
  return (n>26?column(Math.floor((n-1)/26)):'') + String.fromCharCode(65+(n-1)%26);
}
const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const mime='application/vnd.openxmlformats-officedocument.spreadsheetml.';
function sheet(rows:Value[][],widths:number[],headers:number[],freeze=false,filter=false) {
  const pane=freeze?'<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>':'';
  const cols=widths.map((w,i)=>`<col min="${i+1}" max="${i+1}" width="${w}" customWidth="1"/>`).join('');
  const data=rows.map((row,i)=>`<row r="${i+1}">`+row.map((v,j)=>{
    if (v===null || v===undefined) return '';
    const style=headers.includes(i)?1:filter&&j===widths.length-1?2:!freeze&&!i?3:0;
    const tag=`<c r="${column(j+1)}${i+1}" s="${style}"`;
    return typeof v==='number'?`${tag}><v>${v}</v></c>`:`${tag} t="inlineStr"><is><t xml:space="preserve">${text(v)}</t></is></c>`;
  }).join('')+'</row>').join('');
  const range=filter?`<autoFilter ref="A1:${column(widths.length)}${rows.length}"/>`:'';
  return `<worksheet xmlns="${ns}"><sheetViews><sheetView workbookViewId="0">${pane}</sheetView></sheetViews><cols>${cols}</cols><sheetData>${data}</sheetData>${range}</worksheet>`;
}

export function exportXlsx(b:ReturnType<typeof boardData>) {
  const e=b.evaluation;
  const status={active:'진행',wait:'대기',hold:'보류',done:'완료'};
  const eq=new Map(b.equipment.map(q=>[q.id,q]));
  const columns=new Map(b.equipment.map((q,i)=>[q.id,i+1]));
  const summary:Value[][]=[[e.name],['상태',e.status==='active'?'진행 중':status[e.status]],['내보낸 시각',new Date().toISOString()],
    ['대기 기준 시각',b.now],['설비',e.equipment_count],['Lot',e.lot_count],['웨이퍼',e.wafer_count],['평가 칸',e.cell_count],['제외 칸',e.excluded_count],
    [],['단계','칸 수','경고 기준(시간)','경고 칸','심각 칸']];
  const cells:Value[][]=[['설비','설비사','Lot','웨이퍼','단계','제외','단계 진입 시각','대기(시간)','대기 상태','설비 상태','Lot 상태',...e.fields.map(f=>f.label),'메모']];
  const grid:Value[][]=[['Lot · 웨이퍼',...b.equipment.map(q=>q.name)]];
  const byWafer=new Map<number,typeof b.cells>();
  for (const c of b.cells) {
    if (!byWafer.has(c.wafer_id)) byWafer.set(c.wafer_id,[]);
    byWafer.get(c.wafer_id)!.push(c);
  }
  const stages=new Map(e.stages.map(s=>[s.key,s.label]));
  for (const l of b.lots) for (const w of l.wafers) {
    const row:Value[]=[l.lot_no+' · '+w.wafer_no];
    for (const c of (byWafer.get(w.id)??[]).sort((a,b)=>a.equipment_id-b.equipment_id)) {
      const q=eq.get(c.equipment_id)!;
      const stage=c.excluded?'제외':stages.get(c.stage_key??'')??'미배정';
      row[columns.get(q.id)!]=stage;
      cells.push([q.name,q.vendor,l.lot_no,w.wafer_no,stage,c.excluded?'제외':'',c.at,c.wait_h===null?null:Number(c.wait_h.toFixed(1)),
        c.excluded?'':['정상','경고','심각'][c.warn],status[q.status],status[l.status],...e.fields.map(f=>{
          const value=c.values[f.key];
          if (value==null) return null;
          if (f.type==='check') return value?'예':'아니오';
          return f.type==='okng'?String(value).toUpperCase():typeof value==='number'?value:String(value);
        }),c.note]);
    }
    grid.push(row);
  }
  for (const s of [...e.stages,{key:null,label:'미배정',warn_hours:null}]) {
    const active=b.cells.filter(c=>!c.excluded && (s.key===null?!stages.has(c.stage_key??''):c.stage_key===s.key));
    summary.push([s.label,active.length,s.warn_hours,active.filter(c=>c.warn===1).length,active.filter(c=>c.warn===2).length]);
  }
  summary.push([],['설비·Lot','구분','상태','메모']);
  for (const q of b.equipment) summary.push([q.name,'설비',status[q.status],q.note]);
  for (const l of b.lots) summary.push([l.lot_no,'Lot',status[l.status],l.note]);
  const entries=new Map<string,Uint8Array>();
  const add=(path:string,xml:string)=>entries.set(path,new TextEncoder().encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+xml));
  const names=['요약','칸 목록','설비별 단계'];
  const rels=(pairs:string[][])=>`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${pairs.map(([type,target],i)=>`<Relationship Id="rId${i+1}" Type="${rel}/${type}" Target="${target}"/>`).join('')}</Relationships>`;
  add('_rels/.rels',rels([['officeDocument','xl/workbook.xml']]));
  add('xl/_rels/workbook.xml.rels',rels([...names.map((_,i)=>['worksheet',`worksheets/sheet${i+1}.xml`]),['styles','styles.xml']]));
  add('xl/workbook.xml',`<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets>${names.map((n,i)=>`<sheet name="${n}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')}</sheets></workbook>`);
  add('[Content_Types].xml',`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${mime}sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${mime}styles+xml"/>${names.map((_,i)=>`<Override PartName="/xl/worksheets/sheet${i+1}.xml" ContentType="${mime}worksheet+xml"/>`).join('')}</Types>`);
  add('xl/styles.xml',`<styleSheet xmlns="${ns}"><fonts count="3"><font/><font><b/></font><font><b/><sz val="16"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="4"><xf xfId="0"/><xf xfId="0" fontId="1" applyFont="1"/><xf xfId="0" applyAlignment="1"><alignment wrapText="1"/></xf><xf xfId="0" fontId="2" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`);
  add('xl/worksheets/sheet1.xml',sheet(summary,[24,16,16,12,12],[10,13+e.stages.length]));
  add('xl/worksheets/sheet2.xml',sheet(cells,[14,14,16,9,18,7,22,11,10,10,10,...e.fields.map(()=>14),32],[0],true,true));
  add('xl/worksheets/sheet3.xml',sheet(grid,[24,...b.equipment.map(()=>18)],[0],true));
  return writeZip(entries);
}
