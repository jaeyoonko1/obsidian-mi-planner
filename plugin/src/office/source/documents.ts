import { miNotice } from '../../ui/notice';
import { type App, type TFile } from 'obsidian';
import { EncryptedZip } from '../ooxml/zip';
import { parseDeck } from '../pptx/parse';
import { pdfFileName } from '../export/pdf';
import { deckToPdf } from '../export/deckPdf';
import { pngFileName, renderSlideToPng } from '../export/png';
import { BrokenDocument, createUnique, ensureParent, fileRef, openOffice, ProtectedDocument } from './index';
import { blankPresentation, fromTemplate } from './create';

export async function loadDeck(app: App, file: TFile, measure = false) {
  const start = performance.now();
  const { bytes,...session } = await openOffice(app.vault,fileRef(file));
  if (measure) performance.measure('mi-office:read',{start});
  try {
    return { ...session, get path() { return file.path; }, ...parseDeck(bytes,file.basename,measure) };
  } catch (error) {
    if (error instanceof EncryptedZip) throw new ProtectedDocument();
    if (error instanceof Error && /^(ZIP |프레젠테이션 정보가 없어요|표시할 슬라이드가 없어요|슬라이드를 읽지 못했어요|Malformed XML:)/.test(error.message)) throw new BrokenDocument();
    throw error;
  }
}
export type LoadedDeck = Awaited<ReturnType<typeof loadDeck>>;

export async function createPresentation(app: App, template?: TFile, destination?: {folder:string; title?:string}) {
  let bytes: Uint8Array;
  if (template) {
    const opened = await openOffice(app.vault,fileRef(template));
    if (opened.protected || !opened.policy.export || !opened.policy.copy) throw new ProtectedDocument();
    bytes = fromTemplate(opened.bytes);
    const check = parseDeck(bytes,template.basename);
    try { void check.deck.slides[0].shapes; } finally { check.pkg.dispose(); }
  } else bytes = blankPresentation();
  const folder = destination?.folder ?? template?.parent?.path ?? app.fileManager.getNewFileParent('').path;
  const title = destination?.title ?? template?.basename ?? '새 프레젠테이션';
  const path = (folder && folder !== '/' ? folder+'/' : '') + title+'.pptx';
  if (destination?.title) await ensureParent(app.vault,path);
  return createUnique(app.vault,path,bytes,destination?.title !== undefined);
}

export async function exportOffice(app: App, loaded: LoadedDeck, index?: number) {
  if (!loaded.policy.export) {
    miNotice('문서 권한으로 내보내기를 사용할 수 없어요.');
    return;
  }
  const { deck,pkg } = loaded;
  try {
    const bytes = index === undefined ? await deckToPdf(deck,pkg,2)
      : new Uint8Array(await renderSlideToPng(deck,deck.slides[index],pkg,2));
    const name = index === undefined ? pdfFileName(deck.title) : pngFileName(deck.title,index+1);
    if (loaded.protected) {
      const link = document.createElement('a');
      link.download = name;
      link.href = URL.createObjectURL(new Blob([new Uint8Array(bytes)]));
      try { link.click(); } finally { window.setTimeout(() => URL.revokeObjectURL(link.href),1000); }
      return;
    }
    const path = await app.fileManager.getAvailablePathForAttachment(name,'');
    const file = await createUnique(app.vault,path,bytes);
    miNotice(file.path+' 파일로 내보냈어요.');
  } catch {
    miNotice('내보내지 못했어요. 그림과 저장 권한을 확인하세요.');
  }
}

export function listFiles(app: App) { return app.vault.getFiles().filter(file => !file.path.startsWith('MI/보관/')); }
export function imageBytes(app: App, file: TFile) { return app.vault.readBinary(file); }
