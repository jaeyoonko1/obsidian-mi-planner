// Keep file URLs out of the general-purpose HTML and clipboard allowlist.
const encode = (part:string) => encodeURIComponent(part).replace(/\(/g,'%28').replace(/\)/g,'%29');
const drive = /^[a-z]:$/i;

export function presentationUrl(path:string):string {
  return /\.(?:pptx?|potx)$/i.test(path) ? fileUrl(path) : '';
}

export function fileLink(name:string, path:string, vaultPath?:string) {
  if (vaultPath) {
    if (/[\[\]|\r\n]/.test(vaultPath)) throw Error('링크에 쓸 수 없는 이름이에요. 파일 이름을 확인하세요.');
    return '[['+vaultPath+']]';
  }
  const url = fileUrl(path);
  if (!url) throw Error('파일 경로를 확인하고 다시 놓으세요.');
  return '['+name.replace(/\[/g,'［').replace(/\]/g,'］')+']('+url+')';
}

export function canLaunch(path:string) {
  return /\.(?:pptx?|potx|xlsx?|xlsm|docx?|pdf|html?|txt|csv|md|png|jpe?g|gif|webp|bmp|svg|avif|ico|tiff?|heic|mp3|wav|ogg|flac|aac|m4a|opus|mp4|webm|avi|mov|mkv|m4v|wmv|zip)$/i.test(path);
}

export function fileUrl(path:string):string {
  const windows = /^[a-z]:[\\/]|^\\\\/i.test(path);
  const value = windows ? path.replace(/\\/g,'/') : path;
  if (!windows && !value.startsWith('/')) return '';
  const parts = value.split('/');
  const url = (value.startsWith('//') ? 'file:' : value.startsWith('/') ? 'file://' : 'file:///') +
    parts.map((part,i) => !i && drive.test(part) ? part : encode(part)).join('/');
  return localPath(url) ? url : '';
}

export function presentationPath(url:string):string {
  return /\.(?:pptx?|potx)$/i.test(url) ? localPath(url) : '';
}

export function localPath(url:string):string {
  if (!/^file:\/\//i.test(url) || /[?#\\\s\x00-\x1f]/.test(url)) return '';
  let parts:string[];
  try { parts = url.slice(7).split('/').map(decodeURIComponent); }
  catch { return ''; }
  const host = parts.shift()!;
  const volume = !host && drive.test(parts[0]) ? parts.shift() : '';
  if (host && (!/^[\p{L}\p{N}_.-]+$/u.test(host) || /^[.-]|[.]$/.test(host) || parts.length < 2)) return '';
  if (!parts.length || parts.some(p => !p || /[\\/:*?"<>|\x00-\x1f]|[. ]$/.test(p) ||
    /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(p))) return '';
  if (host) return '\\\\' + host + '\\' + parts.join('\\');
  return volume ? volume + '\\' + parts.join('\\') : '/' + parts.join('/');
}
