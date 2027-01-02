import { dropCaret } from './givenCaret';
import { Scope, type App } from 'obsidian';
import type { Context } from '../contract';
import { journalPath } from '../core/journal/link';
import { holdLate, journalInput, pasteKey } from './lineEditor/journalInput';
import { isFindKey, searchKey } from './keys';
import { focusStart, keyBlocker, previewStart } from './newNoteFocus';
import { previewNote, resumeNote } from './LineEditor';
import { pushScope } from '../util/keyScope';

const waiting = new WeakMap<Document,{ref:string; opening:number; stop:()=>void; resume:()=>void}>();

/** Another page was asked for. What was typed for the last one stays in its box. */
export const stopOpening = (doc: Document) => waiting.get(doc)?.stop();
export const isOpening = (doc: Document) => waiting.has(doc);


/** Opening a note or a day takes a moment. Until it is on screen, what is typed or pasted waits for it
    in a field of its own, so that none of it goes into the page being left. */
export function openingInput(doc: Document, ctx: Context, kind: 'note' | 'day', ref: string, page: () => HTMLElement | undefined) {
  const before = waiting.get(doc);
  if (before?.ref === ref) {
    before.opening++;
    before.resume();
    return () => { before.opening--; };
  }
  before?.stop();
  const path = kind === 'day' ? journalPath(ref) : ctx.data.notes.get(ref)!.path;
  const app = (doc.defaultView as Window & { app?: App }).app;
  const origin = doc.activeElement as HTMLElement | null;
  const row = origin?.closest('[data-node]');
  const keys = new AbortController();
  let waited: HTMLTextAreaElement | undefined;
  let over = false, arrived = false, left = () => {}, give: ReturnType<typeof journalInput> | undefined, clip: DataTransfer | undefined;
  // A second click on the same row takes the keyboard to the row. What is typed next still belongs to the note.
  const request = { ref, opening: 1, stop, resume() {
    if (waited?.isConnected && !waited.readOnly && !doc.activeElement?.closest('input,textarea,select,.modal-container,dialog')) waited.focus({preventScroll:true});
  } };
  waiting.set(doc,request);
  function stop() {
    if (arrived && !over) give?.now();
    over = true;
    keys.abort();
    if (waiting.get(doc) === request) waiting.delete(doc);
    if (arrived || !waited?.value) return;
    holdLate(path,work);
  }
  function hold() {
    give = journalInput(doc.body,ctx,path);
    const field = waited = doc.activeElement as HTMLTextAreaElement;
    // Keep the whole clipboard, so a table or a picture is pasted into the note as usual.
    field.addEventListener('paste',event => {
      const data = event.clipboardData;
      if (!data || clip || field.value) return;
      clip = new DataTransfer();
      for (const type of data.types) if (type !== 'Files') clip.setData(type,data.getData(type));
      for (const file of data.files) clip.items.add(file);
    });
    doc.addEventListener('pointerdown',event => { if (arrived && event.target !== field) give?.now(); },{capture:true,signal:keys.signal});
    if (kind !== 'note' || !app) return;
    const scope = new Scope(app.scope);
    // Obsidian's own F2 and the page's keys come before any listener on the field.
    scope.register(null,null,event => command(event,field) ? false : undefined);
    const enter = () => pushScope(app,scope,doc), leave = () => app.keymap.popScope(scope);
    if (doc.activeElement === field) enter();
    field.addEventListener('focus',enter,{signal:keys.signal});
    field.addEventListener('blur',leave,{signal:keys.signal});
    keys.signal.addEventListener('abort',leave);
  }
  function resend(key: KeyboardEvent, field: HTMLTextAreaElement, composing = give?.composing()) {
    // Let the palette itself take focus. Forcing a blur and refocus here cuts off the syllable.
    if (composing && searchKey(key) === 'palette') {
      ctx.action('palette');
      return;
    }
    // After a text, Alt+1 and the like mean the line being written. The text goes in first, and then the key does its work there.
    if (arrived || composing || key.altKey && (field.value || clip)) {
      left = () => setTimeout(() => (doc.activeElement ?? doc.body).dispatchEvent(key));
      return;
    }
    field.blur();
    // The workspace takes over the keys a moment after the field lets go. Before that, Ctrl+K is Obsidian's own.
    queueMicrotask(() => {
      // Keys such as Alt+1 belong to the page, not to the tree it was opened from.
      page()?.querySelector<HTMLElement>('.mi-root')?.focus({preventScroll:true});
      const at = doc.activeElement ?? doc.body;
      at.dispatchEvent(key);
      if (doc.activeElement === at && field.isConnected) field.focus({preventScroll:true});
    });
  }
  /** A command key goes to the tree or the page as before. True when it was taken. */
  function command(event: KeyboardEvent, field: HTMLTextAreaElement) {
    const named = /^(?:Key|Digit)(.)$/.exec(event.code)?.[1].toLowerCase();
    if (event.target === field && (event.isComposing || event.keyCode === 229) && (event.ctrlKey || event.altKey || event.metaKey) &&
        !event.getModifierState('AltGraph') && named && (event.altKey || !/[acvxyzfh]/.test(named))) {
      // A composing key can have a code without a printable key name.
      resend(new KeyboardEvent('keydown',{key:named,code:event.code,ctrlKey:event.ctrlKey,altKey:event.altKey,metaKey:event.metaKey,
        shiftKey:event.shiftKey,bubbles:true,cancelable:true,composed:true}),field,true);
      return true;
    }
    if (event.target !== field || event.isComposing || event.keyCode === 229 || pasteKey(event) ||
        /^(Control|Shift|Alt|Meta|CapsLock|Process|Lang\d|HangulMode|HanjaMode|Escape)$/.test(event.key)) return false;
    const finds = isFindKey(event);
    if (arrived && !event.ctrlKey && !event.altKey && !event.metaKey) return false;
    if (event.ctrlKey || event.altKey || event.metaKey) {
      // Editing keys work in the field itself.
      if (!event.altKey && /^([acxyz]|Arrow.*|Home|End|Backspace|Delete|Insert)$/i.test(event.key) && (field.value || !/^[yz]$/i.test(event.key))) return false;
      if (finds && !arrived && (field.value || clip)) return true;
      if (!finds || arrived) {
        // Commands of the app, such as Ctrl+K, answer as they do when nothing has the keyboard. The field goes on waiting.
        resend(new KeyboardEvent('keydown',event),field);
        return true;
      }
    } else if (/^(F2|Tab)$/.test(event.key) && (!row || field.value || clip)) return true;
    // The first Space, Enter or arrow still belongs to the tree. Letters never do.
    else if (!row || field.value || clip || event.key.length === 1 && event.key !== ' ') return false;
    stop();
    void give!();
    give = undefined;
    const target = row && !finds && origin!.isConnected ? origin! : page()?.querySelector<HTMLElement>('.mi-root');
    target?.focus({preventScroll:true});
    target?.dispatchEvent(new KeyboardEvent('keydown',event));
    return true;
  }
  function find() {
    const target = page()?.querySelector<HTMLElement>(kind === 'day' ? '.jr-days:not(.mi-ghost) .jr-day[data-day="' + ref + '"]:has(.le)' :
      '.mi-note[data-note-id="' + CSS.escape(ref) + '"][data-ready] [data-editor-host]');
    // An inert editor is about to be replaced, even if it shows the note that was asked for last.
    return target?.getClientRects().length && !target.inert ? target : undefined;
  }
  function deliver(target: HTMLElement, text: string) {
    if (kind === 'day') return !text || focusStart(target,text);
    target.closest<HTMLElement>('.mi-root')!.focus({preventScroll:true});
    if (!text && !clip) return true;
    const now = ctx.data.notes.get(ref)?.path ?? path;
    if (!resumeNote(target,now) || !target.contains(doc.activeElement)) return false;
    dropCaret(target.closest<HTMLElement>('.mi-note')!);
    const pasted = clip?.getData('text/plain').replace(/\r\n?/g,'\n') ?? '';
    if (clip && text.startsWith(pasted)) {
      doc.activeElement!.dispatchEvent(new ClipboardEvent('paste',{clipboardData:clip,bubbles:true,cancelable:true}));
      text = text.slice(pasted.length);
    }
    return !text || resumeNote(target,now,text);
  }
  if (kind === 'note') hold();
  else {
    if (origin?.closest('.le')) origin.blur();
    doc.defaultView!.addEventListener('keydown',event => {
      const target = event.target as HTMLElement;
      if (give || event.defaultPrevented || event.isComposing || target !== doc.body && !target.matches('[data-date],.mi-root:not(textarea)') || doc.querySelector(keyBlocker)) return;
      if (pasteKey(event) || event.keyCode === 229 || !event.ctrlKey && !event.altKey && !event.metaKey && event.key.length === 1 && event.key !== ' ') hold();
    },{capture:true,signal:keys.signal});
  }
  const work = (async () => {
    let target: HTMLElement | undefined;
    // A dialog opened meanwhile, such as Ctrl+K, keeps the keyboard until it closes.
    const busy = () => give && !!doc.activeElement?.closest('.modal-container,dialog[open]');
    for (const until = Date.now() + 30000; !over && (busy() || !(target = find()) && Date.now() < until);) {
      // Going back can show another note without asking for it here.
      if (!request.opening && page()?.querySelector('.mi-note[data-ready]:not([data-note-id="' + CSS.escape(ref) + '"])')) break;
      await new Promise(resolve => setTimeout(resolve,16));
    }
    const ready = !over && target;
    arrived = !!ready;
    if (!ready) stop();
    // A closed dialog leaves the keyboard with a page or with the new text, not with the field.
    if (ready && !give?.composing() && (doc.activeElement === doc.body || doc.activeElement?.matches('.mi-root:not(textarea)') ||
        ready.contains(doc.activeElement))) waited?.focus({preventScroll:true});
    let taken = !clip;
    if (ready) {
      const current = () => !over && find() === ready;
      await give?.(text => taken = current() && deliver(ready,text),node=>{
        if (!current()) return;
        return kind === 'day' ? previewStart(ready,node) : previewNote(ready,ctx.data.notes.get(ref)?.path ?? path,node);
      },keys.signal);
    } else await give?.();
    if (ready && !over && taken) left();
    stop();
    if (!taken && clip && !clip.getData('text/plain')) ctx.notify('노트가 열리기 전에 위치가 바뀌었어요. 다시 붙여 넣으세요.');
    if (!ready && doc.activeElement === doc.body && origin?.isConnected) origin.focus({preventScroll:true});
  })();
  /** False when nothing was opened. */
  return (opened: boolean) => { if (!--request.opening && !opened) stop(); };
}
