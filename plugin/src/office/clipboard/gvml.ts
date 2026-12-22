import { openZip, writeZip, type ZipArchive } from '../ooxml/zip';
import { contentTypes, declaration, decode, dimensions, documentRels, encode, packageNs, relationships,
  relBytes, relPath, required, rootPart, targetPath, typesPath, type ClipPart, type ClipRel } from './opc';
import { attrs, child, elements, escape, local, parse, rename, render, walk, type Xml } from './xml';

export interface ShapeClip {
  shapes: string[];
  rels: ClipRel[];
  parts: ClipPart[];
  themeXml: string | null;
  width: number;
  height: number;
}

const drawingNs = 'http://schemas.openxmlformats.org/drawingml/2006';
const canvasNs = drawingNs + '/lockedCanvas';
const drawingPath = 'clipboard/drawings/drawing1.xml';
const mime = 'application/vnd.openxmlformats-officedocument.';
const shapeNames = new Set(['sp', 'pic', 'cxnSp', 'grpSp', 'graphicFrame']);
const properties = new Set(['spPr', 'grpSpPr', 'blipFill', 'style', 'extLst']);
const sources = new WeakMap<ShapeClip, ZipArchive>();

function moveBefore(parent: Xml, first: string, second: string): void {
  const a = child(parent, first), b = child(parent, second);
  if (!a || !b || parent.children.indexOf(a) < parent.children.indexOf(b)) return;
  parent.children.splice(parent.children.indexOf(a), 1);
  parent.children.splice(parent.children.indexOf(b), 0, a);
}

// Only shape containers and their immediate properties change vocabularies.
// DrawingML geometry, connector endpoints, charts, math and extension payloads stay opaque.
function convert(node: Xml, toSlide: boolean): void {
  const from = toSlide ? 'a:' : 'p:', to = toSlide ? 'p:' : 'a:';
  const kind = local(node);
  if (node.name === 'mc:AlternateContent' || node.name === 'mc:Choice' || node.name === 'mc:Fallback') {
    for (const nested of elements(node)) convert(nested, toSlide);
    return;
  }
  if (!shapeNames.has(kind) || node.name !== from + kind) return;
  rename(node, to + kind);
  for (const part of elements(node)) {
    const name = local(part);
    if (kind === 'grpSp' && (shapeNames.has(name) || part.name === 'mc:AlternateContent')) {
      convert(part, toSlide);
    } else if (part.name !== from + name) {
      continue;
    } else if (/^nv(Sp|GrpSp|CxnSp|Pic|GraphicFrame)Pr$/.test(name)) {
      rename(part, to + name);
      for (const prop of elements(part)) {
        if (prop.name.startsWith(from + 'cNv')) rename(prop, to + local(prop));
      }
      if (toSlide && !child(part, 'nvPr')) part.children.push(parse('<p:nvPr/>'));
      if (!toSlide) part.children = part.children.filter(c => typeof c === 'string' || c.name !== 'p:nvPr');
    } else if (toSlide && name === 'txSp') {
      const body = child(part, 'txBody');
      if (body) {
        rename(body, 'p:txBody');
        node.children[node.children.indexOf(part)] = body;
      }
    } else if (!toSlide && name === 'txBody') {
      rename(part, 'a:txBody');
      node.children[node.children.indexOf(part)] = parse('<a:txSp>' + render(part) + '<a:useSpRect/></a:txSp>');
    } else if (properties.has(name) || (kind === 'graphicFrame' && name === 'xfrm')) {
      rename(part, to + name);
      if (name === 'extLst') {
        for (const ext of elements(part)) if (ext.name === from + 'ext') rename(ext, to + 'ext');
      }
    }
  }
  if (kind === 'graphicFrame') {
    if (toSlide) moveBefore(node, 'xfrm', 'graphic');
    else moveBefore(node, 'graphic', 'xfrm');
  }
  if (toSlide) moveBefore(node, 'style', 'txBody');
  else moveBefore(node, 'txSp', 'style');
}

function isShape(node: Xml): boolean {
  return (node.name.startsWith('a:') && shapeNames.has(local(node))) || node.name === 'mc:AlternateContent';
}

function canvasOf(root: Xml): Xml {
  const canvas = child(child(root, 'graphicData') ?? root, 'lockedCanvas');
  if (!canvas) throw new Error('GVML 도형 영역이 없습니다. 개체를 다시 복사하세요.');
  return canvas;
}

function readParts(zip: ZipArchive, drawing: string, rels: ClipRel[]): ClipPart[] {
  const type = contentTypes(zip);
  const seen = new Set([drawing]), parts: ClipPart[] = [];
  function collect(owner: string, links: ClipRel[]): void {
    for (const link of links) {
      if (link.external) continue;
      const path = targetPath(owner, link.target);
      if (seen.has(path)) continue;
      seen.add(path);
      parts.push({ path, contentType: type(path), bytes: required(zip, path), rels: relationships(zip, path) });
    }
  }
  collect(drawing, rels);
  for (const part of parts) collect(part.path, part.rels);
  return parts;
}

function tableFrame(root: Xml, table: Xml) {
  function sum(parent: Xml | undefined, name: string, key: string): number {
    const sizes = parent ? elements(parent).filter(n => local(n) === name).map(n => Number(attrs(n)[key])) : [];
    const total = sizes.reduce((a, b) => a + b, 0);
    if (!sizes.length || sizes.some(n => !Number.isSafeInteger(n) || n < 0) || !Number.isSafeInteger(total) || !total)
      throw Error('표 크기가 잘못되었습니다. 원본에서 다시 복사하세요.');
    return total;
  }
  const width = sum(child(table, 'tblGrid'), 'gridCol', 'w'), height = sum(table, 'tr', 'h');
  // Art::Table supplies the graphic itself. Retain its style ID, extensions and namespace declarations.
  const frame = '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="1" name="표"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>' +
    `<p:xfrm><a:off x="0" y="0"/><a:ext cx="${width}" cy="${height}"/></p:xfrm>` + render(root) + '</p:graphicFrame>';
  return { width, height, shapes: [frame] };
}

export function readGvml(bytes: Uint8Array): ShapeClip {
  const zip = openZip(bytes), drawing = rootPart(zip, 'drawing');
  const root = parse(decode(required(zip, drawing)));
  const rels = relationships(zip, drawing), parts = readParts(zip, drawing, rels);
  const theme = rels.find(r => !r.external && r.type.endsWith('/theme'));
  const themeXml = theme ? decode(parts.find(p => p.path === targetPath(drawing, theme.target))!.bytes) : null;
  const data = child(root, 'graphicData');
  const table = data && child(data, 'tbl');
  if (table) return { ...tableFrame(root, table), rels, parts, themeXml };
  const canvas = canvasOf(root);
  const group = child(canvas, 'grpSpPr');
  const xfrm = group && child(group, 'xfrm');
  const [width, height] = dimensions(xfrm && child(xfrm, 'ext'));
  const inherited = { ...attrs(root), ...attrs(child(root, 'graphicData') ?? root), ...attrs(canvas) };
  const shapes = elements(canvas).filter(isShape).map(node => {
    convert(node, true);
    // Extension prefixes may have been declared on the clipboard envelope.
    for (const [key, value] of Object.entries(inherited)) {
      if (key.startsWith('xmlns:') && !['xmlns:a', 'xmlns:lc', 'xmlns:p', 'xmlns:r'].includes(key) && !attrs(node)[key]) {
        node.open = node.open.replace(/\/?>$/, end => ' ' + key + '="' + escape(value) + '"' + end);
      }
    }
    return render(node);
  });
  const clip = { shapes, rels, parts, themeXml, width, height };
  sources.set(clip, zip);
  return clip;
}

function newDrawing(clip: ShapeClip, shapes: Xml[]): Xml {
  const positions = shapes.map(item => {
    const shape = item.name === 'mc:AlternateContent'
      ? [...walk(item)].find(n => shapeNames.has(local(n))) ?? item : item;
    const props = child(shape, 'spPr') ?? child(shape, 'grpSpPr') ?? shape;
    const transform = child(props, 'xfrm');
    const off = transform && child(transform, 'off');
    return off ? attrs(off) : {};
  });
  const origin = (axis: string) => positions.length ? Math.min(...positions.map(p => Number(p[axis]) || 0)) : 0;
  const size = `cx="${clip.width}" cy="${clip.height}"`;
  return parse(`<a:graphic xmlns:a="${drawingNs}/main" xmlns:r="${documentRels}"><a:graphicData uri="${canvasNs}"><lc:lockedCanvas xmlns:lc="${canvasNs}">` +
    '<a:nvGrpSpPr><a:cNvPr id="0" name=""/><a:cNvGrpSpPr/></a:nvGrpSpPr>' +
    `<a:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext ${size}/><a:chOff x="${origin('x')}" y="${origin('y')}"/><a:chExt ${size}/></a:xfrm></a:grpSpPr>` +
    '</lc:lockedCanvas></a:graphicData></a:graphic>');
}

// The text rectangle is a sibling of txBody in GVML and has no slide counterpart.
function keepTextGeometry(original: Xml, shapes: Xml[]): void {
  const wrappers = new Map<string, Xml>();
  function textShapes(root: Xml, visit: (id: string, wrapper: Xml) => void): void {
    for (const shape of walk(root)) {
      if (shape.name !== 'a:sp') continue;
      const nv = child(shape, 'nvSpPr'), wrapper = child(shape, 'txSp');
      const props = nv && child(nv, 'cNvPr');
      if (wrapper && props) visit(attrs(props).id, wrapper);
    }
  }
  textShapes(original, (id, wrapper) => wrappers.set(id, wrapper));
  for (const item of shapes) textShapes(item, (id, wrapper) => {
    const old = wrappers.get(id), body = child(wrapper, 'txBody');
    if (!old || !body) return;
    wrapper.open = old.open;
    wrapper.children = old.children.map(c => typeof c !== 'string' && c.name === 'a:txBody' ? body : c);
  });
}

export function writeGvml(clip: ShapeClip): Uint8Array {
  const base = sources.get(clip) ?? null;
  const drawing = base ? rootPart(base, 'drawing') : drawingPath;
  const shapes = clip.shapes.map(s => {
    const shape = parse(s);
    convert(shape, false);
    return shape;
  });
  const root = base ? parse(decode(required(base, drawing))) : newDrawing(clip, shapes);
  const canvas = canvasOf(root);
  const group = child(canvas, 'grpSpPr');
  const xfrm = group && child(group, 'xfrm');
  const ext = xfrm && child(xfrm, 'ext');
  if (ext) ext.open = ext.open.replace(/\b(cx|cy)=(["'])\d+\2/g, (_, key) => key + '="' + (key === 'cx' ? clip.width : clip.height) + '"');
  if (base) keepTextGeometry(canvas, shapes);
  let index = 0;
  canvas.children = canvas.children.flatMap(item => {
    if (typeof item === 'string' || !isShape(item)) return [item];
    return index < shapes.length ? [shapes[index++]] : [];
  });
  const extensions = child(canvas, 'extLst');
  canvas.children.splice(extensions ? canvas.children.indexOf(extensions) : canvas.children.length, 0, ...shapes.slice(index));

  const rels = [...clip.rels], parts = [...clip.parts];
  let theme = rels.find(r => !r.external && r.type.endsWith('/theme'));
  if (clip.themeXml !== null) {
    if (!theme) {
      let i = 1;
      while (rels.some(r => r.id === 'rId' + i)) i++;
      theme = { id: 'rId' + i, type: documentRels + '/theme', target: '../theme/theme1.xml', external: false };
      rels.push(theme);
    }
    const path = targetPath(drawing, theme.target);
    const part = parts.find(p => p.path === path);
    if (part) parts[parts.indexOf(part)] = { ...part, bytes: encode(clip.themeXml) };
    else parts.push({ path, contentType: mime + 'theme+xml', bytes: encode(clip.themeXml), rels: [] });
  }
  const files = new Map<string, Uint8Array | null>();
  const keep = new Set([typesPath]);
  function put(path: string, value: Uint8Array): void {
    keep.add(path);
    const old = base?.read(path);
    if (!old || old.length !== value.length || !old.every((v, i) => v === value[i])) files.set(path, value);
  }
  function putRels(owner: string, links: ClipRel[]): void {
    if (!links.length) return;
    const path = relPath(owner);
    keep.add(path);
    if (base && JSON.stringify(relationships(base, owner)) === JSON.stringify(links)) return;
    files.set(path, relBytes(links));
  }
  if (base) keep.add(relPath(''));
  else putRels('', [{ id: 'rId1', type: documentRels + '/drawing', target: drawing, external: false }]);
  put(drawing, encode(declaration + render(root)));
  putRels(drawing, rels);
  const types = new Map([[drawing, mime + 'drawing+xml']]);
  for (const part of parts) {
    put(part.path, part.bytes);
    putRels(part.path, part.rels);
    types.set(part.path, part.contentType);
  }
  const originalTypes = base && contentTypes(base);
  const manifest = base ? parse(decode(required(base, typesPath))) :
    parse(`<Types xmlns="${packageNs}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/></Types>`);
  manifest.children = manifest.children.filter(item => {
    if (typeof item === 'string' || local(item) !== 'Override') return true;
    const a = attrs(item), path = targetPath('', a.PartName);
    return types.has(path) && (path === drawing || types.get(path) === a.ContentType);
  });
  for (const [path, type] of types) {
    if (base && (path === drawing || (base.has(path) && originalTypes?.(path) === type))) continue;
    manifest.children.push(parse(`<Override PartName="/${escape(path)}" ContentType="${escape(type)}"/>`));
  }
  put(typesPath, encode(declaration + render(manifest)));
  if (base) for (const path of base.names()) if (!keep.has(path)) files.set(path, null);
  return writeZip(base, files);
}

export function resolveThemeColors(clip: ShapeClip): ShapeClip {
  if (!clip.themeXml) return clip;
  const theme = parse(clip.themeXml);
  const scheme = [...walk(theme)].find(n => local(n) === 'clrScheme');
  if (!scheme) return clip;
  const mapping = child(theme, 'clrMap');
  const aliases: Record<string, string> = { tx1: 'dk1', tx2: 'dk2', bg1: 'lt1', bg2: 'lt2', ...(mapping && attrs(mapping)) };
  const colors = new Map<string, string>();
  for (const slot of elements(scheme)) {
    const color = elements(slot)[0];
    if (!color) continue;
    const rgb = local(color) === 'sysClr' ? attrs(color).lastClr : attrs(color).val;
    if (/^[\da-f]{6}$/i.test(rgb)) colors.set(local(slot), rgb);
  }
  function resolve(xml: string): string {
    if (!xml.includes('schemeClr')) return xml;
    const root = parse(xml);
    for (const node of walk(root)) {
      if (node.name !== 'a:schemeClr') continue;
      const key = attrs(node).val, rgb = colors.get(aliases[key] ?? key);
      if (!rgb) continue;
      rename(node, 'a:srgbClr');
      node.open = node.open.replace(/\bval\s*=\s*("[^"]*"|'[^']*')/, 'val="' + rgb + '"');
    }
    return render(root);
  }
  const parts = clip.parts.map(part => {
    if (!part.contentType.endsWith('xml') || part.contentType.endsWith('.theme+xml')) return part;
    const xml = decode(part.bytes), resolved = resolve(xml);
    return resolved === xml ? part : { ...part, bytes: encode(resolved) };
  });
  const result = { ...clip, shapes: clip.shapes.map(resolve), parts };
  const base = sources.get(clip);
  if (base) sources.set(result, base);
  return result;
}
