import { todayInSeoul } from '../core/dates';

export function backupPath(path: string, exists: (folder: string) => boolean, at = Date.now()): string {
  const time = new Date(at + 9 * 3600000).toISOString().slice(11,19).replace(/:/g,'');
  const base = 'MI/보관/' + todayInSeoul(at) + '/' + time + ' ' + path.split('/').pop();
  let folder = base;
  for (let n = 2; exists(folder); n++) folder = base + ' (' + n + ')';
  return folder + '/' + path;
}
