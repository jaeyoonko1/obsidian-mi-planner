import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shortcutHelp } from '../src/ui/shortcutHelp';
import { buildPdf } from '../src/office/export/pdf';

test('N4 · describe shortcuts in their own context and use the actual drop labels', () => {
  const rows = Object.values(shortcutHelp).flat();
  assert.ok(rows.includes('Ctrl+Alt+O · 창에 맞춤'));
  assert.ok(!rows.some(row => row.split(' · ').length > 2 && /에서|PPT/.test(row)));
  for (const doc of ['../README.md','../README.en.md']) {
    const text=readFileSync(doc,'utf8');
    for (const label of ['원본에 링크만 연결','노트에 복사하고 링크 연결','노트에 복사하고 하위 PPT로 만들기']) assert.ok(text.includes(label),label);
  }
});

test('N5 · invisible slide text uses page coordinates, Unicode and a valid xref', () => {
  const pdf = Buffer.from(buildPdf([{width:1,height:1,pointWidth:150,pointHeight:75,rgb:new Uint8Array(3),
    text:[{x:20,y:40,height:16,text:'한A😀',widths:[16,10,16]}]}]));
  const raw=pdf.toString('latin1');
  assert.match(raw,/\/Subtype \/Type0/);
  assert.match(raw,/\/ToUnicode \d+ 0 R/);
  assert.match(raw,/3 Tr/);
  assert.match(raw,/\/W \[1 \[1000 625 1000\]\]/);
  assert.match(raw,/15 45 Tm/);
  for (const code of ['d55c','0041','d83dde00']) assert.ok(raw.toLowerCase().includes('<'+code+'>'));
  const xref=Number(raw.match(/startxref\n(\d+)/)?.[1]);
  assert.equal(raw.slice(xref,xref+4),'xref');
  for (const [i,line] of [...raw.matchAll(/^(\d+) 00000 n /gm)].entries())
    assert.ok(raw.startsWith((i+1)+' 0 obj',Number(line[1])));
});
