export const store = `
window.require = k => new Proxy({ Menu: class { addItem(f){f(this);return this} addSeparator(){return this} onHide(){} showAtMouseEvent(){} showAtPosition(){}
  setTitle(){return this} setDisabled(){return this} setChecked(){return this} onClick(){return this} setWarning(){return this} setIcon(){return this} setSection(){return this} setSubmenu(){return this} },
  loadMathJax: async()=>{}, finishRenderMath: async()=>{}, renderMath: ()=>document.createElement('span'),
  promises: {}, promisify: f=>f, realpath: {native(){}}, realpathSync: {native(){}}, join: (...a)=>a.join('/'),
  createHash: ()=>({update(){return this},digest(){return ''}}) }, { get:(o,k)=>o[k]||function(){} });
for (const C of [Element, DocumentFragment]) {
  C.prototype.createEl = function(t,o={}) { const e=document.createElement(t); if(o.cls)e.className=o.cls; if(o.text)e.textContent=o.text; this.append(e); return e };
  C.prototype.createDiv = function(o) { return this.createEl('div',o) }; C.prototype.createSpan = function(o) { return this.createEl('span',o) };
}
window.start = async (path, text) => {
  const issue = { id:'T-0513', path:'MI/이슈/T-0513.md', title:'첫 Lot 대응 준비', level:'task', parent:'', order:1, status:'todo', priority:'normal',
    mark:'urgent', planned:'2026-12-17', due:'', requester:'', step:'', fields:{aliases:[]} };
  const files = new Map([[path,text],[issue.path,'---\\nmi_id: T-0513\\n---\\n']]), subs = new Set(), state = new Map();
  const emit = p => { for (const f of [...subs]) f(p) };
  const data = { issues:new Map([[issue.id,issue]]), plans:new Map(), notes:new Map([['N-1',{id:'N-1',title:'시험',path}]]), journals:new Map(),
    linkInfo:()=>null, presentationPaths:()=>[], documentIdAt(){}, captureUndo(){}, undo:async()=>{}, redo:async()=>{},
    read:async p=>files.get(p)??null, state:(k,v)=>state.has(k)?state.get(k):v, remember:async(k,v)=>{state.set(k,v)},
    subscribe:f=>{subs.add(f);return()=>subs.delete(f)},
    commit:async(label,writes)=>{ for(const w of writes) if('text' in w && w.expected !== '' /* 일지는 해시로 비교한다. 여기서는 뺀다 */ && (files.get(w.path)??null)!==(w.expected??null)) throw Error('충돌: '+label);
      for(const w of writes) if('text' in w) files.set(w.path,w.text); else if (w.path===issue.path) Object.assign(issue,w.fields);
      for(const w of writes) emit(w.path) } };
  const ctx = {data,notify(){},today:'2026-12-31',officeEnabled:false,action(){},open(){},select(){},source(){},openFile(){}};
  const host = document.getElementById('host'), journal = path.includes('일지');
  const mount = () => (journal ? bundle.mountEditor : bundle.mountColumnEditor)(host, ctx, path);
  let dispose = await mount();
  let secondHost, closeSecond;
  window.t = { ctx, second:async()=>{
      secondHost=host.parentElement.createDiv();
      closeSecond=await bundle.mountColumnEditor(secondHost,ctx,path);
    }, flushSecond:()=>bundle.flushColumnEditor(secondHost), text:()=>bundle.editorsFor(data,path)[0].text(), data, dispose:()=>{closeSecond?.();secondHost?.remove();dispose()}, reopen:async()=>{dispose();host.replaceChildren();dispose=await mount()}, hold:()=>{
      const commit=data.commit;
      const gate=new Promise(done=>window.t.release=done);
      data.commit=async(...args)=>{await gate;return commit(...args)};
    }, findPath:()=>bundle.editorsFor(data)[0]?.path,
    resume:key=>bundle.resumeNote(host,path,new KeyboardEvent('keydown',{key,cancelable:true})),
    remove:()=>{files.delete(path);data.notes.delete('N-1');emit(path)},
    created:()=>[...files].find(([p])=>p.startsWith('MI/노트/복구한 노트 '))?.[1],
    move:next=>{files.set(next,text);data.notes.set('N-1',{id:'N-1',path:next});emit(next)},
    read:p=>files.get(p),
    title:()=>issue.title, file:()=>files.get(path), flush:()=>(journal?bundle.flushEditor:bundle.flushColumnEditor)(host),
    outside:s=>{files.set(path,s);emit(path)} };
};`;
