export function parseAt(value:string|null):number|null;
export function waitHours(at:string|null, now:number):number|null;
export function warnLevel(hours:number|null, limit:number|null):number;
export function formatWait(hours:number|null):string;
export function formatThreshold(hours:number):string;
