import { randomUUID } from 'node:crypto';
import { excelTableFromPaste, PASTE_LIMITS, serializeExcelTable } from '../editor/excel/bridge.js';
import type { Sheet } from './xlsx';

export async function tableChoice(name:string, read:()=>Promise<Sheet[]>) {
  if (!/\.(xlsx|xlsm)$/i.test(name)) return {reason:'xls 파일은 표로 넣을 수 없어요. 복사하거나 xlsx로 저장하세요.'};
  try {
    const sheets = await read();
    if (sheets.some(sheet=>sheet.protected)) return {reason:'보호된 파일이에요. 복사하거나 보호를 해제하세요.'};
    return {text:dropTables(sheets)};
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    return {reason:message.includes('복사') ? message : '보호되거나 손상된 파일이에요. 복사하거나 원본을 확인하세요.'};
  }
}

export function dropTables(sheets:Sheet[]) {
  const visible = sheets.filter(sheet=>sheet.errors || sheet.rows.some(row=>row.some(value=>value!=='')));
  if (!visible.length) throw Error('내용이 있는 시트가 없어요. 파일을 복사하세요.');
  return visible.map(sheet=>{
    const rows = sheet.rows.length;
    let cols = sheet.rows.reduce((max,row)=>Math.max(max,row.length),0);
    const spans = new Map<string,{rowSpan:number;colSpan:number}>();
    for (const {row,col,rowSpan,colSpan} of sheet.merges ?? []) {
      cols = Math.max(cols,col+colSpan);
      spans.set(row+':'+col,{rowSpan,colSpan});
    }
    const size = '‹'+sheet.name+'› '+rows+'행 '+cols+'열';
    if (rows > PASTE_LIMITS.rows || cols > PASTE_LIMITS.cols || rows*cols > PASTE_LIMITS.cells)
      throw Error(size+'은 너무 커요. 파일을 복사하세요.');
    if (sheet.errors) throw Error(size+'에 값이 없는 수식이나 오류가 있어요. 파일을 복사하세요.');
    const cells = [];
    for (const [row,values] of sheet.rows.entries()) for (let col=0;col<cols;col++) {
      if (sheet.covered?.[row]?.has(col)) continue;
      const displayText = sheet.tableDisplay?.[row]?.[col] ?? sheet.display?.[row]?.[col] ?? values[col] ?? '';
      cells.push({row,col,displayText,value:{type:'text',raw:displayText},...spans.get(row+':'+col)});
    }
    const table = excelTableFromPaste({rows:sheet.rows,cols,hasFormat:true,
      excel:{cells,columnWidths:Array(cols).fill(null),rowHeights:Array(rows).fill(null)}},
      {id:randomUUID(),rowIds:sheet.rows.map((_,i)=>'r'+i),columnIds:Array.from({length:cols},(_,i)=>'c'+i)});
    const text = serializeExcelTable(table,'\n');
    if (!text) throw Error(size+'을 표로 넣지 못했어요. 파일을 복사하세요.');
    return (visible.length>1 ? '### '+sheet.name.replace(/[\r\n]/g,' ')+'\n\n' : '')+text;
  }).join('\n\n');
}
