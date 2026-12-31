import type { Big } from './engine';

export const IDLE=5*60_000;
export type Period='manual'|'daily'|'weekly'|'monthly';
export function defaults(id:string,folder:string) {
  return {id,folder,root:'',enabled:false,period:'daily' as Period,months:3,archive:0,big:'latest' as Big,
    checked:0,started:0,count:0,size:0,bigCount:0,bigBytes:0,links:false,skipped:[] as string[]};
}
export type Preferences=ReturnType<typeof defaults>;

export function shiftMonths(ms:number,months:number) {
  const date=new Date(ms),day=date.getDate();
  date.setDate(1);
  date.setMonth(date.getMonth()+months);
  date.setDate(Math.min(day,new Date(date.getFullYear(),date.getMonth()+1,0).getDate()));
  return date.getTime();
}
export function due(period:Period,last:number,now:number,cycles=1) {
  if(period==='manual') return false;
  if(!last) return true;
  if(period==='monthly') return now>=shiftMonths(last,cycles);
  const next=new Date(last);
  next.setDate(next.getDate()+(period==='daily'?1:7)*cycles);
  return now>=next.getTime();
}

export class Stopped extends Error {}
type Work=()=>Promise<void>;
export class Scheduler {
  private lastInput:number;
  private cancelled=false;
  private resume?:()=>void;
  running=false;
  constructor(private settings:()=>Preferences,private now:()=>number,private lock:(work:Work)=>Promise<void>,
    private flush:Work,private backup:(step:Work)=>Promise<void>) {this.lastInput=now()}
  input(){this.lastInput=this.now()}
  idle(){return this.now()-this.lastInput>=IDLE}
  wake(){this.resume?.()}
  stop(){this.cancelled=true;this.wake()}
  async tick(manual=false) {
    const prefs=this.settings();
    if(!prefs.enabled || this.running || (!manual && (!this.idle()||!due(prefs.period,prefs.checked,this.now())))) return;
    this.running=true;
    this.cancelled=false;
    const step=async()=>{
      while(!this.cancelled && !manual && !this.idle()) {
        await new Promise<void>(done=>{
          const timer=setTimeout(()=>this.wake(),Math.max(1,IDLE-(this.now()-this.lastInput)));
          this.resume=()=>{clearTimeout(timer);this.resume=undefined;done()};
        });
      }
      if(this.cancelled || !this.settings().enabled) throw new Stopped();
    };
    try {
      await this.lock(async()=>{
        await step();await this.flush();await step();await this.backup(step);
      });
    } catch(error) {
      if(!(error instanceof Stopped)) throw error;
    } finally {this.running=false}
  }
}
