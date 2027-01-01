import type { App, TFile } from 'obsidian';

interface Cache {
  linkResolver?():void;
  checkCleanCache?():void;
  linkResolverQueue?:{ items:{ length:number; offset:number; get():TFile[] }; runnable:{ isRunning():boolean }; addList(files:TFile[]):void } | null;
}

/** Obsidian rests between links on a timer of the active window. When that window closes, the queue never
 * goes on, and every rename and move waits for it until a restart. Two looks without progress start it again. */
export function linkQueueWatch(app:App):()=>void {
  const cache = app.metadataCache as unknown as Cache;
  let seen:unknown, left = -1, still = 0;
  return ()=>{
    const queue = cache.linkResolverQueue;
    if (!queue?.runnable?.isRunning?.() || !cache.linkResolver) { left = -1; still = 0; return; }
    const length = queue.items.length;
    still = queue === seen && length === left ? still + 1 : 0;
    seen = queue;
    left = length;
    if (still < 2) return;
    still = 0;
    const waiting = queue.items.get?.().slice(queue.items.offset);
    if (!waiting || waiting.length !== length) return;
    // Deleting a note leaves an empty place in the list.
    const rest = waiting.filter(Boolean);
    console.warn('MI Planner started the stopped link queue again.',length);
    cache.linkResolver();
    if (rest.length) cache.linkResolverQueue!.addList(rest);
    else cache.checkCleanCache?.();
  };
}
