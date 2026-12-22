import { Menu, type MenuItem } from 'obsidian';
import type { Context, Issue } from '../contract';
import { ISSUE_MARK_LABELS, ISSUE_PRIORITY_LABELS, ISSUE_STATUS_LABELS } from '../core/model';
import type { InlineField } from './issueInline';

export function command(menu: Menu, title: string, run: () => void, checked?: boolean): void {
  menu.addItem(item => {
    item.setTitle(title).onClick(run);
    if (checked !== undefined) item.setChecked(checked);
  });
}

export function showMenu(menu: Menu, anchor: HTMLElement, event?: MouseEvent): void {
  const doc = anchor.ownerDocument;
  const rect = anchor.getBoundingClientRect();
  anchor.setAttribute('aria-expanded', 'true');
  menu.onHide(() => {
    anchor.removeAttribute('aria-expanded');
    if (anchor.isConnected && doc.activeElement === doc.body) anchor.focus({preventScroll:true});
  });
  if (event?.button === 2) menu.showAtMouseEvent(event);
  else menu.showAtPosition({x:rect.left, y:rect.bottom}, doc);
}

export function issueMenu(ctx: Context, issue: Issue, row: HTMLElement, actions: {
  toggle(): void; tomorrow(): void; inspect(): void; remove(): void;
  edit(field: InlineField): void; patch(fields: Partial<Issue>, message: string): void;
}, event?: MouseEvent): void {
  const menu = new Menu();
  command(menu, issue.status === 'done' ? '완료 취소' : '완료', actions.toggle);
  command(menu, '내일로 미루기', actions.tomorrow);
  command(menu, '할 날 바꾸기', () => actions.edit('planned'));
  command(menu, '마감일 바꾸기', () => actions.edit('due'));
  menu.addSeparator();
  function choices(title: string, field: 'status' | 'assignee' | 'mark' | 'priority', values: Record<string,string>, message: string) {
    menu.addItem(item => {
      item.setTitle(title);
      // Some desktop builds expose this method without declaring it in the public types.
      const native = (item as MenuItem & {setSubmenu?(): Menu}).setSubmenu?.();
      const sub = native ?? new Menu();
      if (!native) item.setIcon('chevron-right').onClick(() => showMenu(sub, row));
      for (const [key, label] of Object.entries(values)) {
        command(sub, label, () => {
          if (key === (issue[field] ?? '')) return;
          if (field === 'status' && key === 'done') actions.toggle();
          else actions.patch({[field]:key}, message);
        }, key === (issue[field] ?? ''));
      }
      if (field === 'assignee') command(sub, '직접 입력', () => actions.edit('assignee'));
    });
  }
  const people = new Set([ctx.me, ...Array.from(ctx.data.issues.values(), i => i.assignee)].filter(Boolean));
  choices('상태', 'status', ISSUE_STATUS_LABELS, '상태를 바꿨어요');
  choices('담당자', 'assignee', {'':'미지정', ...Object.fromEntries([...people].map(name => [name,name]))}, '담당자를 바꿨어요');
  choices('표시', 'mark', ISSUE_MARK_LABELS, '표시를 바꿨어요');
  choices('우선순위', 'priority', ISSUE_PRIORITY_LABELS, '우선순위를 바꿨어요');
  menu.addSeparator();
  command(menu, '이름 바꾸기', () => actions.edit('title'));
  command(menu, '상세', actions.inspect);
  menu.addSeparator();
  command(menu, '휴지통으로 옮기기', actions.remove);
  showMenu(menu, row, event);
}
