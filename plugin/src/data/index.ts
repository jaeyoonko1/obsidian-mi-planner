import { parseYaml, stringifyYaml, type App, type Plugin } from 'obsidian';
import { historyNotice, miNotice } from '../ui/notice';
import type { Data } from '../contract';
import { createWorkspaceData } from './workspace';

export { stepBacklinks } from './backlinks';
export { Conflict } from './conflict';
export { loadRows, loadFilters, saveFilters } from './issueQuery';
export { searchIndex } from './workspace';

export async function createData(app: App, plugin: Plugin): Promise<Data> {
  return createWorkspaceData(app, plugin, { parse: parseYaml, stringify: stringifyYaml }, historyNotice, (path,text)=>{
    const fragment = document.createDocumentFragment();
    const body = fragment.createDiv();
    body.createSpan({text:path + ' · 글을 복사해 새 노트에 붙여 넣으세요.'});
    const copy = body.createEl('textarea',{attr:{readonly:'','aria-label':'보관한 글'}});
    copy.value = text;
    copy.onclick = event=>event.stopPropagation();
    miNotice(fragment,0);
    copy.select();
  });
}
