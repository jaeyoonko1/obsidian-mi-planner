import { openZip, writeZip, type ZipArchive } from '../ooxml/zip';
import { decode, dimensions, encode, relationships, relPath, required, rootPart, targetPath, typesPath, type ClipRel } from './opc';
import { attrs, child, elements, local, parse, render, walk, type Xml } from './xml';

export interface SlidesClip {
  archive: ZipArchive;
  presentationPath: string;
  slides: string[];
  slideWidth: number;
  slideHeight: number;
}

function presentation(archive: ZipArchive) {
  const path = rootPart(archive, 'officeDocument');
  const root = parse(decode(required(archive, path)));
  const list = child(root, 'sldIdLst');
  if (!list) throw new Error('슬라이드 목록이 없습니다. 슬라이드를 다시 선택하세요.');
  const rels = relationships(archive, path);
  const paths = new Map(rels.filter(r => !r.external && r.type.endsWith('/slide')).map(r => [r.id, targetPath(path, r.target)]));
  const ids = new Map<string, Xml>();
  for (const item of elements(list)) {
    if (local(item) !== 'sldId') continue;
    const slide = paths.get(attrs(item)['r:id']);
    if (!slide || !archive.has(slide) || ids.has(slide)) throw new Error('슬라이드 연결이 잘못되었습니다. 다시 복사하세요.');
    ids.set(slide, item);
  }
  return { path, root, list, ids, rels };
}

export function readSlidesPackage(bytes: Uint8Array): SlidesClip {
  const archive = openZip(bytes);
  const { path, root, ids } = presentation(archive);
  const [slideWidth, slideHeight] = dimensions(child(root, 'sldSz'));
  return { archive, presentationPath: path, slides: [...ids.keys()], slideWidth, slideHeight };
}

export function writeSlidesPackage(source: ZipArchive, slidePaths: string[]): Uint8Array {
  const { path, root, list, ids, rels } = presentation(source);
  const slides = slidePaths.map(s => s.replace(/^\/+/, ''));
  const selected = new Set(slides);
  if (!slides.length || slides.length !== selected.size || slides.some(s => !ids.has(s))) {
    throw new Error('선택한 슬라이드가 없거나 중복되었습니다. 목록을 다시 확인하세요.');
  }
  const selectedIds = slides.map(s => ids.get(s)!);
  let i = 0;
  list.children = list.children.flatMap(c => {
    if (typeof c === 'string' || local(c) !== 'sldId') return [c];
    return i < selectedIds.length ? [selectedIds[i++]] : [];
  });

  // Master -> layout is a reverse edge. Following it would pull in every sibling layout.
  const reachable = new Set(slides);
  const links = new Map<string, ClipRel[]>([['', relationships(source, '')], [path, rels]]);
  // Table styles and comment authors are implicit dependencies owned by the presentation.
  const tableStyles = rels.find(r => !r.external && r.type.endsWith('/tableStyles'));
  if (tableStyles && slides.some(s => /<(?:\w+:)?tbl[\s>]/.test(decode(required(source, s))))) {
    reachable.add(targetPath(path, tableStyles.target));
  }
  const authors = rels.find(r => !r.external && r.type.endsWith('/commentAuthors'));
  for (const r of rels) if (!r.external && r.type.endsWith('/font')) reachable.add(targetPath(path, r.target));
  for (const owner of reachable) {
    if (!source.has(owner)) throw new Error('슬라이드의 연결 파일이 없습니다. 원본을 확인하세요.');
    const children = relationships(source, owner);
    links.set(owner, children);
    for (const r of children) {
      if (r.external || r.type.endsWith('/slide')) continue;
      if (authors && r.type.endsWith('/comments')) reachable.add(targetPath(path, authors.target));
      if (r.type.endsWith('/slideLayout') && !selected.has(owner)) continue;
      const target = targetPath(owner, r.target);
      if (target !== path) reachable.add(target);
    }
  }
  reachable.add(path);
  const keep = new Set([...reachable, typesPath]);
  const changes = new Map<string, Uint8Array | null>();
  function update(file: string, modify: (xml: Xml) => void): void {
    const xml = decode(required(source, file));
    const node = parse(xml), before = render(node);
    modify(node);
    const after = render(node);
    if (after !== before) changes.set(file, encode(xml.replace(before, () => after)));
  }
  for (const [owner, children] of links) {
    const file = relPath(owner);
    if (!source.has(file)) continue;
    const removed = new Set(children.filter(r => {
      if (!owner) return r.external || !r.type.endsWith('/officeDocument');
      if (r.external) return false;
      return !reachable.has(targetPath(owner, r.target));
    }).map(r => r.id));
    if (removed.size !== children.length) {
      keep.add(file);
      if (removed.size) update(file, doc => {
        doc.children = doc.children.filter(n => typeof n === 'string' || local(n) !== 'Relationship' || !removed.has(attrs(n).Id));
      });
    }
    if (!owner || (!removed.size && owner !== path)) continue;
    update(owner, doc => {
      if (owner === path) doc.children = root.children;
      // Remove dangling IDs from layout/master lists, custom shows and internal hyperlinks.
      for (const item of walk(doc)) {
        item.children = item.children.filter(n => typeof n === 'string' || !removed.has(attrs(n)['r:id']));
      }
    });
  }
  update(typesPath, doc => {
    doc.children = doc.children.filter(c => typeof c === 'string' || local(c) !== 'Override' ||
      keep.has(targetPath('', attrs(c).PartName)));
    // PowerPoint requires this marker on the clipboard only. The source PPTX stays untouched.
    const main = elements(doc).find(c => local(c) === 'Override' && targetPath('', attrs(c).PartName) === path);
    if (main) main.open = main.open.replace(/\sContentType\s*=\s*("[^"]*"|'[^']*')/,
      ' ContentType="application/vnd.ms-powerpoint.presentation.macroEnabled.main+xml"');
  });
  for (const name of source.names()) if (!keep.has(name)) changes.set(name, null);
  return writeZip(source, changes);
}
