import { tools } from '../format';

const formatHints: Partial<Record<typeof tools[number][0], string>> = {
  bold: 'Ctrl+B', italic: 'Ctrl+I', underline: 'Ctrl+U', strike: 'Ctrl+-', highlight: 'Ctrl+Alt+H', clear: 'Ctrl+Shift+N',
};

export function button(action: string, text: string, options = ''): string {
  return '<button type="button" contenteditable="false" data-editor="' + action + '"' + options + '>' + text + '</button>';
}

export function editorMarkup(): string {
  return '<div class="le-conflict" hidden></div><div class="le-compare" hidden></div>' +
    '<div class="le" contenteditable="true" role="textbox" aria-label="MI 편집기" aria-multiline="true"></div>' +
    '<pre class="raw" hidden></pre><div class="le-status meta" role="status" hidden></div>' +
    '<div class="ftb" role="toolbar" aria-label="줄 서식" hidden>' +
    tools.map(([op, label, icon]) => {
      const divider = op === 'highlight' || op === 'larger' ? '<span class="vsep"></span>' : '';
      const hint = formatHints[op];
      return divider + button('format', icon, ' data-format="' + op + '" aria-label="' + label +
        '" title="' + (hint ? label + ' ' + hint : label) + '"');
    }).join('') +
    '</div><div class="pop le-link-popup" hidden></div><div class="pop le-link-complete" hidden></div>' +
    '<div class="pop le-context" hidden></div>';
}
