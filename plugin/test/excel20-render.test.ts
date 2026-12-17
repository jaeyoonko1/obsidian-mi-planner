import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inspectExcelTableBlock, excelGridHtml, planPaste, excelTableFromPaste } from '../src/editor/excel/bridge.js';
import { chartHtml } from '../src/editor/excelChart';
import { readDocument, writeDocument } from '../src/core/markdown/serialize';

test('WP-20 display-only legacy cells and presentation metadata are inert', () => {
  const table = {version:1, id:'x', columns:['a','b','c'], columnWidths:{a:'120px',b:'60px',c:'180px'},
    rows:[{id:'r',cells:[
      { displayText:'<img>', styles:{'mso-rotate':'45','mso-diagonal-up':'1px solid red','border-left':'2px dot-dash blue'},
        fillPattern:{pattern:'diag-cross',foreground:'red'} },
      { displayText:'A', richText:[[{text:'A',styles:{'text-underline-style':'double'},script:'sup'}]] },
      { displayText:'example', styles:{'mso-text-control':'shrinktofit','white-space':'nowrap'} },
    ]}]};
  const src = ['~~~mi-excel-table',JSON.stringify(table),'~~~'].join('\r\n');
  const parsed = readDocument(src);
  assert.equal(writeDocument(parsed),src);
  const row = parsed.rows[0];
  assert.ok(row.type === 'raw' && row.block);
  const model = inspectExcelTableBlock(row.block)!.table!;
  assert.equal(model.rows[0].cells[0]?.value,null);
  const html = excelGridHtml(model);
  for (const token of ['note-excel-fit','note-excel-diagonals','note-excel-patterned-edge','note-excel-oriented',
    'repeating-linear-gradient','<sup>A</sup>','&lt;img&gt;','text-decoration-style:double']) assert.ok(html.includes(token),token);
  assert.ok(!html.includes('<img>'));
  const unsafe = inspectExcelTableBlock({...row.block,src:src.replace('1px solid red','url(bad)')});
  assert.equal(unsafe?.table,null);
});

test('WP-20 chart gaps, zero and negative values, escaping and missing references', () => {
  const src = {tableId:'x',rowIds:['r','s'],xColumnId:'a',yColumnIds:['b'],xAxis:'category' as const};
  const chart = {version:1 as const,id:'c',kind:'line' as const,source:src};
  const table = {version:1 as const,id:'x',columns:['a','b'],rows:['0','-1'].map((raw,i) => ({
    id:i?'s':'r',cells:[{displayText:'<svg>', value:null},{displayText:raw,value:{type:'number' as const,raw}}],
  }))};
  const html = chartHtml(chart,table);
  assert.equal(html.match(/<circle /g)?.length,2);
  assert.ok(html.includes('&lt;svg&gt;'));
  assert.match(chartHtml({...chart,kind:'scatter',source:{...src,xAxis:'number'}},table),/숫자 원본/);
  assert.match(chartHtml(chart,{...table,rows:table.rows.slice(1)}),/참조한 행/);
  assert.match(chartHtml(chart),/연결한 표/);
});

test('WP-20 external HTML single range retains typed numbers and guards clipboard markup', () => {
  const result = planPaste({html:'<table><tr><td x:num="0.1" onclick="bad()">10%</td></tr></table>',text:'10%',keepSingleExcelCell:true});
  assert.ok(result?.kind === 'table');
  const model = excelTableFromPaste(result.block,{id:'t',columnIds:['c'],rowIds:['r']})!;
  assert.deepEqual(model.rows[0].cells[0]?.value,{type:'number',raw:'0.1'});
  assert.ok(!excelGridHtml(model).includes('onclick'));
});
