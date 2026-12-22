import { accents, aliases, drawingNS, escapeXml, fences, functions, mathNS, operators, symbols } from './symbols';

export class LatexError extends Error {
  constructor(public readonly position: number, message: string) {
    super(message);
    this.name = 'LatexError';
  }
}

function tag(name: string, body: string): string {
  return '<m:' + name + '>' + body + '</m:' + name + '>';
}

function prop(name: string, value: string): string {
  return '<m:' + name + ' m:val="' + escapeXml(value) + '"/>';
}

function run(text: string, style = ''): string {
  const properties = style === 'text' ? '<m:nor/>' : style ? prop('sty', style) : '';
  return tag('r', (properties ? tag('rPr', properties) : '')
    + '<a:rPr i="' + (style ? '0' : '1') + '"' + (style === 'b' ? ' b="1"' : '')
    + '><a:latin typeface="Cambria Math"/></a:rPr>' + tag('t', escapeXml(text)));
}

function delimiter(left: string, right: string, body: string): string {
  return tag('d', tag('dPr', prop('begChr', left) + prop('endChr', right) + prop('grow', '1')) + tag('e', body));
}

type Scripts = { sub?: string; sup?: string };

function scripted(base: string, { sub, sup }: Scripts): string {
  if (sub === undefined && sup === undefined) return base;
  const suffix = (sub === undefined ? '' : tag('sub', sub)) + (sup === undefined ? '' : tag('sup', sup));
  return tag(sub === undefined ? 'sSup' : sup === undefined ? 'sSub' : 'sSubSup', tag('e', base) + suffix);
}

class Parser {
  private i = 0;
  private depth = 0;
  private style = '';
  constructor(private readonly s: string) {}

  private fail(reason: string, at = this.i): never {
    throw new LatexError(at, reason + ' 수식을 확인하세요.');
  }

  private peek(): string {
    while (/\s/.test(this.s.charAt(this.i))) this.i++;
    return this.s.charAt(this.i);
  }

  private take(): string {
    const point = this.s.codePointAt(this.i);
    if (point === undefined) this.fail('수식이 끝났습니다.');
    const c = String.fromCodePoint(point);
    this.i += c.length;
    return c;
  }

  private command(): string {
    this.i++;
    const start = this.i;
    while (/[a-zA-Z]/.test(this.s.charAt(this.i))) this.i++;
    return this.s.slice(start, this.i) || this.take();
  }

  private matches(cmd: string): boolean {
    this.peek();
    return this.s.startsWith('\\' + cmd, this.i) && !/[a-zA-Z]/.test(this.s.charAt(this.i + cmd.length + 1));
  }

  private raw(): string {
    if (this.peek() !== '{') this.fail('중괄호가 필요합니다.');
    this.i++;
    let value = '';
    let level = 1;
    while (level) {
      const c = this.take();
      if (c === '\\') value += this.take();
      else {
        if (c === '{') level++;
        if (c === '}') level--;
        if (level) value += c;
      }
    }
    return value;
  }

  sequence(stop = '', table = false): string {
    let xml = '';
    while (true) {
      const c = this.peek();
      if (table && (c === '&' || this.s.startsWith('\\\\', this.i) || this.matches('end'))) return xml;
      if (stop === 'right' ? this.matches('right') : c === stop) {
        this.i += stop === 'right' ? 6 : stop.length;
        return xml;
      }
      if (!c) this.fail('닫는 기호가 없습니다.');
      xml += this.atom(true);
    }
  }

  private scripts(): Scripts {
    const result: Scripts = {};
    while (this.peek() === '_' || this.peek() === '^') {
      const key = this.take() === '_' ? 'sub' : 'sup';
      if (result[key] !== undefined) this.fail('첨자가 중복됩니다.', this.i - 1);
      result[key] = this.atom(false);
    }
    return result;
  }

  private operand(): string {
    const c = this.peek();
    return !c || '}])&=+-,'.includes(c) || this.matches('right') || this.matches('end')
      || this.s.startsWith('\\\\', this.i) ? '' : this.atom(true);
  }

  private atom(withScripts: boolean): string {
    if (++this.depth > 128) this.fail('수식 중첩이 너무 깊습니다.');
    const c = this.peek();
    const start = this.i;
    if (!c || '}&_^'.includes(c)) this.fail('수식 항이 필요합니다.');
    let base: string;
    if (c === '{') {
      this.i++;
      base = this.sequence('}');
    } else if (c === '\\') {
      const cmd = this.command();
      base = this.control(aliases.get(cmd) ?? cmd, start);
    } else base = run(this.take(), this.style);
    if (withScripts) {
      const scripts = this.scripts();
      if (!base && (scripts.sub !== undefined || scripts.sup !== undefined)) {
        const next = this.atom(false);
        base = tag('sPre', tag('sub', scripts.sub ?? '') + tag('sup', scripts.sup ?? '') + tag('e', next));
        base = scripted(base, this.scripts());
      } else base = scripted(base, scripts);
    }
    this.depth--;
    return base;
  }

  private fence(): string {
    if (this.peek() === '\\') {
      const name = this.command();
      const key = aliases.get(name) ?? name;
      if (['{', '}', '|'].includes(key)) return key;
      if (symbols.has(key)) return symbols.get(key)!;
    } else {
      const c = this.take();
      if (c === '.') return '';
      if ('()[]|⟨⟩‖⌊⌋⌈⌉'.includes(c)) return c;
    }
    this.fail('괄호 기호가 잘못되었습니다.', this.i - 1);
  }

  private control(cmd: string, start: number): string {
    if (symbols.has(cmd)) return run(symbols.get(cmd)!, this.style);
    if ('{}%#&_$| '.includes(cmd)) return run(cmd, this.style);
    if (cmd === 'backslash') return run('\\', this.style);
    if (cmd === 'text') return run(this.raw(), 'text');
    if (cmd === 'mathrm' || cmd === 'mathbf') {
      const old = this.style;
      this.style = cmd === 'mathbf' ? 'b' : 'p';
      const body = this.atom(false);
      this.style = old;
      return body;
    }
    if (['frac', 'dfrac', 'tfrac'].includes(cmd))
      return tag('f', tag('num', this.atom(false)) + tag('den', this.atom(false)));
    if (cmd === 'sqrt') {
      const indexed = this.peek() === '[';
      if (indexed) this.i++;
      return tag('rad', (indexed ? '' : tag('radPr', prop('degHide', '1')))
        + tag('deg', indexed ? this.sequence(']') : '') + tag('e', this.atom(false)));
    }
    if (cmd === 'left') {
      const left = this.fence();
      const body = this.sequence('right');
      return delimiter(left, this.fence(), body);
    }
    if (cmd === 'begin') return this.table(this.raw(), start);
    if (cmd === 'overline' || cmd === 'underline')
      return tag('bar', tag('barPr', prop('pos', cmd === 'overline' ? 'top' : 'bot')) + tag('e', this.atom(false)));
    const accent = accents.get(cmd.replace(/^wide/, ''));
    if (accent) return tag('acc', tag('accPr', prop('chr', accent)) + tag('e', this.atom(false)));
    if (operators.has(cmd)) {
      let under = !cmd.endsWith('int');
      if (this.matches('limits') || this.matches('nolimits')) under = this.command() === 'limits';
      const { sub, sup } = this.scripts();
      return tag('nary', tag('naryPr', prop('chr', operators.get(cmd)!) + prop('limLoc', under ? 'undOvr' : 'subSup')
        + prop('subHide', sub === undefined ? '1' : '0') + prop('supHide', sup === undefined ? '1' : '0'))
        + tag('sub', sub ?? '') + tag('sup', sup ?? '') + tag('e', this.operand()));
    }
    if (functions.has(cmd) || cmd === 'operatorname') {
      const name = cmd === 'operatorname' ? this.raw() : cmd;
      if (this.matches('limits')) this.command();
      const scripts = this.scripts();
      let fn = run(name, 'p');
      if (['lim', 'max', 'min', 'sup', 'inf'].includes(name) && scripts.sub !== undefined) {
        fn = tag('limLow', tag('e', fn) + tag('lim', scripts.sub));
        delete scripts.sub;
      }
      return tag('func', tag('fName', scripted(fn, scripts)) + tag('e', this.operand()));
    }
    return this.fail('지원하지 않는 명령입니다.', start);
  }

  private table(name: string, start: number): string {
    const aligned = ['aligned', 'align', 'align*', 'gathered'].includes(name);
    if (!aligned && name !== 'matrix' && !fences.has(name)) this.fail('지원하지 않는 환경입니다.', start);
    const rows: string[] = [];
    while (true) {
      const cells = [this.sequence('', true)];
      while (this.peek() === '&') {
        this.i++;
        cells.push(this.sequence('', true));
      }
      rows.push(aligned ? tag('e', cells.join(run('&'))) : tag('mr', cells.map(c => tag('e', c)).join('')));
      if (this.matches('end')) break;
      if (!this.s.startsWith('\\\\', this.i)) this.fail('환경 끝이 없습니다.');
      this.i += 2;
      if (this.matches('end')) break;
    }
    this.command();
    if (this.raw() !== name) this.fail('환경 이름이 일치하지 않습니다.');
    const xml = tag(aligned ? 'eqArr' : 'm', rows.join(''));
    const pair = fences.get(name);
    return pair ? delimiter(pair[0], pair[1] ?? '', xml) : xml;
  }
}

export function latexToOmml(latex: string, display: boolean): string {
  const invalid = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff\ud800-\udfff]/u.exec(latex);
  if (invalid) throw new LatexError(invalid.index, 'XML에 쓸 수 없는 문자를 제거하세요.');
  const body = new Parser(latex).sequence();
  const root = display ? 'oMathPara' : 'oMath';
  return '<m:' + root + ' xmlns:m="' + mathNS + '" xmlns:a="' + drawingNS + '">'
    + (display ? tag('oMath', body) : body) + '</m:' + root + '>';
}