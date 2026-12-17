import { bindTopLayerMotion } from '../ui/motion';
import type { Context } from '../contract';
import { createIssuePage } from '../actions';
import { appendColumn, columnDocument, columnText } from '../core/markdown/columnLayout';
import { noteFromFrontmatter } from '../core/model';
import { nodePath } from '../core/noteTree';
import { newChild } from '../data/folderNotes';
import { splitDocument } from '../data/markdown';
import { getStepIndex } from '../views/palette';
import { escapeHtml } from '../core/markdown/sanitize';

export async function childPage(ctx:Context,path:string,html:boolean) {
  if (html) ctx.action('newhtml',path.startsWith('MI/노트/') ? path.slice(0,path.lastIndexOf('/')) : undefined);
  else if (path.startsWith('MI/노트/')) await newChild(ctx,nodePath(path));
  else ctx.action('newnote');
}

function dialog(shell:HTMLElement, label:string) {
  const panel = shell.ownerDocument.createElement('dialog');
  panel.className = 'mi-ribbon-dialog';
  panel.setAttribute('aria-label',label);
  panel.innerHTML = '<form><strong>'+label+'</strong><input required aria-label="'+label+'">'+
    '<div class="mi-options"></div><button type="button" class="btn">취소</button>'+
    '<button class="btn pri" type="submit">확인</button></form>';
  panel.querySelector('button')!.onclick = () => panel.close();
  bindTopLayerMotion(panel);
  shell.append(panel);
  panel.showModal();
  return panel;
}

// The journal and issue memo parsers require one continuous body. Use a normal
// two-column note there, keeping all journal line identities intact.
export function addColumns(shell:HTMLElement,ctx:Context) {
  const add = shell.closest('.col-root')?.querySelector<HTMLButtonElement>('.col-bar [data-column-action=right]');
  if (add) {
    if (add.disabled) throw Error('한 행에는 단을 4개까지 둘 수 있어요. 행을 먼저 추가하세요.');
    add.click();
    return;
  }
  const panel = dialog(shell,'새 두 단 노트 제목');
  panel.onsubmit = async e => {
    e.preventDefault();
    const submit = panel.querySelector<HTMLButtonElement>('[type=submit]')!;
    if (submit.disabled) return;
    submit.disabled = true;
    try {
      const columns = appendColumn(columnDocument('').columns)!;
      const note = await createIssuePage(ctx,panel.querySelector('input')!.value,'','',undefined,columnText('',columns));
      panel.close();
      ctx.open('note',note.id);
    } catch (error) {
      submit.disabled = false;
      ctx.notify(error instanceof Error ? error.message : '두 단 노트 제목을 확인하세요.');
    }
  };
}

function assertNoteTarget(text: string | null, id: string, step: string): asserts text is string {
  const current = text === null ? null : noteFromFrontmatter(splitDocument(text).fields);
  if (!current || current.mi_id !== id || (current.mi_step ?? '') !== step) {
    throw Error('노트가 바뀌었어요. 다시 여세요.');
  }
}

export async function linkStep(shell:HTMLElement,ctx:Context,path:string,insert:(id:string)=>void,flush:()=>Promise<boolean>) {
  const issue = [...ctx.data.issues.values()].find(i => i.path === path);
  if (issue) return ctx.action('step-link',issue.id);
  const note = [...ctx.data.notes.values()].find(n => n.path === path);
  const steps = await getStepIndex(ctx.data);
  if (!shell.isConnected) return;
  if (!steps.length) throw Error('연결할 Step이 없어요. 제품 Plan을 먼저 가져오세요.');
  const panel = dialog(shell,'연결할 Step 찾기');
  const input = panel.querySelector('input')!;
  const list = panel.querySelector<HTMLElement>('.mi-options')!;
  panel.querySelector<HTMLButtonElement>('[type=submit]')!.hidden = true;
  input.required = false;
  input.type = 'search';
  const draw = () => {
    const terms = input.value.trim().normalize('NFC').toLowerCase().split(/\s+/);
    list.innerHTML = steps.filter(s => terms.every(t => s.haystack.includes(t))).slice(0,30)
      .map(s => '<button type="button" class="btn" data-step="'+escapeHtml(s.step)+'">'+escapeHtml(s.title)+'</button>').join('')
      || '검색 결과가 없어요. 다른 검색어를 입력하세요.';
  };
  input.oninput = draw;
  panel.onsubmit = e => { e.preventDefault(); list.querySelector('button')?.click(); };
  list.onclick = async e => {
    const id = (e.target as HTMLElement).dataset.step;
    if (!id || list.inert) return;
    list.inert = true;
    try {
      if (note) {
        if (!await flush()) throw Error('편집 내용을 저장하고 다시 연결하세요.');
        const expected = await ctx.data.read(path);
        assertNoteTarget(expected,note.id,note.step);
        await ctx.data.commit('노트 Step 연결',[{path,fields:{mi_step:id},expected}]);
      } else insert(id);
      panel.close();
      if (note) ctx.refresh();
    } catch (error) {
      list.inert = false;
      ctx.notify(error instanceof Error ? error.message : 'Step 연결에 실패했어요. 노트 상태를 확인하세요.');
    }
  };
  draw();
}
