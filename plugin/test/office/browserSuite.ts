// Run the DOM cases in Chromium, reporting all failures to node:test.
const cases: { name:string; run:()=>Promise<void> }[] = [];
let suite = '';
let cleanup: (()=>void) | undefined;
export function afterEach(fn?:()=>void) { cleanup = fn; }
let setup: (()=>void) | undefined;
export function beforeEach(fn?: ()=>void) { setup = fn; }
export function describe(name:string, fn:()=>void) {
  const previous = suite;
  suite = name;
  fn();
  suite = previous;
}
export function it(name:string, fn:()=>void) {
  const before = setup, after = cleanup;
  cases.push({name:suite+' / '+name, run:async()=>{ before?.(); try { await fn(); } finally { after?.(); } }});
}
function ok(value:unknown, message='조건 불일치') { if (!value) throw Error(message); }
export const assert = {
  ok,
  equal(a:unknown,b:unknown,msg?:string) { ok(Object.is(a,b),msg ?? String(a)+' != '+String(b)); },
  notEqual(a:unknown,b:unknown,msg?:string) { ok(!Object.is(a,b),msg); },
  deepEqual(a:unknown,b:unknown,msg?:string) {
    const keys = (x:unknown) => x && typeof x === 'object' ? Object.keys(x).sort() : [];
    const same = (a:unknown,b:unknown):boolean => Object.is(a,b) ||
      (!!a && !!b && typeof a==='object' && typeof b==='object' && Array.isArray(a)===Array.isArray(b) &&
       JSON.stringify(keys(a))===JSON.stringify(keys(b)) && keys(a).every(k=>same(a[k],b[k])));
    ok(same(a,b),msg ?? JSON.stringify(a)+' != '+JSON.stringify(b));
  },
  match(a:string,re:RegExp) { ok(re.test(a),a); },
  doesNotMatch(a:string,re:RegExp) { ok(!re.test(a),a); },
  async rejects(work:Promise<unknown>, re:RegExp) {
    try { await work; } catch (error) { ok(re.test(String(error)),String(error)); return; }
    throw Error('예외가 발생하지 않음');
  },
  throws(fn:()=>void,re?:RegExp) {
    try { fn(); } catch (error) { if (re) ok(re.test(String(error))); return; }
    throw Error('예외가 발생하지 않음');
  },
};
export async function runTests() {
  Object.defineProperty(Element.prototype,"requestFullscreen",{configurable:true,value:undefined,writable:true});
  const errors:string[] = [];
  for (const c of cases) {
    try { await c.run(); } catch (error) { errors.push(c.name+' '+String(error)); }
  }
  return { count:cases.length,errors };
}
