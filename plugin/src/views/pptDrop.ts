import { escapeHtml } from '../core/markdown/sanitize';
import type { DroppedPpt } from '../editor/paste';
import { showDialog } from './structure/dialogs';

type Mode = 'link' | 'copy' | 'child';

export function showPptDrop(host:HTMLElement, decks:DroppedPpt[], note:boolean, save:(mode:Mode)=>Promise<()=>void>) {
  const protectedFile = decks.some(deck=>deck.protected);
  const missing = decks.some(deck=>!deck.url);
  const denied = decks.some(deck=>deck.denied);
  const unsupported = protectedFile && process.platform !== 'win32';
  const title = decks.length === 1 ? escapeHtml(decks[0].file.name) : 'PPT 파일 '+decks.length+'개';
  const body = '<strong>'+title+'</strong>' +
    (protectedFile ? '<p>보호된 파일이에요. PowerPoint로 복사본을 만들면 보호가 풀린 파일이 볼트에 남을 수 있어요. 회사 규정에서 허용할 때만 만드세요. 슬라이드를 복사하므로 지금 클립보드 내용은 지워져요.</p>' : '') +
    (missing ? '<p>파일 탐색기에서 끌어 놓으세요.</p>' : '') +
    (denied ? '<p>파일을 읽을 권한이 없어요. 원본 위치와 권한을 확인하세요.</p>' : '') +
    (unsupported ? '<p>보호된 파일은 Windows에서만 복사할 수 있어요.</p>' : '') +
    '<p role="status" hidden></p>';
  let finish:(()=>void)|undefined;
  const dialog = showDialog(host,'PPT 넣기',body,async (form,submitter) => {
    const mode = submitter === copy ? 'copy' : child && submitter === child ? 'child' : 'link';
    const copying = mode !== 'link';
    const active = [...form.querySelectorAll<HTMLButtonElement>('button:enabled')];
    for (const button of active) button.disabled = true;
    status.hidden = false;
    status.textContent = copying && protectedFile ? 'PowerPoint로 복사하는 중이에요.' : '넣는 중이에요.';
    try {
      finish = await save(mode);
    } catch (error) {
      status.hidden = true;
      for (const button of active) button.disabled = false;
      if (copying && protectedFile) {
        copy.disabled = true;
        if (child) child.disabled = true;
      }
      throw error;
    }
  },'원본에 링크만 연결');
  dialog.classList.add('mi-ppt-drop');
  const status = dialog.querySelector<HTMLElement>('[role=status]')!;
  const link = dialog.querySelector<HTMLButtonElement>('[type=submit]')!;
  const blocked = denied || unsupported || decks.some(deck=>deck.protected && !deck.url);
  function option(button:HTMLButtonElement, label:string, hint:string, disabled:boolean) {
    button.type = 'submit';
    button.className = 'btn mi-ppt-option';
    button.setAttribute('aria-label',label);
    button.setAttribute('aria-description',hint);
    button.innerHTML = '<strong>'+label+'</strong><small>'+hint+'</small>';
    button.disabled = disabled;
    status.before(button);
    return button;
  }
  option(link,'원본에 링크만 연결','파일을 복사하지 않고 본문에 원본 링크를 넣어요.',missing);
  const copy = option(host.ownerDocument.createElement('button'),'노트에 복사하고 링크 연결',
    '본문에 복사한 PPT를 넣어요.',blocked);
  const child = note && option(host.ownerDocument.createElement('button'),'노트에 복사하고 하위 PPT로 만들기',
    '본문은 그대로 두고 노트 아래에 PPT를 추가해요.',blocked);
  (missing ? copy : link).focus();
  dialog.addEventListener('close',()=>finish?.(),{once:true});
}
