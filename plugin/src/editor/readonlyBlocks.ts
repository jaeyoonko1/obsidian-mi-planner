import { segment } from '../core/markdown/blocks';
import { rowsOf, splitColumns } from '../core/markdown/columns';
import { isExcelBlock, parseExcelTable, readExcelBlock } from '../core/markdown/excelBlock';
import { inlineToHtml } from '../core/markdown/inline';
import { escapeHtml } from '../core/markdown/sanitize';
import type { RawRow } from '../core/markdown/serialize';
import { isToc } from '../core/tocSlash';
import { tocBox } from './noteToc';

function excelHtml(table: ReturnType<typeof parseExcelTable>): string {
  if (!table) return '';
  return '<div class="le-block-scroll"><table class="xt" aria-label="Excel 표"><tbody>' +
    table.rows.map(row => '<tr>' + row.map(cell => cell ?
      '<td rowspan="' + cell.rowSpan + '" colspan="' + cell.colSpan + '">' + escapeHtml(cell.displayText) + '</td>' :
      '<td></td>').join('') + '</tr>').join('') + '</tbody></table></div>';
}

const blockTitle = (label: string): string =>
  '<button type="button" class="blkcap" data-editor="readonly">' + label + ' · 원문 그대로 보존 · 🔒 ' +
  (label === 'Markdown 블록' ? '읽기 전용' : '편집은 M2') + '</button>';

// The plugin shell can register this for Obsidian's native Markdown preview.
export function renderExcelCodeBlock(source: string, host: HTMLElement): void {
  const rendered = excelHtml(parseExcelTable(source));
  if (rendered) host.innerHTML = rendered;
  else host.textContent = source;
}

export function renderReadonly(row: RawRow, interactive = false, withToc = false): string {
  const block = row.block;
  if (withToc && isToc(row)) {
    return '<div class="le-l blk" data-row="' + row.id + '">' + tocBox(true) + '</div>';
  }
  if (interactive && block && (isExcelBlock(block) || block.kind === 'table' ||
      (block.kind === 'code' && /^ {0,3}(?:\x60{3,}|~{3,})mi-excel-chart[ \t]*(?:\r\n?|\n|$)/.test(block.src)))) {
    return '<div class="le-l blk mi-excel" tabindex="-1" data-excel-slot data-row="' + row.id + '"></div>';
  }
  if (block?.kind === 'hr') return '<div class="le-l blk" data-row="' + row.id + '"><hr></div>';
  let content: string;
  let label: string;
  if (!block) {
    label = '두 단';
    const { parts, separators } = splitColumns(row.src);
    content = rowsOf(separators).map(columns => '<div class="le-columns">' + columns.map(index =>
      '<div>' + segment(parts[index]).blocks.map(part => {
        if (isExcelBlock(part)) return excelHtml(readExcelBlock(part)) || '<pre>' + escapeHtml(part.src) + '</pre>';
        if (part.kind === 'p' || part.kind === 'h' || part.kind === 'list') {
          return '<div class="le-column-text">' + part.src.split(/\r\n|\r|\n/).map(line => inlineToHtml(line)).join('\n') + '</div>';
        }
        return '<pre>' + escapeHtml(part.src) + '</pre>';
      }).join('') + '</div>').join('') + '</div>').join('');
  } else if (isExcelBlock(block)) {
    label = 'Excel 표';
    content = excelHtml(readExcelBlock(block)) || '<pre>' + escapeHtml(block.src) + '</pre>';
  } else {
    label = 'Markdown 블록';
    content = '<pre>' + escapeHtml(block.src) + '</pre>';
  }
  return '<div class="le-l blk" data-row="' + row.id + '"><div class="blkbox">' +
    blockTitle(label) + content + '</div></div>';
}
