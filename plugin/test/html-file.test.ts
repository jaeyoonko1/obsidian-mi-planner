import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import test from 'node:test';
import { documentFrame } from '../src/views/htmlPage';

test('Task G · large HTML files run offline in independent opaque frames',async t=>{
  const local=createRequire(resolve('package.json'));
  const browser=await local('playwright').chromium.launch({channel:'msedge'});
  t.after(()=>browser.close());
  const page=await browser.newPage({offline:true});
  await page.route('https://fixture.invalid/',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><body>'}));
  await page.goto('https://fixture.invalid/');
  const requests:string[]=[];
  await page.route('**/*',route=>{requests.push(route.request().url());return route.abort();});
  for(const value of ['첫째','둘째']) {
    const source='<!--'+'x'.repeat(800000)+'--><body><script>'+
      'const previous=localStorage.getItem("key");localStorage.setItem("key","'+value+'");'+
      'document.body.textContent=[previous,localStorage.key(0),localStorage.getItem("key"),origin].join("|");'+
      'fetch("https://example.invalid/").catch(()=>{});</script>';
    await page.evaluate(srcdoc=>{
      const frame=document.createElement('iframe');
      frame.setAttribute('sandbox','allow-scripts');
      frame.srcdoc=srcdoc;
      document.body.append(frame);
    },documentFrame(source,true));
  }
  for(const [index,value] of ['첫째','둘째'].entries()) {
    const outer=page.locator('iframe').nth(index);
    assert.equal(await outer.getAttribute('sandbox'),'allow-scripts');
    const inner=outer.contentFrame().locator('iframe');
    assert.equal(await inner.getAttribute('sandbox'),'allow-scripts');
    await inner.contentFrame().getByText('|key|'+value+'|null',{exact:true}).waitFor({timeout:5000});
  }
  assert.deepEqual(requests,[]);
});
