type Session = { flushStorageData():void };
type Remote = { getCurrentWebContents():{ session:Session } };
let timer:ReturnType<typeof setTimeout> | undefined;

/** Chromium writes localStorage to disk up to a minute late, and a crash loses that minute of drafts. */
export function flushLocalSoon() {
  timer ??= setTimeout(()=>{
    timer = undefined;
    try {
      const load = (globalThis as {require?:(name:string)=>{remote?:Remote}}).require;
      load?.('electron').remote?.getCurrentWebContents().session.flushStorageData();
    } catch (error) { console.warn('MI Planner could not flush drafts to disk.',error); }
  },500);
}
