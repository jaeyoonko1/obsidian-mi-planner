import { Modal } from 'obsidian';
import type { App } from 'obsidian';
import { remote } from 'electron';

export function promptFor(app:App,title:string,label:string,detail:string,initial?:string) {
  return new Promise<string|undefined>(resolve=>{
    const modal=new Modal(app);
    modal.setTitle(title);
    modal.contentEl.createEl('p',{text:detail});
    const field=initial===undefined?undefined:modal.contentEl.createEl('input',{type:'text',value:initial,attr:{'aria-label':'폴더 경로'}});
    const controls=modal.contentEl.createDiv({cls:'modal-button-container'});
    controls.createEl('button',{text:'취소'}).onclick=()=>modal.close();
    controls.createEl('button',{text:label,cls:'mod-cta'}).onclick=()=>{
      resolve(field?field.value.trim():'yes');modal.close();
    };
    modal.onClose=()=>resolve(undefined);
    modal.open();
    field?.select();
  });
}
export async function choose(app:App,title:string,initial:string) {
  const dialog=(remote as {dialog?:{showOpenDialog(options:object):Promise<{filePaths:string[]}>}}|undefined)?.dialog;
  if(dialog) return (await dialog.showOpenDialog({title,defaultPath:initial,properties:['openDirectory','createDirectory']})).filePaths[0];
  return promptFor(app,title,'선택','볼트 밖 폴더의 전체 경로를 입력하세요.',initial);
}
