type Session = { flushStorageData():void };
type Remote = { getCurrentWebContents():{ session:Session } };
let timer:ReturnType<typeof setTimeout> | undefined;
let again = false;

function flush() {
  try {
    const load = (globalThis as {require?:(name:string)=>{remote?:Remote}}).require;
    load?.('electron').remote?.getCurrentWebContents().session.flushStorageData();
  } catch (error) { console.warn('MI Planner could not flush drafts to disk.',error); }
}

/** Chromium writes localStorage to disk up to a minute late, and a crash loses that minute of drafts.
 * The first letters go out at once. That flush can overtake the write itself, so each write gets a later one too. */
export function flushLocalSoon() {
  if (timer !== undefined) { again = true; return; }
  const turn = () => {
    flush();
    timer = again ? setTimeout(turn,500) : undefined;
    again = false;
  };
  timer = setTimeout(turn,500);
  setTimeout(flush,0);
}
