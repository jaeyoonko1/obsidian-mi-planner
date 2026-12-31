import test from 'node:test';
import assert from 'node:assert/strict';
import { transferFile } from '../src/data/dropStream';

const mb=1024*1024, size=200*mb;
for (const fault of ['','cancel','full','short','hash','collision']) test('200 MB streamed drop '+fault,async()=>{
  const signal = new AbortController();
  const progress:number[]=[];
  const files=new Map([['source',size]]);
  const disk={
    async statfs(){return {bavail:fault==='full'?5:500,bsize:mb}},
    async open(path:string,flag:string){
      if(flag==='wx'){assert.equal(files.has(path),false);files.set(path,0)}
      else assert.ok(files.has(path));
      let offset=0;
      return {
        async read(buf:Buffer){
          assert.ok(buf.byteLength<=mb);
          const left=files.get(path)!-offset;
          const bytesRead=Math.min(buf.length,left);
          offset+=bytesRead;
          buf.fill(fault==='hash'&&path!=='source'?1:0);
          return {bytesRead};
        },
        async writeFile(buf:Buffer){
          assert.ok(buf.length<=mb);
          files.set(path,files.get(path)!+buf.length-(fault==='short'?1:0));
        },
        async sync(){},async close(){}
      };
    },
    async link(temp:string,dest:string){
      if(fault==='collision'){files.set(dest,12);throw Object.assign(Error(),{code:'EEXIST'})}
      files.set(dest,files.get(temp)!);
    },
    async unlink(path:string){assert.ok(files.delete(path))}
  };
  const run=()=>transferFile('source','target',size,{signal:signal.signal,progress:done=>{
    progress.push(done); if(fault==='cancel'&&done>mb) signal.abort();
  }},disk);
  if(fault) await assert.rejects(run,fault==='full'?/공간/:fault==='cancel'?/취소/:fault==='collision'?/이름/:/확인|바뀌/);
  else await run();
  assert.equal(files.get('source'),size);
  assert.equal(files.get('target'),fault==='collision'?12:fault?undefined:size);
  assert.deepEqual([...files.keys()].filter(path=>!['source','target'].includes(path)),[]);
  if(fault==='full') assert.equal(progress.length,0);
  if(!fault) assert.ok(progress.length>2 && progress.at(-1)===size);
});
