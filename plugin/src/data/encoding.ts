import type { App, TFile } from 'obsidian';
import { dirname } from '../core/noteTree';

export async function isUtf8(app: App, file: TFile, text: string | null): Promise<boolean> {
  if (!text?.includes('\uFFFD')) return true;
  const bytes = await app.vault.readBinary(file);
  try { new TextDecoder('utf-8', { fatal: true }).decode(bytes); return true; }
  catch { return false; }
}

/** Obsidian rewrites links as UTF-8 text, in the files that point here and, on a move, in the moved notes themselves. */
export async function assertLinksUtf8(app: App, path: string, to: string): Promise<void> {
  const { vault, metadataCache } = app;
  const within = (file: string) => file === path || file.startsWith(path + '/');
  const moved = dirname(path) !== dirname(to);
  for (const [source, targets] of Object.entries(metadataCache?.resolvedLinks ?? {})) {
    const own = moved && within(source);
    if (!Object.keys(targets).some(target => own || within(target))) continue;
    const file = vault.getFileByPath(source);
    if (file && !await isUtf8(app, file, await vault.cachedRead(file)))
      throw new Error((own ? '링크가 든 이 노트가' : '이 노트를 링크한 파일이') +
        ' UTF-8이 아니라서 이름이나 위치를 바꾸면 그 파일의 한글이 깨져요. 메모장에서 UTF-8로 다시 저장한 뒤 시도하세요. (' + source + ')');
  }
}
