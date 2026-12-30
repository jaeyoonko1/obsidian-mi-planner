import { tools } from '../format';
import { escapeHtml } from '../../core/markdown/sanitize';
import type { SlashCommand } from '../../core/tocSlash';
import type { LinkCandidate } from '../links';

const formatHints: Partial<Record<typeof tools[number][0], string>> = {
  bold: 'Ctrl+B', italic: 'Ctrl+I', underline: 'Ctrl+U', strike: 'Ctrl+-', highlight: 'Ctrl+Alt+H', clear: 'Ctrl+Shift+N',
};

export function button(action: string, text: string, options = ''): string {
  return '<button type="button" contenteditable="false" data-editor="' + action + '"' + options + '>' + text + '</button>';
}

export function completionMarkup(entries: (LinkCandidate | SlashCommand)[], popupId: string): string {
  let group = '';
  const options = entries.map((item,index) => {
    const attrs = ' id="' + popupId + '-' + index + '" data-option="' + index +
      '" role="option" tabindex="-1" aria-selected="false"';
    if ('target' in item) return button('complete','<b>' + escapeHtml(item.folder ? item.label : item.target) +
      '</b><span>' + escapeHtml(item.folder ?? item.label) + '</span>',attrs);
    const header = group === item.group ? '' : '<div class="mi-slash-group">' + item.group + '</div>';
    group = item.group;
    return header + button('complete','<span aria-hidden="true">' + escapeHtml(item.icon) + '</span>' +
      escapeHtml(item.label) + '<span aria-hidden="true">' + (item.hint ?? '') + '</span>',
      attrs + ' data-command="' + item.id + '"');
  }).join('');
  return options + (group ? '<div class="mi-slash-foot">↑↓ 이동　 Enter 넣기　 Esc 닫기</div>' : '');
}

export function editorMarkup(instance: number): string {
  const label = 'mi-editor-name-' + instance;
  return '<div class="le-conflict" hidden></div><div class="le-compare" hidden></div>' +
    '<span id="' + label + '" class="le-name" hidden>MI 편집기</span>' +
    '<div class="le" contenteditable="true" role="textbox" aria-labelledby="' + label + '" aria-multiline="true"></div>' +
    '<pre class="raw" hidden></pre><div class="le-status meta" role="status" hidden></div>' +
    '<div class="ftb" role="toolbar" aria-label="줄 서식" hidden>' +
    tools.map(([op, label, icon]) => {
      const divider = op === 'highlight' || op === 'larger' ? '<span class="vsep"></span>' : '';
      const hint = formatHints[op];
      return divider + button('format', icon, ' data-format="' + op + '" aria-label="' + label +
        '" title="' + (hint ? label + ' ' + hint : label) + '"');
    }).join('') +
    '</div><div class="pop le-link-popup" hidden></div><div class="pop le-link-complete" hidden></div>';
}
