import { navigateHistory } from '../ui/shortcutHelp';
import { routePaletteKey } from '../editor/keys';
import { miNotice } from '../ui/notice';
import { editorInfoField, editorLivePreviewField, FuzzySuggestModal, MarkdownRenderChild,
  type Plugin, type TFile } from 'obsidian';
import { Decoration, ViewPlugin, WidgetType, type EditorView, type ViewUpdate } from '@codemirror/view';
import type { Context } from '../contract';
import { standalonePresentation } from '../core/markdown/lines';
import { BrokenDocument, ProtectedDocument, UnknownDocument } from './source';

const type = 'mi-office-pptx';
const presentation = /\.p[op]tx(?:#(?:\d+|id=\d+))?$/i;
const slideLink = /!?\[\[([^[\]|\r\n]+?\.pptx(?:#(?:\d+|id=\d+))?)(?:\|[^\]\r\n]*)?\]\]/gi;

// Reading view can combine soft line breaks in one paragraph, and an alias
// can be identical to the file name. Prefer the original Markdown when available.
function readingSlides(el: HTMLElement, ctx: import('obsidian').MarkdownPostProcessorContext) {
  const links = [...el.querySelectorAll<HTMLElement>('a.internal-link[data-href]')].filter(link =>
    /\.pptx(?:#(?:\d+|id=\d+))?$/i.test(link.dataset.href!) && !link.closest('.cm-editor,pre,code'));
  if (!links.length) return [];
  const section = ctx.getSectionInfo(el);
  if (section) {
    const lines = section.text.split(/\r\n?|\n/);
    const source = lines.length > section.lineEnd ? lines.slice(section.lineStart,section.lineEnd+1) : lines;
    const matches = source.flatMap(line => [...line.matchAll(slideLink)]
      .filter(m => !m[0].startsWith('!')).map(m => ({target:m[1], card:standalonePresentation(line) === m[1]})));
    if (matches.length === links.length && matches.every((m,i) => m.target === links[i].dataset.href))
      return links.filter((_,i) => matches[i].card);
  }
  return links.filter(link => {
    const target = link.dataset.href!;
    const label = link.textContent?.trim();
    if (!label || ![target,target.split('/').pop(),target.split('#')[0],target.split('#')[0].split('/').pop()].includes(label) ||
        link.closest('h1,h2,h3,h4,h5,h6,table,strong,em,del,mark')) return false;
    for (const side of ['previousSibling','nextSibling'] as const) {
      for (let node = link[side]; node; node = node[side]) {
        if (node.nodeName === 'BR' || node.nodeName === 'UL' || node.nodeName === 'OL') break;
        if (node.nodeType === 1 && (node as Element).matches('.list-bullet,.list-collapse-indicator,input[type=checkbox]')) continue;
        if (node.nodeType !== 3) return false;
        const parts = (node.textContent ?? '').split('\n');
        if (parts[side === 'previousSibling' ? parts.length - 1 : 0].trim()) return false;
        if (parts.length > 1) break;
      }
    }
    return true;
  });
}

export function installOffice(plugin: Plugin, context: Context) {
  const { app } = plugin;
  const views = new Set<import('./view/PptxView').PptxView>();
  // Obsidian retries the window close after its quit tasks settle. Keep the
  // first beforeunload cancellable while a deck is still being written.
  plugin.registerDomEvent(window, 'beforeunload', event => {
    for (const view of views) {
      const state = view.saveStatus?.state;
      if (state !== 'pending' && state !== 'saving') continue;
      event.preventDefault();
      event.returnValue = '';
      break;
    }
  });
  plugin.registerEvent(app.workspace.on('quit', tasks => {
    // shortcut: Obsidian destroys the window 3 s after this, so a deck with no writable place left is lost.
    for (const view of views) tasks.add(() => view.closeDeck().catch(() => { /* The view reports the failed save. */ }));
  }));
  plugin.register(() => {
    for (const view of views) void view.closeDeck().catch(() => { /* The view reports the failed save. */ });
  });
  plugin.registerView(type, leaf => {
    // Obsidian's view factory is synchronous. esbuild leaves this initializer lazy in main.js.
    const { PptxView } = require('./view/PptxView') as typeof import('./view/PptxView');
    const view = new PptxView(leaf,event => navigateHistory(app,event) ||
      ((event.code==='KeyK' || event.key.toLowerCase()==='k') && routePaletteKey(event,context)));
    views.add(view);
    view.register(() => {
      void view.closeDeck().then(() => {
        if (!view.saveStatus) views.delete(view);
      }, () => { /* Retain for quit retry. */ });
    });
    return view;
  });
  for (const extension of ['pptx','potx']) {
    try { plugin.registerExtensions([extension],type); }
    catch { miNotice('.'+extension+' 파일은 다른 플러그인이 열고 있어요. 기본 연결 설정을 확인하세요.'); }
  }

  async function create(folder:string, title?:string, templatePath?:string) {
    const template = templatePath ? app.vault.getFileByPath(templatePath) : null;
    if (templatePath && !template) throw Error('템플릿이 이동했어요. 다시 선택하세요.');
    try {
      const { createPresentation } = await import('./source/documents');
      const file = await createPresentation(app,template ?? undefined,{folder,title});
      await open(file.path,'',file);
      return file.path;
    } catch (error) {
      if (error instanceof Error && error.message.includes('같은 이름')) throw error;
      console.error('MI Planner could not create a presentation.',error);
      throw Error(template ? '템플릿을 복사할 수 없어요. 문서 보호와 권한을 확인하세요.' :
        '프레젠테이션을 만들지 못했어요. 폴더 권한을 확인하세요.');
    }
  }
  context.office = {
    create,
    async open(path) {
      const file = app.vault.getFileByPath(path);
      if (!file) { context.notify('파일이 이동했어요. 트리에서 다시 선택하세요.'); return; }
      await open(path,'',file);
    },
    async flush(path) {
      for (const view of views) {
        const file = view.file?.path;
        if (file && (file === path || file.startsWith(path+'/')) && !await view.flushForMove()) {
          throw Error('PPT를 저장하지 못했어요. 원본과 권한을 확인한 뒤 다시 시도하세요.');
        }
      }
    },
  };
  async function prompt(template?:TFile) {
    if (context.officeEnabled === false) { context.notify('프레젠테이션 편집기를 켠 뒤 다시 시도하세요.'); return; }
    try {
      const { showPresentationPage } = await import('../views/pageDialog');
      if (showPresentationPage(context,template)) return;
      const folder = app.workspace.getActiveFile()?.parent ?? app.fileManager.getNewFileParent('');
      const path = await create(folder.path,undefined,template?.path);
      context.notify(path+'에 만들었어요.');
    } catch (error) {
      context.notify(error instanceof Error ? error.message : 'PPT를 만들지 못했어요. 위치를 확인하세요.');
    }
  }
  plugin.addCommand({id:'office-new',name:'새 프레젠테이션',callback:()=>void prompt()}).name = 'MI: 새 프레젠테이션';
  plugin.addCommand({id:'office-template',name:'템플릿으로 새로 만들기',callback:async () => {
    const { listFiles } = await import('./source/documents');
    const templates = listFiles(app).filter(file=>file.extension.toLowerCase()==='potx');
    if (!templates.length) { miNotice('템플릿이 없어요. 볼트에 POTX 파일을 추가하세요.'); return; }
    new class extends FuzzySuggestModal<TFile> {
      getItems() { return templates; }
      getItemText(file:TFile) { return file.path; }
      onChooseItem(file:TFile) { void prompt(file); }
    }(app).open();
  }}).name = 'MI: 템플릿으로 새로 만들기';

  async function open(target:string, source:string, created?:TFile) {
    const [path,ref] = target.split('#');
    const file = created ?? app.metadataCache.getFirstLinkpathDest(path,source);
    if (!file) { miNotice('프레젠테이션을 찾지 못했어요. 링크를 확인하세요.'); return; }
    const existing = app.workspace.getLeavesOfType(type).find(leaf => leaf.getViewState().state?.file === file.path);
    const leaf = existing ?? app.workspace.getLeaf('tab');
    try {
      if (!existing) await leaf.setViewState({type,active:true,state:{file:file.path}});
      await app.workspace.revealLeaf(leaf);
      if (existing) app.workspace.setActiveLeaf(leaf,{focus:true});
      if (ref && leaf.view.getViewType() === type) (leaf.view as import('./view/PptxView').PptxView).goToSlide(ref);
    } catch { miNotice('탭을 열 수 없어요. 문서 연결을 확인하세요.'); }
  }

  const active = new Map<HTMLElement,number>();
  let seq = 0;
  function unavailable(button:HTMLElement, reason:string) {
    const name = button.dataset.link!.split('#')[0].split('/').pop()!;
    // Generated text keeps the contenteditable caret offsets equal to the wiki label.
    button.dataset.officeError = button.textContent?.includes(name) ? reason : name + ' · ' + reason;
    button.title = name + ' · ' + reason + ' · 프레젠테이션 열기';
    button.setAttribute('aria-label',button.title);
  }
  async function render(button:HTMLElement,id:number) {
    const current = () => active.get(button) === id && button.isConnected;
    if (!current()) return;
    const [path,ref] = button.dataset.link!.split('#');
    try {
      const file = app.metadataCache.getFirstLinkpathDest(path,button.dataset.officeSource ?? '');
      if (!file) { unavailable(button,'파일이 없어요. 링크를 확인하세요.'); return; }
      const {preview} = await import('./view/preview');
      if (!current()) return;
      const canvas = await preview(app,file,ref);
      if (!current()) return;
      delete button.dataset.officeError;
      button.removeAttribute('aria-label');
      button.title = '프레젠테이션 열기';
      button.style.setProperty('--mi-slide-ratio',canvas.width + '/' + canvas.height);
      button.prepend(canvas);
    } catch (error) {
      if (!current()) return;
      const reason = error instanceof BrokenDocument ? '파일이 깨졌어요. 손상되지 않은 원본을 다시 복사하세요.' :
        error instanceof UnknownDocument ? error.message : error instanceof ProtectedDocument ? '보호되었거나 읽을 수 없는 문서예요. 권한을 확인하세요.' :
        error instanceof Error && error.message.startsWith('ZIP ') ? '파일이 손상되었거나 지원하지 않는 형식이에요. 원본을 확인하세요.' :
        '슬라이드를 읽을 수 없어요. 파일과 슬라이드 번호를 확인하세요.';
      unavailable(button,reason);
    }
  }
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
      window.requestIdleCallback(() => void render(button,id),{timeout:400});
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
      if (!link || /^file:/i.test(link) || !presentation.test(link)) return;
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
    if (context.officeEnabled !== false) {
      for (const link of readingSlides(el,ctx)) {
        const button = card(el.ownerDocument,link.dataset.href!,ctx.sourcePath);
        link.replaceWith(button);
        const child = new MarkdownRenderChild(button);
        ctx.addChild(child);
        child.register(()=>release(button));
      }
    }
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
      for (const m of text.matchAll(slideLink)) {
        const start = from + m.index!;
        const end = start + m[0].length;
        if (!m[0].startsWith('!') && (context.officeEnabled === false ||
            standalonePresentation(state.doc.lineAt(start).text) !== m[1])) continue;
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
