export const GVML_FORMAT = 'Art::GVML ClipFormat';
export const SLIDES_FORMAT = 'PowerPoint 14.0 Slides Package';
export const TABLE_FORMAT = 'Art::Table ClipFormat';

export type { ClipPart, ClipRel } from './opc';
export { readGvml, writeGvml, resolveThemeColors, type ShapeClip } from './gvml';
export { readSlidesPackage, writeSlidesPackage, type SlidesClip } from './slides';
export { readHtmlTable } from './html';
