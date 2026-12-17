import type { evaluationApi } from '../../core/eval/evalData';
type Entry = {header?:string; label?:string; disabled?:string; keys?:string; checked?:boolean; items?:Entry[]; run?:()=>void};
export type Groups = (Entry|null)[][];
export interface BoardControls {flush():Promise<void>;close():void}
export function bindEvaluation(options:{
  host:HTMLElement;
  api:ReturnType<typeof evaluationApi>&{settings():{mos_mapping:string};putSetting(key:string,value:string):Promise<void>};
  store:{get<T>(key:string,fallback:T):T;set(key:string,value:unknown):void};
  registerContext:(root:HTMLElement,build:(arg:{target:Element})=>Groups|null)=>void;
  toast:(message:string,options?:{ms?:number;error?:boolean;action?:{label:string;run:()=>void}})=>void;
  exportBoard:(id:number)=>void;
  reloadFile:()=>void;
}):{
  openEvaluationWizard(options:{onCreated:(id:number)=>void}):Promise<void>;
  renderEvaluations(host:HTMLElement,options:{onAdd:()=>void;openBoard:(id:number)=>void}):Promise<void>;
  renderEvaluationPage(host:HTMLElement,page:{meta:{eval_id:number};ref:string;content:string},retry:()=>void):Promise<BoardControls|undefined>;
};
