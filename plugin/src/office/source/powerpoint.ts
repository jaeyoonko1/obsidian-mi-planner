import { execFile } from 'node:child_process';
import { lstat, open, unlink } from 'node:fs/promises';
import { win32 } from 'node:path';
import { isZip } from './signature';

const stages = { start:'시작', open:'열기', save:'저장' };
type Stage = keyof typeof stages;
type Result = {ok:true} | {ok:false; stage:Stage; code:string; message:string};
export type PowerPointRunner = (exe:string, args:string[], options:{
  windowsHide:boolean; timeout:number; env:NodeJS.ProcessEnv
}) => Promise<Result>;

// Only stage markers and the COM result cross stdout. Never interpolate a filename into PowerShell.
const script = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$stage = 'start'
$app = $null
$owned = $null
$quit = $false
try {
  $source = [IO.Path]::GetFullPath($env:MI_PPT_SOURCE)
  $target = [IO.Path]::GetFullPath($env:MI_PPT_TARGET)
  if ($source -eq $target -or (Test-Path -LiteralPath $target)) { throw 'Target already exists.' }
  $running = Get-Process -Name POWERPNT -ErrorAction SilentlyContinue
  $app = New-Object -ComObject PowerPoint.Application
  $quit = !$running -and $app.Presentations.Count -eq 0
  $stage = 'open'
  [Console]::WriteLine($stage)
  $existing = @(for ($i = 1; $i -le $app.Presentations.Count; $i++) { $app.Presentations.Item($i) })
  foreach ($item in $existing) {
    if ($item.FullName -eq $source) { throw 'Presentation already open. Close it before copying.' }
  }
  $deck = $app.Presentations.Open($source, -1, 0, 0)
  foreach ($item in $existing) {
    if ([object]::ReferenceEquals($item,$deck)) { throw 'Presentation already open.' }
  }
  $owned = $deck
  $stage = 'save'
  [Console]::WriteLine($stage)
  if (Test-Path -LiteralPath $target) { throw 'Target already exists.' }
  $owned.SaveCopyAs($target, 24)
  $result = @{ ok=$true }
} catch {
  $err = $_.Exception.GetBaseException()
  $result = @{ ok=$false; stage=$stage; code=('0x{0:X8}' -f $err.HResult); message=$err.Message }
} finally {
  try { if ($owned) { $owned.Close() } }
  finally { if ($quit -and $app -and $app.Presentations.Count -eq 0 -and $app.ProtectedViewWindows.Count -eq 0) { $app.Quit() } }
}
[Console]::WriteLine(($result | ConvertTo-Json -Compress))
`;

const execute:PowerPointRunner = (exe,args,options) => new Promise(resolve => {
  execFile(exe,args,options,(error,stdout,stderr) => {
    const lines = stdout.trim().split(/\r?\n/);
    const stage = lines.includes('save') ? 'save' : lines.includes('open') ? 'open' : 'start';
    if (error) {
      resolve({ok:false,stage,code:error.killed ? 'TIMEOUT' : String(error.code ?? 'EXEC'),
        message:error.killed ? '180초가 지나 중지했어요. PowerPoint 상태를 확인하세요.' :
          stderr.trim() || 'PowerShell을 실행하지 못했어요. 설치와 권한을 확인하세요.'});
      return;
    }
    try {
      const result = JSON.parse(lines[lines.length-1]);
      if (result?.ok === true || result?.ok === false && Object.prototype.hasOwnProperty.call(stages,result.stage)) return resolve(result);
    } catch { /* A truncated response is not evidence that this process created the target. */ }
    resolve({ok:false,stage,code:'RESULT',message:'PowerPoint 응답을 확인하지 못했어요. 대상 폴더를 확인하세요.'});
  });
});

export async function copyWithPowerPoint(source:string,target:string,run:PowerPointRunner = execute):Promise<void> {
  if (![source,target].every(p => win32.isAbsolute(p) && /\.pptx$/i.test(p)) ||
      win32.normalize(source).toLowerCase() === win32.normalize(target).toLowerCase()) {
    throw Error('시작 (PATH) · 원본과 다른 PPTX 경로를 선택하세요.');
  }
  const exists = await lstat(target).catch((error:NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw Error('시작 ('+error.code+') · 대상 폴더의 권한을 확인하세요. '+error.message);
  });
  if (exists) throw Error('시작 (EEXIST) · 같은 이름의 파일이 있어요. 다른 이름을 선택하세요.');
  const result = await run('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{
    windowsHide:true, timeout:180_000, env:{...process.env,MI_PPT_SOURCE:source,MI_PPT_TARGET:target},
  });
  if (!result.ok) {
    const hint = result.stage === 'start' && /80040154|800401F3|class not registered/i.test(result.code+' '+result.message)
      ? 'PowerPoint가 설치되어 있지 않아요. 링크로 넣으세요. ' :
      /already open/.test(result.message) ? 'PowerPoint에서 이 파일을 닫고 다시 끌어 놓으세요. ' : '';
    throw Error(stages[result.stage]+' ('+result.code+') · '+hint+result.message);
  }
  // Clean up only a confirmed SaveCopyAs result, never a file found after a failed invocation.
  const file = await open(target,'r').catch((error:NodeJS.ErrnoException)=>{
    throw Error('저장 ('+error.code+') · 복사본을 확인할 수 없어요. 대상 폴더를 확인하세요. '+error.message);
  });
  const head = new Uint8Array(4);
  try {
    await file.read(head,0,head.length,0);
    if (isZip(head)) return;
    const saved = await file.stat({bigint:true});
    const current = await lstat(target,{bigint:true});
    if (!current.isFile() || saved.dev !== current.dev || saved.ino !== current.ino ||
        saved.ctimeNs !== current.ctimeNs) throw Error('저장 (CHANGED) · 파일이 바뀌어 삭제하지 않았어요. 대상 폴더를 확인하세요.');
    await unlink(target);
  } catch (error) {
    if (!(error instanceof Error) || !('code' in error)) throw error;
    throw Error('저장 ('+error.code+') · 복사본 확인과 정리를 마치지 못했어요. 대상 폴더를 확인하세요. '+error.message);
  } finally { await file.close(); }
  throw Error('복사본도 보호되어 있어요. 링크로 넣으세요.');
}
