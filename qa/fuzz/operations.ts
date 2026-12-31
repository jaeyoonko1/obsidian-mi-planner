import { visits } from './visits';
export { hazards, visits } from './visits';
export const screens = ['plain','columns','table','excel','code','picture','ppt','quote','callout','fold',
  'day','week','month','issues','detail','kanban','tree','class','free','plan','finder','split',
  'outsideNote','outsidePlan','outsideIssue','outsideState','panes','popout','linked',
  'noteTree','tasks','evaluation','recent','icon'] as const;
export type Screen = typeof screens[number] | 'crash';
export type Operation = { screen: Screen; op: string; target: string; keys: string; size: number; wait: number };

export function step(screen: Screen, op: string, keys = '-', target = 'first', size = 1, wait = 0): Operation {
  return { screen, op, keys, target, size, wait };
}

const motion = ['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End','Shift+ArrowLeft','Shift+End'];
const editing = ['Enter','Backspace','Delete','Tab','Shift+Tab','Escape','Control+z','Control+Shift+z',
  'Control+s','Control+b','Control+i','Control+Home','Control+End','Control+f','Control+;','Control+Shift+;'];
const text = ['letter','letter','korean','compose','paste','burst'];
const pointer = ['click','click','double','drag','menu'];
const boards = ['issues','tree','class','free','kanban','tasks'];

export function generate(seed: number, steps: number, pool: readonly Screen[] = screens): Operation[] {
  if (!pool.length) throw new Error('At least one screen required');
  let state = seed >>> 0;
  const next = (n: number) => {
    state = (Math.imul(1664525,state) + 1013904223) >>> 0;
    return Math.floor(state / 4294967296 * n);
  };
  const pick = <T>(items: readonly T[]) => items[next(items.length)];
  let screen = pick(pool), left = 0;
  return Array.from({length:steps}, () => {
    if (left-- <= 0) {
      screen = pick(pool);
      if (screen in visits) {
        const op=pick<string>(visits[screen as keyof typeof visits]);
        const size=op==='kill'?next(3001):op==='lock'?200+next(2801):1+next(4);
        return step(screen,op,screen==='icon'||screen==='outsideState'?pick(['teal','violet','orange','lime']):op,pick(['first','last']),size);
      }
      left = 23 + next(24);
      return step(screen,'open');
    }
    const choices = [...motion,...pointer,'Escape','Tab','Shift+Tab','Control+z'];
    if (boards.includes(screen)) choices.push('hover','ArrowDown','ArrowUp','Control+Shift+z');
    else if (screen === 'plan') choices.push('planEdit','planUndo','planUndo','Control+y');
    else if (screen === 'finder') choices.push('letter','korean','Backspace','paste');
    else {
      choices.push(...text,...editing);
      if (screen === 'picture') choices.push('convert','convert','convert');
      if (screen === 'plain') choices.push('roundtrip','tab','close','reload','outside','rename','move','delete','toast','composeSwitch');
      if (screen === 'day' || screen === 'week') choices.push('composeSwitch','Alt+2','Alt+1');
      if (screen === 'split') choices.push('splitEdit','splitEdit');
    }
    const action = pick(choices);
    // Destructive outside changes end a visit. A later visit gets a fresh editor.
    if (['delete','move','rename','outside','reload','close','composeSwitch'].includes(action)) left=0;
    const size = next(4)+1;
    const keys = text.includes(action) ? (action === 'korean' || action === 'compose' ? '한' : pick(['x','q','v'])).repeat(size)
      : ({convert:'![[F84.png]] Delete',planEdit:'F84 Enter',planUndo:'F84 Enter Ctrl+Z today Plan Ctrl+Z',
          roundtrip:'type undo redo',close:'Control+w',tab:'Control+t',composeSwitch:'한 switch',
          splitEdit:'End Enter Delete',toast:'Control+b undo'} as Record<string,string>)[action];
    return step(screen,keys || pointer.includes(action) || ['hover','reload','rename','delete','outside','move'].includes(action)
      ? action : 'key',keys ?? action,pick(['first','last']),size,pick([0,0,0,0,8,16,30]));
  });
}
