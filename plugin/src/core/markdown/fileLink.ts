// Keep file URLs out of the general-purpose HTML and clipboard allowlist.
const encode = (part:string) => encodeURIComponent(part).replace(/\(/g,'%28').replace(/\)/g,'%29');
const drive = /^[a-z]:$/i;

export function presentationUrl(path:string):string {
  const windows = /^[a-z]:[\\/]|^\\\\/i.test(path);
  const value = windows ? path.replace(/\\/g,'/') : path;
  if (!windows && !value.startsWith('/')) return '';
  const parts = value.split('/');
  const url = (value.startsWith('//') ? 'file:' : value.startsWith('/') ? 'file://' : 'file:///') +
    parts.map((part,i) => !i && drive.test(part) ? part : encode(part)).join('/');
  return presentationPath(url) ? url : '';
}

export function presentationPath(url:string):string {
  if (!/^file:\/\//i.test(url) || !/\.(?:pptx?|potx)$/i.test(url) || /[?#\\\s\x00-\x1f]/.test(url)) return '';
  let parts:string[];
  try { parts = url.slice(7).split('/').map(decodeURIComponent); }
  catch { return ''; }
  const host = parts.shift()!;
  const volume = !host && drive.test(parts[0]) ? parts.shift() : '';
  if (host && (!/^[\p{L}\p{N}_.-]+$/u.test(host) || /^[.-]|[.]$/.test(host) || parts.length < 2)) return '';
  if (!parts.length || parts.some(p => !p || /[\\/:*?"<>|\x00-\x1f]|[. ]$/.test(p) ||
    /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p))) return '';
  if (host) return '\\\\' + host + '\\' + parts.join('\\');
  return volume ? volume + '\\' + parts.join('\\') : '/' + parts.join('/');
}
