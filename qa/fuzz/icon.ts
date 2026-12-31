import type { Driver } from './driver';
import { read } from './fixtures';
import { iconKey,jsonValid,statePath } from './recovery';

export async function choose(d:Driver,colour:string) {
  const picker=d.p.locator('.mi-icon-picker:visible');
  await d.p.locator('.mi-note:visible [data-choose-icon]').first().click();
  await picker.locator('button[data-color='+colour+']').click();
  return picker.getByRole('button',{name:'적용',exact:true});
}
export function colourOf(vault:string) {
  const body=read(vault,statePath);
  return body && jsonValid(body)?JSON.parse(body)[iconKey]?.color:undefined;
}
