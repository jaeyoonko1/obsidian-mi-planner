import { basename,dirname,isAbsolute,join,relative,resolve,sep,win32 } from 'node:path';
import { realpath } from 'node:fs/promises';
import { disk, directory } from './io';
import type { Preferences } from './schedule';

export function overlap(a:string,b:string,windows=process.platform==='win32') {
  const path=windows?win32:{relative,sep,isAbsolute};
  const contains=(x:string,y:string)=>{
    const r=path.relative(x,y);
    return r!=='..' && !r.startsWith('..'+path.sep) && !path.isAbsolute(r);
  };
  return contains(a,b)||contains(b,a);
}
export async function location(vault:string,input:string) {
  if(!isAbsolute(input) || /[\0\r\n]/.test(input)) throw Error('폴더의 전체 경로를 입력하세요.');
  const folder=resolve(input);
  let dir=folder;
  const tail:string[]=[];
  while(!await disk.stat(dir)) {
    if(dirname(dir)===dir) throw Error('드라이브를 연결하고 다시 시도하세요.');
    tail.unshift(basename(dir));dir=dirname(dir);
  }
  await directory(disk,dir);
  const target=join(await realpath(dir),...tail);
  if(overlap(await realpath(vault),target) || overlap(vault,folder)) throw Error('볼트 밖의 별도 폴더를 고르세요.');
  return target;
}

const marker='백업 정보.json';
export async function connect(vault:string,prefs:Preferences) {
  const folder=await location(vault,prefs.folder);
  if(prefs.root) await directory(disk,folder);
  else {
    const missing:string[]=[];
    for(let d=folder;!await disk.stat(d);d=dirname(d)) missing.unshift(d);
    for(const d of missing) await disk.mkdir(d);
  }
  for(let i=1;;i++) {
    const root=prefs.root || join(folder,basename(vault)+(i===1?'':' ('+i+')'));
    if(dirname(root)!==folder) throw Error('백업 위치를 다시 고르세요.');
    const path=join(root,marker);
    if(!prefs.root && !await disk.stat(root)) {
      await disk.mkdir(root,true);
      await disk.write(path,JSON.stringify({version:1,id:prefs.id}));
      return root;
    }
    if((await disk.stat(root))?.kind==='dir' && (await disk.stat(path))?.kind==='file') {
      const info=JSON.parse(await disk.read(path));
      if(info.id===prefs.id && info.version===1) return root;
    }
    if(prefs.root) throw Error('백업 폴더가 연결되지 않았어요. 위치를 확인하세요.');
  }
}
