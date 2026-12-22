import { accents, escapeXml, fences, functions, mathNS, operators, reverse, symbols } from './symbols';
export { latexToOmml, LatexError } from './latex';

const symbolNames = reverse(symbols);
const operatorNames = reverse(operators);
const accentNames = reverse(accents);
const environments = reverse(fences);

function normalize(text: string): string {
  return text.replace(/[\u{1d400}-\u{1d7ff}ℎ]/gu, ch => ch.normalize('NFKC'));
}

function literal(text: string): string {
  return text.replace(/[\\{}]/g, '\\$&');
}

function latexChar(c: string): string {
  const name = symbolNames.get(c);
  if (name) return '\\' + name + ' ';
  if (c === '\\') return '\\backslash ';
  if (c === '^') return '\\text{^}';
  if ('{}%#&_$ '.includes(c)) return '\\' + c;
  return c;
}

function bold(c: string): string {
  for (const [first, last, offset] of [['A', 'Z', '𝐀'], ['a', 'z', '𝐚'], ['0', '9', '𝟎'], ['Α', 'Ω', '𝚨'], ['α', 'ω', '𝛂']]) {
    if (c >= first && c <= last) return String.fromCodePoint(offset.codePointAt(0)! + c.charCodeAt(0) - first.charCodeAt(0));
  }
  return c;
}

function token(c: string, style = ''): string {
  const name = /\p{L}/u.test(c) ? 'mi' : /\p{N}/u.test(c) ? 'mn' : 'mo';
  const attr = style === 'p' ? ' mathvariant="normal"' : '';
  const text = escapeXml(style === 'b' ? bold(c) : c);
  return '<' + name + attr + '>' + text + '</' + name + '>';
}

function child(el: Element, key: string): Element | undefined {
  return [...el.children].find(c => c.localName === key);
}

function value(el: Element | undefined, fallback = ''): string {
  return el?.getAttributeNS(mathNS, 'val') ?? el?.getAttribute('m:val') ?? el?.getAttribute('val') ?? fallback;
}

function enabled(el: Element | undefined): boolean {
  return !!el && !['0', 'off', 'false'].includes(value(el));
}

function group(s: string): string {
  return '{' + s + '}';
}

function row(s: string): string {
  return '<mrow>' + s + '</mrow>';
}

function scripts(base: string, sub: string | undefined, sup: string | undefined, under: boolean, ml: boolean): string {
  if (!ml) return base + (sub == null ? '' : '_' + group(sub)) + (sup == null ? '' : '^' + group(sup));
  if (sub == null && sup == null) return base;
  const name = 'm' + (sub == null ? '' : under ? 'under' : 'sub') + (sup == null ? '' : under ? 'over' : 'sup');
  return '<' + name + '>' + base + (sub == null ? '' : row(sub)) + (sup == null ? '' : row(sup)) + '</' + name + '>';
}

function run(el: Element, ml: boolean, fn: boolean): string {
  const text = normalize(el.textContent ?? '');
  const pr = [...el.children].find(c => c.localName === 'rPr' && (c.namespaceURI === mathNS || c.prefix === 'm'));
  const style = pr && value(child(pr, 'sty'));
  if (fn) return ml ? '<mi mathvariant="normal">' + escapeXml(text) + '</mi>'
    : functions.has(text) ? '\\' + text + ' ' : '\\operatorname' + group(literal(text));
  if (pr && enabled(child(pr, 'nor')))
    return (ml ? '<mtext>' + escapeXml(text) + '</mtext>' : '\\text' + group(literal(text)));
  if (ml) return [...text].map(c => token(c, style)).join('');
  const body = [...text].map(latexChar).join('');
  return (style === 'p' ? '\\mathrm' + group(body) : style === 'b' ? '\\mathbf' + group(body) : body);
}

// PowerPoint may split a linear expression into several DrawingML-formatted runs.
function linear(text: string, ml: boolean): string {
  const chars = [...normalize(text)];
  const out: string[] = [];
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    if ((c === '^' || c === '_') && out.length && /[\p{L}\p{N}]/u.test(chars[i + 1] ?? '')) {
      const arg = chars[++i];
      const tag = c === '^' ? 'msup' : 'msub';
      const base = out.pop()!;
      out.push(ml ? '<' + tag + '>' + base + token(arg) + '</' + tag + '>' : base + c + group(latexChar(arg)));
    } else out.push(ml ? token(c) : latexChar(c));
  }
  return out.join('');
}

function contents(el: Element, ml: boolean, fn = false): string {
  let result = '';
  let pending = '';
  let styled = '';
  let command = '';
  function flush() {
    if (pending) result += linear(pending, ml);
    if (command) result += command + group(styled);
    pending = styled = command = '';
  }
  for (const node of el.childNodes) {
    if (node.nodeType === 1) {
      const item = node as Element;
      if (!fn && item.localName === 'r') {
        const pr = [...item.children].find(c => c.localName === 'rPr' && c.namespaceURI === mathNS);
        const text = item.textContent ?? '';
        if (!pr && text !== '_') {
          if (command) flush();
          pending += text;
          continue;
        }
        const style = pr && value(child(pr, 'sty'));
        if (!ml && (style === 'p' || style === 'b')) {
          const next = style === 'p' ? '\\mathrm' : '\\mathbf';
          if (next !== command) flush();
          command = next;
          styled += [...normalize(text)].map(latexChar).join('');
          continue;
        }
      }
      flush();
      result += render(item, ml, fn);
    } else if ((node.nodeType === 3 || node.nodeType === 4) && node.textContent?.trim()) {
      flush();
      result += ml ? '<mtext>' + escapeXml(node.textContent) + '</mtext>' : literal(node.textContent);
    }
  }
  flush();
  return result;
}

function table(el: Element, ml: boolean, env: string): string {
  const aligned = el.localName === 'eqArr';
  const rows = [...el.children].filter(c => c.localName === (aligned ? 'e' : 'mr')).map(r => {
    const cells: string[] = [];
    if (aligned) {
      let cell = '';
      for (const item of r.children) {
        const pr = child(item, 'rPr');
        if (pr && enabled(child(pr, 'aln'))) {
          cells.push(cell);
          cell = '';
        }
        const text = item.localName === 'r' && child(item, 't');
        if (text && text.textContent?.includes('&') && !pr?.querySelector('nor')) {
          const parts = text.textContent.split('&');
          for (const [index, part] of parts.entries()) {
            if (index) { cells.push(cell); cell = ''; }
            if (!part) continue;
            const copy = item.cloneNode(true) as Element;
            child(copy, 't')!.textContent = part;
            cell += render(copy, ml);
          }
        } else cell += render(item, ml);
      }
      cells.push(cell);
    } else {
      for (const item of r.children) if (item.localName === 'e') cells.push(contents(item, ml));
    }
    if (ml && aligned) return '<mtr>' + cells.map((c, i) =>
      '<mtd style="text-align:' + (i % 2 ? 'left' : 'right') + '">' + c + '</mtd>').join('') + '</mtr>';
    return ml ? '<mtr><mtd>' + cells.join('</mtd><mtd>') + '</mtd></mtr>' : cells.join('&');
  });
  return ml ? '<mtable>' + rows.join('') + '</mtable>' : '\\begin' + group(env) + rows.join('\\\\') + '\\end' + group(env);
}

function render(el: Element, ml: boolean, fn = false): string {
  const key = el.localName;
  const props = child(el, key + 'Pr');
  const property = (name: string, fallback = '') => value(props && child(props, name), fallback);
  const part = (name: string, asFunction = false) => {
    const node = child(el, name);
    return node ? contents(node, ml, asFunction) : '';
  };
  const base = () => part('e', fn);
  switch (key) {
    case 'r': return run(el, ml, fn);
    case 't': return ml ? '<mtext>' + escapeXml(el.textContent ?? '') + '</mtext>' : literal(el.textContent ?? '');
    case 'f': return ml ? '<mfrac>' + row(part('num')) + row(part('den')) + '</mfrac>'
      : '\\frac' + group(part('num')) + group(part('den'));
    case 'rad': {
      const degree = props && enabled(child(props, 'degHide')) ? '' : part('deg');
      if (!ml) return '\\sqrt' + (degree ? '[' + degree + ']' : '') + group(base());
      return degree ? '<mroot>' + row(base()) + row(degree) + '</mroot>' : '<msqrt>' + base() + '</msqrt>';
    }
    case 'sPre': {
      const sub = part('sub'), sup = part('sup');
      if (ml) return '<mmultiscripts>' + row(base()) + '<mprescripts/>' + row(sub) + row(sup) + '</mmultiscripts>';
      return scripts('{}', sub || undefined, sup || undefined, false, false) + group(base());
    }
    case 'sSub': case 'sSup': case 'sSubSup': {
      const b = base();
      return scripts(ml ? row(b) : fn || [...b].length === 1 ? b : group(b),
        key === 'sSup' ? undefined : part('sub'), key === 'sSub' ? undefined : part('sup'), false, ml);
    }
    case 'nary': {
      const op = property('chr', '∫');
      const name = operatorNames.get(op);
      const normal = name ? !name.endsWith('int') : false;
      const under = property('limLoc', normal ? 'undOvr' : 'subSup') === 'undOvr';
      const limit = (k: string) => props && enabled(child(props, k + 'Hide')) ? undefined : part(k) || undefined;
      const head = ml ? '<mo largeop="true">' + escapeXml(op) + '</mo>'
        : (name ? '\\' + name : op) + (under === normal ? '' : under ? '\\limits' : '\\nolimits');
      return scripts(head, limit('sub'), limit('sup'), under, ml) + (ml ? row(base()) : group(base()));
    }
    case 'func': return part('fName', true) + (ml ? row(part('e')) : group(part('e')));
    case 'limLow': case 'limUpp': {
      const low = key === 'limLow';
      const isFunction = fn || functions.has(child(el, 'e')?.textContent ?? '');
      const b = part('e', isFunction);
      return scripts(ml ? row(b) : isFunction ? b : group(b), low ? part('lim') : undefined, low ? undefined : part('lim'), true, ml);
    }
    case 'acc': case 'bar': {
      const bottom = key === 'bar' && property('pos', 'bot') === 'bot';
      const mark = key === 'bar' ? (bottom ? '_' : '¯') : property('chr', '\u0302');
      const cmd = key === 'bar' ? (bottom ? 'underline' : 'overline') : accentNames.get(mark);
      if (!ml) return cmd ? '\\' + cmd + group(base()) : base() + literal(mark);
      const tag = bottom ? 'munder' : 'mover';
      return '<' + tag + '>' + row(base()) + '<mo stretchy="true">' + escapeXml(mark) + '</mo></' + tag + '>';
    }
    case 'm': return child(el, 'mr') ? table(el, ml, 'matrix') : contents(el, ml);
    case 'eqArr': return table(el, ml, 'aligned');
    case 'd': {
      const left = property('begChr', '('), right = property('endChr', ')');
      const args = [...el.children].filter(c => c.localName === 'e');
      const matrix = args.length === 1 && args[0].children.length === 1 && child(args[0], 'm');
      const env = environments.get(left + right);
      if (!ml && matrix && env) return table(matrix, false, env);
      const fence = (c: string) => ml ? (c ? '<mo stretchy="true">' + escapeXml(c) + '</mo>' : '') : latexChar(c || '.');
      const body = args.map(c => contents(c, ml)).join(fence(property('sepChr', '|')));
      return ml ? row(fence(left) + body + fence(right)) : '\\left' + fence(left) + body + '\\right' + fence(right);
    }
    default: return contents(el, ml, fn);
  }
}

export function ommlToLatex(omml: Element): string {
  return render(omml, false).trimEnd();
}

export function ommlToMathml(omml: Element): string {
  const display = omml.localName === 'oMathPara' || child(omml, 'oMathPara');
  return '<math xmlns="http://www.w3.org/1998/Math/MathML" display="' + (display ? 'block' : 'inline') + '">'
    + render(omml, true) + '</math>';
}
