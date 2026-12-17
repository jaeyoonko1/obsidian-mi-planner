'use strict';

// Synthetic, in-memory preview. Reload restores the initial sample.
const $ = selector => document.querySelector(selector);
const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const ids = Array.from({length: 21}, (_, i) => 'MI-' + (101 + i));
const titles = ['기준 데이터 정리', '반복 측정 비교', '기록 양식 검토', '누락값 확인', '시각화 준비',
  '비교 그래프 작성', '단위 표기 통일', '공통 범례 검토', '검토 회의 준비', '의견 취합', '일정 확정', '결과 공유',
  '산포 확인', '검증표 작성', '조건 재확인', '범위 지정', '이상값 확인', '결과 요약', '주석 정리', '자료 보관', '최종 확인'];
const states = ['예정', '진행 중', '완료'];
const levels = ['낮음', '보통', '높음'];
const issues = Object.fromEntries(ids.map((id, i) => [id, {
  title: titles[i], state: i === 2 ? 2 : i % 2, priority: (i + 1) % 3, trash: false
}]));
const scopeNames = {personal:'개인', department:'부서'};
function board(name, scope, members = [], parents = {}) {
  return {name, scope, members, parents, folded: [], filter: false, column: true, selected: members[0]};
}
const boards = {
  all: board('전체 이슈', '', ids.slice()),
  a: board('이번 주 집중', 'personal', ids.slice(0, 12), {
    'MI-102':'MI-101', 'MI-103':'MI-101', 'MI-104':'MI-101', 'MI-106':'MI-105',
    'MI-107':'MI-105', 'MI-108':'MI-105', 'MI-110':'MI-109', 'MI-111':'MI-109', 'MI-112':'MI-109'
  }),
  b: board('다음 주 후보', 'personal'),
  c: board('공동 검토', 'department', ['MI-109','MI-102','MI-113','MI-105','MI-114'], {
    'MI-102':'MI-109', 'MI-113':'MI-109', 'MI-114':'MI-105'
  })
};
boards.a.selected = boards.c.selected = 'MI-102';
let key = 'a', scope = 'personal', view = '구조', dragId, moveId, notice = '', undo, redo;
const last = {personal:'a', department:'c'};
const current = () => boards[key];
const live = id => !issues[id].trash;
const remaining = id => issues[id].state !== 2;
const today = () => ids.slice(0,5).filter(live);
const modal = $('dialog');
const paths = {
  search:'M16 16l5 5 M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0',
  board:'M3 4h18v16H3z M9 4v16 M13 9h4 M13 14h3',
  day:'M3 5h18v16H3z M3 10h18 M8 3v4 M16 3v4',
  note:'M5 3h14v18H5z M9 9h6 M9 13h5',
  add:'M5 12h14 M12 5v14', down:'M6 9l6 6 6-6', right:'M9 6l6 6-6 6',
  leaf:'M12 4l8 8-8 8-8-8z', group:'M3 6h7l2 3h9v11H3z',
  grip:'M8 6h1 M15 6h1 M8 12h1 M15 12h1 M8 18h1 M15 18h1'
};
const icon = name => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
const btn = (action, text, cls='btn', attrs='') =>
  `<button type="button" class="${cls}" data-do="${action}" ${attrs}>${text}</button>`;
const active = yes => yes ? ' on' : '';
const segment = (options, selected, action) => `<div class="seg">${Object.entries(options).map(([id,name]) =>
  btn(action,name,active(selected===id),`data-value="${id}" aria-pressed="${selected===id}"`)).join('')}</div>`;
const title = id => esc(issues[id].title);
const children = id => current().members.filter(child => current().parents[child] === id);
function descendants(id) {
  return children(id).flatMap(child => [child, ...descendants(child)]);
}
function flatten(parent, depth = 0) {
  const b = current();
  return children(parent).flatMap(id => {
    if (b.filter && ![id,...descendants(id)].some(remaining)) return [];
    return [{id, depth}, ...(b.folded.includes(id) ? [] : flatten(id,depth+1))];
  });
}
function render() {
  const b = current(), plan = today(), left = plan.filter(remaining).length;
  const link = id => btn('board', icon('board') + `<span>${esc(boards[id].name)}</span><span class="ct">${boards[id].members.length}</span>`,
    'nv'+active(view==='구조' && id===key), `data-value="${id}"`);
  $('.side').innerHTML = `${btn('search',icon('search')+'찾기 · 이동 · 명령 <kbd>Ctrl K</kbd>','search')}
    <div class="slist">
    ${btn('오늘',icon('day')+`오늘<span class="ct" aria-label="미완료 ${left}건">${left}</span>`,'nv'+active(view==='오늘'),`aria-label="오늘 미완료 ${left}건"`)}
    ${btn('일지',icon('note')+'오늘 일지','nv'+active(view==='일지'))}
    <div class="sec">구조</div>${link('all')}
    <div class="scope">${segment(scopeNames,scope,'scope')}${btn('add',icon('add')+'추가','btn',`aria-label="${scopeNames[scope]} 보드 추가"`)}</div>
    ${Object.keys(boards).filter(id=>boards[id].scope===scope).map(link).join('')}
    <p>부서는 로컬 구분입니다.<br>권한 공유와 동기화는 없습니다.</p></div>`;
  $('.status').innerHTML = `<span class="ok"><i></i>로컬 시안</span><span class="grow"></span>오늘 남음 ${left}`;
  $('.main').innerHTML = `<section class="screen">
    <div class="tb"><small>${esc(scopeNames[b.scope] || '전체')}　/　${esc(b.name)}</small><span class="sp"></span>
    ${view==='구조' ? '' : btn('구조','구조로 복귀')}</div>
    ${view==='구조' ? structure(b) : view==='오늘' ? todayView(plan,left) : documentView(b)}
    <div role="status" class="feedback">${esc(notice)}</div></section>`;
  notice = '';
}
function structure(b) {
  const rows = flatten();
  const item = b.selected;
  return `<div class="vh"><h1>${esc(b.name)}</h1><small>이슈 ${b.members.length}</small><span class="sp"></span>
    ${key==='all' ? '' : btn('import', icon('add')+'이슈 불러오기','btn pri')}</div>
    <div class="tb">${btn('filter','미완료','btn',`aria-pressed="${b.filter}"`)}
    ${btn('column','중요도 열','btn',`aria-pressed="${b.column}"`)}
    ${btn('foldAll',b.folded.length?'모두 펼치기':'모두 접기','btn',b.members.some(id=>children(id).length)?'':'disabled')}
    <span class="sp"></span>${btn('undo','되돌리기','btn',undo?'':'disabled')}${btn('redo','다시 실행','btn',redo?'':'disabled')}</div>
    <div class="workspace">
    <div class="gridbox"><div class="matrix ${b.column?'':'short'}">
    <div class="line heading"><span>이슈 계층</span><span>상태</span>${b.column?'<span>중요도</span>':''}</div>
    ${rows.map(({id,depth})=>row(id,depth,b)).join('')}</div>
    ${rows.length?'':`<div class="empty">${b.members.length?'미완료 이슈가 없습니다.':key==='all'?'원본이 없습니다.':'이슈 불러오기로 보드에 원본을 연결하세요.'}</div>`}</div>
    ${rows.some(row=>row.id===item) ? inspector(item) : ''}</div>
    <small>제목·상태·중요도는 모든 보드에 반영됩니다. 끌어서 위·하위·아래로 옮기면 이 보드만 바뀝니다.</small>`;
}
function row(id, depth, b) {
  const issue = issues[id], group = children(id).length>0, open = !b.folded.includes(id);
  return `<div class="line${active(b.selected===id)}" data-id="${id}">
    <div class="subject">${btn('move',icon('grip'),'ib',`draggable="true" aria-label="${id} 배치 이동"`)}
    ${'<i></i>'.repeat(depth)}
    ${group ? btn('fold',icon(open?'down':'right'),'ib',`aria-label="${id} 하위" aria-expanded="${open}"`) : '<b></b>'}
    ${btn('select',icon(group?'group':'leaf')+id,'number '+(group?'parent':''),`aria-pressed="${b.selected===id}"`)}
    <input aria-label="${id} 제목" value="${title(id)}"></div>
    ${btn('state',states[issue.state],'pill s'+issue.state,`aria-label="${id} 상태 ${states[issue.state]}"`)}
    ${b.column?btn('priority',levels[issue.priority],'rank r'+issue.priority,`aria-label="${id} 중요도 ${levels[issue.priority]}"`):''}</div>`;
}
function inspector(id) {
  const locations = Object.entries(boards).filter(([k,b])=>k!=='all' && b.members.includes(id));
  return `<aside><div class="tb"><strong>원본 이슈</strong><span class="sp"></span><small>${id}</small></div>
    <h2>${title(id)}</h2><div class="tb">${btn('노트',icon('note')+'연결 노트')}${btn('일지',icon('day')+'오늘 일지')}</div>
    <h3>보드별 위치</h3>${locations.map(([k,b])=>btn('board',
      `<small>${scopeNames[b.scope]} · ${esc(b.name)}</small><br>${b.parents[id]?title(b.parents[id])+' › 하위':'최상위'}`,
      'location'+active(k===key),`data-value="${k}" data-target="${id}"`)).join('')||'<small>연결한 보드 없음</small>'}
    <div class="actions">${key==='all'?'':btn('remove','이 보드에서 제외')}
    ${btn('trash','원본 휴지통으로','btn danger')}</div></aside>`;
}
function todayView(plan,left) {
  return `<div class="vh"><h1>오늘</h1><small>계획 ${plan.length}</small></div>
    <div class="tb"><strong>오늘 계획 ${plan.length}</strong><span class="sp"></span>남음 ${left}</div>
    <div class="gridbox">${plan.map(id=>btn('complete',`${icon('leaf')}${title(id)}<span class="sp"></span>${remaining(id)?'완료하기':'완료 취소'}`,
      'nv'+active(!remaining(id)),`data-value="${id}" aria-pressed="${!remaining(id)}"`)).join('')||'오늘 계획이 없습니다.'}</div>`;
}
function documentView(b) {
  return `<h1>${view==='노트'?'연결 노트':'오늘 일지'}</h1><div class="gridbox excerpt">
    <small>읽기 미리보기</small><h2>${b.selected ? title(b.selected) : '오늘 기록'}</h2>
    ${view==='노트'?'기준과 반복 측정값을 같은 단위로 비교한다.':'09:30　비교표의 단위와 누락값을 확인했다.'}
    </div>${view==='노트'?btn('일지','오늘 일지 열기'):''}`;
}

function show(label, content) {
  modal.innerHTML = `<div class="tb"><h2 id="dialog-title">${label}</h2><span class="sp"></span>${btn('close','닫기')}</div>${content}`;
  modal.showModal();
  modal.querySelector('input')?.focus();
}
function reveal(id) {
  const b = current();
  b.selected = id;
  if (!flatten().some(row=>row.id===id)) {
    if (!remaining(id)) b.filter=false;
    for(let parent=b.parents[id]; parent; parent=b.parents[parent])
      b.folded=b.folded.filter(x=>x!==parent);
  }
}
function openBoard(k, id) {
  key = k;
  view = '구조';
  if (current().scope) {
    scope = current().scope;
    last[scope] = k;
  }
  if (id) reveal(id);
}
function detach(b,id) {
  if (!b.members.includes(id)) return;
  for (const child of b.members) if (b.parents[child]===id) b.parents[child]=b.parents[id];
  delete b.parents[id];
  b.members = b.members.filter(x=>x!==id);
  b.folded = b.folded.filter(x=>x!==id);
  if (b.selected===id) b.selected = b.members[0];
}
function snapshot() {
  return structuredClone({boards,issues,key});
}
function record() {
  undo=snapshot();
  redo=null;
}
function restore(saved) {
  for (const [k,b] of Object.entries(saved.boards)) {
    boards[k].members=b.members;
    boards[k].parents=b.parents;
    boards[k].selected=b.selected;
  }
  Object.assign(issues,saved.issues);
  openBoard(saved.key);
}
function move(id, target, position) {
  const b=current(), branch=[id,...descendants(id)];
  if (branch.includes(target) || !b.members.includes(target) || !b.members.includes(id)) {
    notice='자기 자신이나 하위로 옮길 수 없습니다. 다른 위치를 고르세요.';
    return;
  }
  record();
  b.members=b.members.filter(x=>!branch.includes(x));
  b.parents[id]=position==='inside'?target:b.parents[target];
  const offset=b.members.indexOf(target)+(position==='before'?0:1+descendants(target).length);
  b.members.splice(offset,0,...branch);
  reveal(id);
  notice='현재 보드의 배치만 변경했습니다.';
}
const groups = [
  ['명령',8,['구조','오늘','일지'].map(name=>({name,action:name}))],
  ['이슈',6,[]],
  ['Step',6,ids.slice(0,7).map((id,i)=>({name:'합성 검토 단계 '+(i+1),detail:titles[i]}))],
  ['노트',4,ids.slice(0,5).map((id,i)=>({name:'합성 검토 노트 '+(i+1),detail:titles[i]}))]
];
let limits;
function searchResults(reset) {
  const query=$('#query').value.trim().toLowerCase();
  const words=query.split(/\s+/);
  if(reset) limits=groups.map(group=>group[1]);
  groups[1][2]=ids.filter(live).map(id=>({name:id+'　'+issues[id].title,id}));
  $('#results').innerHTML=groups.map(([label,size,items],i)=>{
    const exact=items.find(item=>item.id?.toLowerCase()===query);
    const hits=exact?[exact]:[];
    for(const item of items) {
      if (hits.length>limits[i]) break;
      if(item!==exact && words.every(word=>(item.name+' 합성').toLowerCase().includes(word))) hits.push(item);
    }
    if (!hits.length) return '';
    return `<h3>${label}</h3>` + hits.slice(0,limits[i]).map((item,j)=>
      btn('result',esc(item.name),'nv',`data-group="${i}" data-value="${items.indexOf(item)}" data-index="${j}"`)).join('')+
      (hits.length>limits[i]?btn('more',label+' 더 보기','btn',`data-value="${i}"`):'');
  }).join('') || '<p role="status">결과가 없습니다. 검색어를 줄여 보세요.</p>';
}
function search() {
  show('찾기 · 이동 · 명령',`<input id="query" aria-label="검색어" placeholder="MI- 또는 정확한 ID로 찾기">
    <div id="results"></div><small>↑ ↓ 이동　Enter 열기　Esc 복귀</small>`);
  $('#query').oninput=()=>searchResults(true);
  searchResults(true);
}
function edit(id,field,value) {
  if(issues[id][field]===value) return;
  record();
  issues[id][field]=value;
  current().selected=id;
  notice='원본을 수정했습니다. 연결된 보드에 함께 반영됩니다.';
}
document.addEventListener('click',event=>{
  const button=event.target.closest('button');
  if(!button) return;
  const root=document.documentElement.dataset;
  if(button.id==='theme') {
    root.mode=root.mode==='dark'?'light':'dark';
    button.textContent=root.mode==='dark'?'라이트':'다크';
    return;
  }
  if(button.id==='density') {
    root.density=root.density==='normal'?'compact':'normal';
    button.textContent=root.density==='normal'?'촘촘':'보통';
    return;
  }
  const {do:action,value,target,group}=button.dataset;
  const b=current(), id=button.closest('[data-id]')?.dataset.id || b.selected;
  switch(action) {
    case 'close': return modal.close();
    case 'search': return search();
    case 'more': {
      const first=limits[value];
      limits[value]+=groups[value][1];
      searchResults(false);
      return $(`[data-group="${value}"][data-index="${first}"]`).focus();
    }
    case 'result': {
      const result=groups[group][2][value];
      if(result.detail) {
        $('#results').innerHTML=`<h3>${esc(result.name)}</h3>${esc(result.detail)} · 합성 미리보기`;
        return;
      }
      if(result.id) openBoard(b.members.includes(result.id)?key:'all',result.id);
      else view=result.action;
      break;
    }
    case 'board': openBoard(value,target); break;
    case 'scope': openBoard(last[value]); break;
    case 'add': return show(scopeNames[scope]+' 보드 추가',
      `<input id="name" aria-label="보드 이름" maxlength="48" placeholder="보드 이름">${btn('create','만들기','btn pri')}<p role="alert"></p>`);
    case 'create': {
      const name=$('#name').value.trim();
      if(!name || Object.values(boards).some(x=>x.scope===scope && x.name===name)) {
        modal.querySelector('p').textContent='이름이 비었거나 이미 있습니다. 다른 이름을 입력하세요.';
        return;
      }
      const k='board-'+Object.keys(boards).length;
      boards[k]=board(name,scope);
      undo=redo=null;
      openBoard(k);
      break;
    }
    case 'import': {
      const choices=ids.filter(x=>live(x)&&!b.members.includes(x));
      return show('이슈 불러오기',`<p>원본을 연결합니다. 배치는 이 보드에만 적용됩니다.</p>${choices.map(x=>
        btn('include',x+'　'+title(x),'nv',`data-value="${x}"`)).join('')||'모든 원본이 이미 있습니다.'}`);
    }
    case 'include': record(); b.members.push(value); reveal(value); break;
    case 'remove': case 'trash': {
      const trash=action==='trash';
      return show(trash?'원본 휴지통으로':'이 보드에서 제외',
        `<p>${id} · ${title(id)}</p><p>${trash?'전체 이슈와 연결된 모든 보드, 오늘 계획에서 사라집니다.':'현재 배치만 제거합니다. 원본과 다른 보드에는 남습니다.'}</p>${btn(trash?'confirmTrash':'confirmRemove',trash?'원본을 휴지통으로 이동':'제외하기',trash?'btn danger':'btn pri')}`);
    }
    case 'confirmRemove': record(); detach(b,id); notice='원본을 보존했습니다. 다시 불러올 수 있습니다.'; break;
    case 'confirmTrash':
      record(); issues[id].trash=true; Object.values(boards).forEach(x=>detach(x,id));
      notice='원본을 휴지통으로 옮겼습니다. 되돌리기로 복구하세요.'; break;
    case 'undo': redo=snapshot(); restore(undo); undo=null; break;
    case 'redo': undo=snapshot(); restore(redo); redo=null; break;
    case 'select': b.selected=id; break;
    case 'state': case 'priority': edit(id,action,(issues[id][action]+1)%3); break;
    case 'filter': b.filter=!b.filter; break;
    case 'column': b.column=!b.column; break;
    case 'fold': b.folded=b.folded.includes(id)?b.folded.filter(x=>x!==id):[...b.folded,id]; break;
    case 'foldAll': b.folded=b.folded.length?[]:b.members.filter(x=>children(x).length); break;
    case 'complete': {
      const issue=issues[value];
      record();
      if (remaining(value)) {issue.previous=issue.state; issue.state=2;}
      else issue.state=issue.previous??0;
      break;
    }
    case 'move': {
      moveId=id;
      const choices=b.members.filter(x=>x!==id&&!descendants(id).includes(x));
      return show(id+' 배치 이동',choices.map(x=>`<div class="tb">${x} ${title(x)}<span class="sp"></span>${['위','하위','아래'].map((name,i)=>
        btn('place',name,'btn',`data-target="${x}" data-value="${['before','inside','after'][i]}"`)).join('')}</div>`).join('')||'다른 이슈를 먼저 불러오세요.');
    }
    case 'place': move(moveId,target,value); break;
    case '오늘': case '일지': case '노트': case '구조': view=action; break;
    default: return;
  }
  if(modal.open) modal.close();
  render();
  if(action==='result'||action==='구조'||action==='place'||target) $('.line.on .number')?.focus();
  else if(event.detail===0) {
    const parent=button.closest('[data-id]') ? `[data-id="${id}"] ` : '';
    const match=value ? `[data-value="${value}"]` : '';
    ($(parent+`[data-do="${action}"]`+match) || $('.line.on .number') || $('.search')).focus();
  }
});
document.addEventListener('change',event=>{
  const row=event.target.closest('[data-id]');
  if (!row) return;
  const id=row.dataset.id;
  const text=event.target.value.trim();
  if(text) edit(id,'title',text);
  else notice='제목이 비어 있습니다. 제목을 입력하세요.';
  event.target.value=issues[id].title;
  $('.feedback').textContent=notice;
  notice='';
  if($('aside')) $('aside').outerHTML=inspector(id);
  document.querySelectorAll('.line[data-id]').forEach(line=>{
    line.classList.toggle('on',line===row);
    line.querySelector('.number').setAttribute('aria-pressed',String(line===row));
  });
});
document.addEventListener('keydown',event=>{
  if(event.isComposing || event.keyCode===229) return;
  if(!modal.open && event.ctrlKey && event.key.toLowerCase()==='k') {
    event.preventDefault();
    return search();
  }
  if(event.target.closest('[data-id] input')) {
    if(event.key==='Escape') event.target.value=issues[event.target.closest('[data-id]').dataset.id].title;
    if(['Enter','Escape'].includes(event.key)) event.target.blur();
  }
  if(event.key==='Enter' && event.target.id==='name') return $('[data-do=create]').click();
  if(!modal.open || !$('#query')) return;
  const list=[...document.querySelectorAll('#query, #results button')];
  const index=list.indexOf(event.target);
  if(event.key==='Enter' && index===0) list[1]?.click();
  if(['ArrowUp','ArrowDown'].includes(event.key)) {
    event.preventDefault();
    list[Math.min(list.length-1,Math.max(0,index+(event.key==='ArrowDown'?1:-1)))].focus();
  }
});
const clearDrop=()=>document.querySelectorAll('[data-drop]').forEach(row=>delete row.dataset.drop);
document.addEventListener('dragstart',event=>{
  if(!event.target.matches('[draggable]')) return;
  dragId=event.target.closest('[data-id]').dataset.id;
  event.dataTransfer.setData('text/plain',dragId);
});
document.addEventListener('dragover',event=>{
  const row=event.target.closest('[data-id]');
  if(!row || !dragId) return;
  event.preventDefault();
  clearDrop();
  const rect=row.getBoundingClientRect(), y=(event.clientY-rect.top)/rect.height;
  row.dataset.drop=y<.3?'before':y>.7?'after':'inside';
});
document.addEventListener('drop',event=>{
  const row=event.target.closest('[data-drop]');
  if(!row || !dragId) return;
  event.preventDefault();
  move(dragId,row.dataset.id,row.dataset.drop);
  dragId=null;
  render();
});
document.addEventListener('dragend',()=>{dragId=null;clearDrop();});
render();
