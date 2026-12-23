import { editorInfoField, editorLivePreviewField, FuzzySuggestModal, MarkdownRenderChild, Notice,
  type Plugin, type TFile } from 'obsidian';
import { Decoration, ViewPlugin, WidgetType, type EditorView, type ViewUpdate } from '@codemirror/view';
import type { Context } from '../contract';

const type = 'mi-office-pptx';
const presentation = /\.p[op]tx(?:#(?:\d+|id=\d+))?$/i;

export function installOffice(plugin: Plugin, context: Context) {
  const { app } = plugin;
  const views = new Set<import('./view/PptxView').PptxView>();
  // Obsidian retries the window close after its quit tasks settle. Keep the
  // first beforeunload cancellable while a deck is still being written.
  plugin.registerDomEvent(window, 'beforeunload', event => {
    for (const view of views) {
      if (!view.hasUnsavedChanges) continue;
      event.preventDefault();
      event.returnValue = '';
      break;
    }
  });
  plugin.registerEvent(app.workspace.on('quit', tasks => {
    for (const view of views) tasks.add(() => view.closeDeck());
  }));
  plugin.register(() => {
    for (const view of views) void view.closeDeck();
  });
  plugin.registerView(type, leaf => {
    // Obsidian's view factory is synchronous. esbuild leaves this initializer lazy in main.js.
    const { PptxView } = require('./view/PptxView') as typeof import('./view/PptxView');
    const view = new PptxView(leaf);
    views.add(view);
    view.register(() => { void view.closeDeck().finally(() => views.delete(view)); });
    return view;
  });
  for (const extension of ['pptx','potx']) {
    try { plugin.registerExtensions([extension],type); }
    catch { new Notice('.'+extension+' 파일은 다른 플러그인이 열고 있어요. 기본 연결 설정을 확인하세요.'); }
  }

  async function create(template?: TFile) {
    try {
      const { createPresentation } = await import('./source/documents');
      const file = await createPresentation(app,template);
      await open(file.path,'',file);
    } catch {
      new Notice(template ? '템플릿을 복사할 수 없어요. 문서 보호와 권한을 확인하세요.' :
        '프레젠테이션을 만들지 못했어요. 폴더 권한을 확인하세요.');
    }
  }
  plugin.addCommand({id:'office-new',name:'새 프레젠테이션',callback:()=>void create()});
  plugin.addCommand({id:'office-template',name:'템플릿으로 새로 만들기',callback:async () => {
    const { listFiles } = await import('./source/documents');
    const templates = listFiles(app).filter(file=>file.extension.toLowerCase()==='potx');
    if (!templates.length) { new Notice('템플릿이 없어요. 볼트에 POTX 파일을 추가하세요.'); return; }
    new class extends FuzzySuggestModal<TFile> {
      getItems() { return templates; }
      getItemText(file:TFile) { return file.path; }
      onChooseItem(file:TFile) { void create(file); }
    }(app).open();
  }});

  async function open(target:string, source:string, created?:TFile) {
    const [path,ref] = target.split('#');
    const file = created ?? app.metadataCache.getFirstLinkpathDest(path,source);
    if (!file) { new Notice('프레젠테이션을 찾지 못했어요. 링크를 확인하세요.'); return; }
    const leaf = app.workspace.getLeaf('tab');
    try {
      await leaf.setViewState({type,active:true,state:{file:file.path}});
      await app.workspace.revealLeaf(leaf);
      if (ref && leaf.view.getViewType() === type) (leaf.view as import('./view/PptxView').PptxView).goToSlide(ref);
    } catch { new Notice('탭을 열 수 없어요. 문서 연결을 확인하세요.'); }
  }

  const active = new Map<HTMLElement,number>();
  let seq = 0;
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const button = entry.target as HTMLElement;
      if (!entry.isIntersecting) {
        active.delete(button);
        button.querySelector('canvas')?.remove();
        continue;
      }
      if (active.has(button)) continue;
      const id = ++seq;
      active.set(button,id);
      const [path,ref] = button.dataset.link!.split('#');
      const file = app.metadataCache.getFirstLinkpathDest(path,button.dataset.officeSource ?? '');
      if (!file) { button.title = '파일을 찾지 못했어요. 링크를 확인하세요.'; continue; }
      void import('./view/preview').then(({preview})=>preview(app,file,ref)).then(canvas=>{
        if (active.get(button) === id && button.isConnected) button.prepend(canvas);
      }).catch(()=>{
        if (active.get(button) === id) button.title = '미리 보기를 열 수 없어요. 문서 보호와 슬라이드 번호를 확인하세요.';
      });
    }
  });
  function observe(button: HTMLElement, source: string) {
    button.classList.add('mi-office-card');
    button.dataset.officeSource = source;
    observer.observe(button);
  }
  function release(button: HTMLElement) {
    observer.unobserve(button);
    active.delete(button);
    button.querySelector('canvas')?.remove();
  }
  plugin.register(()=>{ observer.disconnect(); for (const button of active.keys()) release(button); });

  context.mountOffice = (root,source,signal) => {
    root.addEventListener('click',event=>{
      const link = (event.target as Element).closest<HTMLElement>('[data-link]')?.dataset.link;
      if (!link || !presentation.test(link)) return;
      event.preventDefault();
      event.stopPropagation();
      void open(link,source);
    },{capture:true,signal});
    const visit = (node:Node, add:boolean) => {
      if (node.nodeType !== 1) return;
      const el = node as HTMLElement;
      const handle = (button:HTMLElement) => add ? observe(button,source) : release(button);
      if (el.matches('[data-office-embed]')) handle(el);
      el.querySelectorAll<HTMLElement>('[data-office-embed]').forEach(handle);
    };
    const mutations = new MutationObserver(records=>{
      for (const record of records) {
        record.removedNodes.forEach(node=>visit(node,false));
        record.addedNodes.forEach(node=>visit(node,true));
      }
    });
    mutations.observe(root,{subtree:true,childList:true});
    signal.addEventListener('abort',()=>{ mutations.disconnect(); visit(root,false); },{once:true});
  };

  function card(doc:Document,target:string,source:string) {
    const button = doc.createElement('button');
    button.type = 'button';
    button.dataset.link = target;
    button.textContent = target;
    button.title = '프레젠테이션 열기';
    button.addEventListener('click',event=>{
      event.preventDefault();
      event.stopPropagation();
      void open(target,source);
    });
    observe(button,source);
    return button;
  }
  plugin.registerMarkdownPostProcessor((el,ctx)=>{
    const embeds = [...el.querySelectorAll<HTMLElement>('.internal-embed[src]')];
    if (el.matches('.internal-embed[src]')) embeds.unshift(el);
    for (const span of embeds) {
      const target = span.getAttribute('src')!.split('|')[0];
      if (!presentation.test(target) || span.closest('.cm-editor')) continue;
      const button = card(el.ownerDocument,target,ctx.sourcePath);
      span.removeClass('internal-embed');
      span.replaceChildren(button);
      const child = new MarkdownRenderChild(span);
      ctx.addChild(child);
      child.register(()=>release(button));
    }
  });

  class SlideWidget extends WidgetType {
    constructor(readonly target:string,readonly source:string) { super(); }
    eq(other:SlideWidget) { return this.target === other.target && this.source === other.source; }
    toDOM(view:EditorView) { return card(view.dom.ownerDocument,this.target,this.source); }
    destroy(dom:HTMLElement) { release(dom); }
  }
  function widgets(view:EditorView) {
    const state = view.state;
    if (!state.field(editorLivePreviewField,false)) return Decoration.none;
    const source = state.field(editorInfoField,false)?.file?.path ?? '';
    const ranges = [];
    for (const {from,to} of view.visibleRanges) {
      const text = state.sliceDoc(from,to);
      for (const m of text.matchAll(/!\[\[([^[\]|\r\n]+?\.pptx(?:#(?:\d+|id=\d+))?)(?:\|[^\]\r\n]*)?\]\]/gi)) {
        const start = from + m.index!;
        const end = start + m[0].length;
        if (state.selection.ranges.some(sel=>sel.from <= end && sel.to >= start)) continue;
        ranges.push(Decoration.replace({widget:new SlideWidget(m[1],source)}).range(start,end));
      }
    }
    return Decoration.set(ranges,true);
  }
  plugin.registerEditorExtension(ViewPlugin.fromClass(class {
    decorations: ReturnType<typeof widgets>;
    // Live Preview replaces standalone embeds with native block widgets
    // before inline decorations run. Reuse the same card for those blocks.
    private readonly blocks = new Map<HTMLElement,HTMLButtonElement>();
    private readonly observer: MutationObserver;
    constructor(view:EditorView) {
      this.decorations = widgets(view);
      this.observer = new MutationObserver(records=>{
        if (!this.blocks.size && !this.decorations.size) return;
        for (const [block,button] of this.blocks) {
          if (!view.contentDOM.contains(block) || !block.contains(button) ||
              block.getAttribute('src')?.split('|')[0] !== button.dataset.link) {
            release(button);
            button.remove();
            this.blocks.delete(block);
          }
        }
        if (!view.state.field(editorLivePreviewField,false)) return;
        for (const record of records) for (const node of record.type === 'attributes' ? [record.target] : record.addedNodes) {
          if (node.nodeType!==1) continue;
          const el = node as HTMLElement;
          const selector = '.internal-embed.mod-generic[src]';
          const blocks = el.matches(selector) ? [el] : el.querySelectorAll<HTMLElement>(selector);
          for (const block of blocks) {
            const target = block.getAttribute('src')!.split('|')[0];
            if (!presentation.test(target) || this.blocks.has(block) || !view.contentDOM.contains(block)) continue;
            const source = view.state.field(editorInfoField,false)?.file?.path ?? '';
            const button = card(block.ownerDocument,target,source);
            block.append(button);
            this.blocks.set(block,button);
          }
        }
      });
      this.observer.observe(view.contentDOM,{childList:true,subtree:true,attributeFilter:['src']});
    }
    destroy() {
      this.observer.disconnect();
      for (const button of this.blocks.values()) { release(button); button.remove(); }
      this.blocks.clear();
    }
    update(change:ViewUpdate) {
      if (change.docChanged || change.viewportChanged || change.selectionSet || change.startState.field(editorLivePreviewField,false) !== change.state.field(editorLivePreviewField,false))
        this.decorations = widgets(change.view);
    }
  },{decorations:v=>v.decorations}));
}
