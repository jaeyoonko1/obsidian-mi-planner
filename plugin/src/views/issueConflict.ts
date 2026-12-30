import { esc } from '../util/dom';

export function chooseIssueValue(host: HTMLElement, mine: unknown, outside: unknown): Promise<boolean> {
  const label = (value: unknown) => esc(String(value ?? '') || '없음');
  const dialog = host.ownerDocument.createElement('dialog');
  dialog.className = 'mod mi-structure-dialog';
  dialog.setAttribute('aria-label','이슈 값 비교');
  dialog.innerHTML = '<form method="dialog" class="mi-structure-form"><div class="mh"><h2>다른 곳에서 바뀌었어요.</h2></div>' +
    '<div class="mb"><p>내 값 · ' + label(mine) + '</p><p>바깥 값 · ' + label(outside) + '</p></div>' +
    '<div class="mf"><button type="submit" class="btn" value="outside">바깥 값 쓰기</button>' +
    '<button type="submit" class="btn pri" value="mine">내 값으로 저장</button></div></form>';
  const root = host.isConnected ? host.closest('.mi-root') ?? host : host.ownerDocument.body;
  root.append(dialog);
  return new Promise(resolve => {
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(dialog.returnValue === 'mine');
    },{once:true});
    dialog.showModal();
  });
}
