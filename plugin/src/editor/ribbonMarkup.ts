import { quickColors, ribbonCommands, type RibbonId } from '../core/ribbon';
import { glyph } from './ribbonIcons';

function button(id:RibbonId, content?:string, cls='', attrs='') {
  const [label,key] = ribbonCommands[id];
  return '<button type="button" class="rb '+cls+'" data-cmd="'+id+'" aria-label="'+label+'" title="'+
    label+(key ? ' '+key : '')+'" '+attrs+'>'+(content ?? label)+'</button>';
}
type Icon = Parameters<typeof glyph>[0];
const big = (id:RibbonId, icon:Icon, label:string = ribbonCommands[id][0]) =>
  button(id,glyph(icon)+'<span class="lbl">'+label+'</span>','big');
const small = (id:RibbonId, icon:Icon, label=false) => button(id,glyph(icon)+(label ? ribbonCommands[id][0] : ''));
const col = (...items:string[]) => '<div class="gcol">'+items.join('')+'</div>';
const row = (...items:string[]) => '<div class="grow">'+items.join('')+'</div>';
const group = (name:string, items:string, cls='') => '<div class="grp '+cls+'"><div class="gb">'+items+
  '</div><div class="gl">'+name+'</div></div>';
const segment = (...ids:RibbonId[]) => '<div class="rseg">'+ids.map(id => button(id)).join('')+'</div>';
const styleIds = ['h1','h2','h3','body'] as const;
export const styleButtons = styleIds.map(id => button(id,undefined,'style '+id)).join('');
const swatches = (Object.keys(quickColors) as (keyof typeof quickColors)[]).map((id,i) => {
  const preview = ['var(--mi-text)','#ff6b81','#ffb36b','#64e4ae','#729eff','#ac91ff'][i];
  return button(id,'','sw','style="--mi-swatch:'+preview+'"');
}).join('');
const clipboard = big('paste','paste')+col(small('cut','cut'),small('copy','copy'))+
  col(small('undo','undo'),small('redo','redo'))+small('paint','brush');
const font = col(row('<span class="sizebox">'+button('size','14')+button('smaller','A−')+button('larger','A+')+'</span>',
  button('color','<b>가</b><u></u>','colorbtn'),button('highlight',glyph('hl')+'<u></u>','colorbtn'),small('clear','eraser')),
  row(button('bold','<b>B</b>'),button('italic','<i>I</i>'),button('underline','<u>U</u>'),button('strike','<s>S</s>'),swatches));
const paragraph = col(row(small('bullet','list'),small('check','todo'),small('outdent','out'),small('indent','in')),
  row(small('fold','fold'),small('date','cal'),small('time','clock'),small('link','link')));
const styles = '<div class="stylegrid">'+styleButtons+'</div>'+button('styles','<b>가</b><span>제목 ▾</span>','big stylecmp');
export const taskButtons = big('promote','up','할 일로')+col(small('star','star'),small('urgent','bang'));
const home = group('클립보드',clipboard)+group('글꼴',font,'fontgrp')+group('단락',paragraph)+group('스타일',styles)+
  group('할 일',taskButtons,'opt')+'<button type="button" data-more class="rb more" title="할 일" aria-label="할 일 도구">•••</button>';
const plainTable = '<button type="button" class="rb big" data-plain-table aria-label="일반 표">'+
  glyph('table')+'<span class="lbl">일반 표</span></button>';
const insert = group('표 · 배치',plainTable+big('table','table')+big('chart','chart')+big('columns','cols'))+
  group('개체',big('image','img')+big('link','link')+big('code','code')+big('html','code'))+group('MI',big('child','file')+big('step','box'));
const table = group('행 · 열',col(small('row-above','rowin',true),small('row-below','rowin',true))+
  col(small('col-left','colin',true),small('col-right','colin',true))+big('delete','del'))+
  group('맞춤',col(row(small('left','al'),small('center','ac'),small('right','ar')),row(small('merge','merge',true),button('wrap'))))+
  group('셀',big('fit','fit')+big('sort','sort')+col(button('header'),button('sum')))+group('그래프',big('graph','chart'));
const view = group('밀도 Ctrl+Shift+.',segment('compact','normal','cozy'))+group('모양',segment('system','light','dark'))+
  group('본문',button('fold',glyph('fold')+'모두 접기')+button('wide'));
const panes = {home,insert,table,view};
const labels = {home:'홈',insert:'삽입',table:'표',view:'보기'};
const ids = Object.keys(panes) as (keyof typeof panes)[];
const barGroup = (name:string, ...commands:RibbonId[]) =>
  '<div class="jr-tool-group"><span>'+name+'</span>'+commands.map(id => button(id)).join('')+'</div>';
const tableChoices = '<button type="button" data-cmd="table" data-value="plain">일반 표</button>'+button('table');
export const barMenus = {
  tables:tableChoices,
  grid:barGroup('행 · 열','row-above','row-below','col-left','col-right','delete')+
    barGroup('맞춤','left','center','right','merge','wrap')+barGroup('셀','fit','sort','header','sum','graph'),
  all:barGroup('클립보드','undo','redo','cut','copy','paste','paint','clear')+
    barGroup('글꼴','size','smaller','larger','bold','italic','underline','strike','color','highlight')+
    '<div class="jr-tool-group"><span>빠른 색</span>'+swatches+'</div>'+
    barGroup('단락','styles','bullet','check','outdent','indent','fold')+
    barGroup('삽입','date','time','image','link','code','chart','columns','html','child','step')+
    '<div class="jr-tool-group"><span>표</span>'+tableChoices+'</div>'+
    barGroup('할 일','promote','star','urgent')+barGroup('밀도','compact','normal','cozy')+
    barGroup('모양','system','light','dark','wide')+
    '<div class="jr-tool-group"><span>리본</span>'+button('tools')+button('collapse')+
      button('shortcuts','<span class="knob"></span>단축키','sw-toggle','role="switch"')+'</div>',
};
function journalButtons(idle:boolean) {
  const disabled = idle ? 'disabled' : '';
  return '<button type="button" data-jr-format aria-label="서식 펼치기" title="서식 펼치기" aria-expanded="false" '+disabled+'>가</button>'+
    '<button type="button" aria-label="할 일로 만들기" title="할 일로 만들기 Ctrl+Shift+Enter" '+
      (idle ? disabled : 'data-cmd="promote"')+'>'+glyph('task')+'</button>'+
    '<button type="button" aria-label="표 넣기" title="표 넣기" '+
      (idle ? disabled : 'data-cmd="table" data-menu="tables"')+'>'+glyph('grid')+'</button>'+
    '<button type="button" aria-label="되돌리기" title="되돌리기 Ctrl+Z" '+
      (idle ? 'data-jr-undo' : 'data-cmd="undo"')+'>'+glyph('undo')+'</button>';
}

export function idleBar(): string {
  return '<div class="jr-idle">'+journalButtons(true)+'</div>';
}

export function barMarkup() {
  return '<div class="jr-fmt" hidden>'+small('bold','bold')+small('italic','italic')+
    small('underline','underline')+small('strike','strike')+small('highlight','marker')+
    button('color','가')+small('outdent','outdent')+small('indent','indent')+
    '<button type="button" data-more title="모든 도구" aria-label="모든 도구">'+glyph('more')+'</button></div>'+
    journalButtons(false)+'<div class="mi-ribbon-pop" popover="auto"></div>';
}

export function ribbonMarkup(mini:boolean) {
  const tabs = mini ? '' : '<div class="rtabs"><div role="tablist" aria-label="서식 리본">'+
    ids.map(id => '<button type="button" class="rtab" role="tab" data-rp="'+id+'" '+(id==='table'?'hidden':'')+'>'+labels[id]+'</button>').join('')+
    '</div><span class="ribbon-hint">B · I · U는 다음 입력부터 적용</span>'+
    button('tools','단·표 ▾','legacy')+
    button('shortcuts','<span class="knob"></span><span>단축키</span>','sw-toggle','role="switch"')+
    small('collapse','min')+'</div>';
  return tabs+'<div class="rbody">'+ids.filter(id => !mini || id==='home').map(id =>
    '<div class="rpane" role="tabpanel" data-rp="'+id+'">'+panes[id]+'</div>').join('')+'</div>'+
    '<div class="mi-ribbon-pop" popover="auto"></div>';
}
