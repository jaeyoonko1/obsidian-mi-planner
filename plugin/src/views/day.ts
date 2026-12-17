import type { Render } from '../contract';
import { isDateKey } from '../core/dates';
import { journalPath } from '../core/journal/link';
import { escapeHtml } from '../core/markdown/sanitize';
import { mountEditor } from '../editor/LineEditor';

const dateLabel = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', weekday: 'long', timeZone: 'UTC' });

export const renderDay: Render = (host, ctx, ref) => {
  if (!isDateKey(ref)) {
    host.textContent = '일지 날짜가 올바르지 않아요.';
    return;
  }
  const path = ctx.data.journals.get(ref) || journalPath(ref);
  const label = dateLabel.format(new Date(ref + 'T00:00:00Z'));
  host.innerHTML = '<div class="view mi-day"><div class="crumb">일지 › ' + ref.slice(0, 4) + ' › ' +
    Number(ref.slice(5, 7)) + '월</div><div class="vh"><h1>' + escapeHtml(label) +
    '</h1><span class="sp"></span><div class="seg"><button type="button" data-editor="edit" class="on">MI 편집</button>' +
    '<button type="button" data-editor="raw">원문</button></div></div><div class="pscroll" data-editor-host></div></div>';
  return mountEditor(host.querySelector<HTMLElement>('[data-editor-host]')!, ctx, path);
};
