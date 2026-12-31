import assert from 'node:assert/strict';
import { NOTE, scenario } from './editor-bughunt-helper';

scenario('double clicking past the line leaves its break intact', NOTE, '첫 줄\n가운데', async e => {
  await e.p.locator('.le-t').first().dblclick({position:{x:240,y:8}});
  await e.keys('Z');
  assert.equal(await e.seen(),'첫 줄Z\n가운데');
  assert.equal(await e.file(),'첫 줄Z\n가운데');
  await e.keys('Control+z');
  assert.equal(await e.file(),'첫 줄\n가운데');
});

scenario('double clicking a word still replaces just that word', NOTE, 'one two\nnext', async e => {
  await e.p.locator('.le-t').first().dblclick({position:{x:8,y:8}});
  assert.equal(await e.p.evaluate(()=>getSelection()?.toString().trim()),'one');
});

scenario('leaving a quote exposes the original blank immediately', NOTE, '> 인용\r\n\r\n다음', async e => {
  await e.row('인용','Home');
  await e.keys('Backspace');
  assert.equal(await e.file(),'인용\r\n\r\n다음');
  assert.equal(await e.seen(),'인용\n\n다음');
  await e.keys('ArrowDown','Z');
  assert.equal(await e.file(),'인용\r\nZ\r\n다음');
});
