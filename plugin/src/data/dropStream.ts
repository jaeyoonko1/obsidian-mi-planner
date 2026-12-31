import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { publish } from '../util/fsLink';

export interface Transfer {
  signal?:AbortSignal;
  progress?:(bytes:number)=>void;
}
type Disk = Pick<typeof fs,'open'|'statfs'|'link'|'copyFile'|'unlink'>;
const mismatch = '파일 크기나 내용이 바뀌었어요. 원본을 확인하세요.';
const full = '디스크 공간이 부족해요. 공간을 확보하거나 링크만 넣으세요.';

export function checkCancel(options:Transfer) {
  if (options.signal?.aborted) throw Error('파일 넣기를 취소했어요.');
}

export async function streamHash(path:string,size:number,options:Transfer={},disk:Disk=fs,out?:fs.FileHandle) {
  const input = await disk.open(path,'r');
  try {
    const hash = createHash('sha256'), buffer = Buffer.allocUnsafe(1024*1024);
    let total = 0;
    for (;;) {
      checkCancel(options);
      const {bytesRead} = await input.read(buffer);
      if (!bytesRead) break;
      total += bytesRead;
      if (total>size) throw Error(mismatch);
      const chunk = buffer.subarray(0,bytesRead);
      hash.update(chunk);
      if (out) await out.writeFile(chunk);
      options.progress?.(total);
    }
    if (total!==size) throw Error(mismatch);
    return total+':'+hash.digest('hex');
  } finally { await input.close(); }
}

export async function transferFile(source:string,dest:string,size:number,options:Transfer={},disk:Disk=fs,expected?:string) {
  const dir = dirname(dest), temp = join(dir,'.mi-'+randomUUID()+'.tmp');
  checkCancel(options);
  const {bavail,bsize} = await disk.statfs(dir);
  if (bavail*bsize<size) throw Error(full);
  let owned = false;
  try {
    const output = await disk.open(temp,'wx');
    owned = true;
    let digest:string;
    try {
      digest = await streamHash(source,size,options,disk,output);
      await output.sync();
    } finally { await output.close(); }
    if ((expected && digest!==expected) || await streamHash(temp,size,{signal:options.signal},disk)!==digest)
      throw Error(mismatch);
    checkCancel(options);
    // Publish without replacement. Node rename can overwrite a file created after the name check.
    await publish(disk,temp,dest);
    return digest;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code==='ENOSPC') throw Error(full);
    if (code==='EEXIST') throw Error('같은 이름이 생겼어요. 다시 넣으세요.');
    throw error;
  } finally {
    if (owned) await disk.unlink(temp);
  }
}
