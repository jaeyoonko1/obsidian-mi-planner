import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
const local = createRequire(resolve('package.json'));
const { build } = local('esbuild');
const { chromium } = local('playwright');
import { readZip } from '../src/import/zip';

let browser, page;
before(async () => {
  const bundle = await build({ entryPoints: ['src/office/math/index.ts'], bundle: true,
    globalName: 'api', write: false });
  browser = await chromium.launch({ channel: 'msedge' });
  page = await browser.newPage({ offline: true });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.evaluate(() => {
    window.parse = xml => {
      const doc = new DOMParser().parseFromString(xml, 'application/xml');
      if (doc.querySelector('parsererror')) throw Error(doc.documentElement.textContent);
      return doc.documentElement;
    };
  });
});
after(() => browser?.close());

const raw = String.raw;
for (const [source, tag, math] of [
  [raw`\frac{1}{2}`, 'f', 'mfrac'],
  ['\\sin^2(x)+\\int\\limits_{-1}^1{t^2}', 'nary', 'munderover'],
  ['{}^{14}C_2+\\sum x+\\prod_{i=1}x', 'sPre', 'munder'],
  ['\\left.\\frac{d}{dx}\\right|_{x=0}', 'sSub', 'msub'],
  ['\\begin{bmatrix}1&2\\\\3&4\\end{bmatrix}', 'm', 'mtr'],
  ['x_i^2', 'sSubSup', 'msubsup'], ['{}_{6}^{12}C', 'sPre', 'mmultiscripts'],
  ['a_n', 'sSub', 'msub'], ['a^n', 'sSup', 'msup'],
  ['\\sqrt{x}', 'rad', 'msqrt'], ['\\sqrt[3]{x}', 'rad', 'mroot'],
  ['\\sum_{i=0}^n x_i', 'nary', 'munderover'], ['\\int_0^1 x dx', 'nary', 'msubsup'],
  ['\\prod_{k=1}^n k', 'nary', 'munderover'],
  ['\\left\\langle x\\right\\rangle', 'd', 'mo'],
  ['\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}', 'm', 'mtable'],
  ['\\begin{cases}x&x>0\\\\0&x\\le0\\end{cases}', 'd', 'mtd'],
  ['\\begin{aligned}a&=b\\\\c&=d\\end{aligned}', 'eqArr', 'mtable'],
  ['\\sin x+\\cos y', 'func', 'mi'], ['\\lim_{x\\to0}x', 'limLow', 'munder'],
  ['\\hat{x}+\\vec{v}', 'acc', 'mover'], ['\\overline{x}+\\underline{y}', 'bar', 'munder'],
  ['\\alpha\\times\\beta\\Rightarrow\\infty', 'r', 'mo'],
  ['\\text{한 글 <&>}+\\mathrm{kg}+\\mathbf{v}', 'r', 'mtext'],
]) test(source, async () => {
  const result = await page.evaluate(input => {
    const xml = api.latexToOmml(input, true);
    const root = parse(xml);
    const latex = api.ommlToLatex(root);
    const ml = api.ommlToMathml(root);
    parse(ml);
    return { xml, latex, ml, again: api.latexToOmml(latex, true),
      fonts: [...root.querySelectorAll('r')].every(r => r.querySelector('rPr > latin[typeface="Cambria Math"]')) };
  }, source);
  assert.match(result.xml, new RegExp('<m:' + tag + '>'));
  assert.match(result.ml, new RegExp('<' + math + '[ >]'));
  assert.ok(result.fonts);
  assert.equal(result.again, result.xml, result.latex);
});

test('PowerPoint slide 5', async () => {
  const zip = await readZip(await readFile('test/fixtures/office/basic.pptx'));
  const [latex, ml] = await page.evaluate(xml => {
    const root = parse(xml).querySelector('oMathPara').parentElement;
    return [api.ommlToLatex(root), api.ommlToMathml(root)];
  }, new TextDecoder().decode(zip.get('ppt/slides/slide5.xml')));
  assert.match(latex, /^E=mc\^(2|\{2\})$/);
  assert.match(ml, /<msup><mi>c<\/mi><mn>2/);
});

test('unknown text and escaping', async () => {
  const [latex, ml] = await page.evaluate(() => {
    const root = parse('<future>before<t>&lt;img/&gt;&amp;</t>after</future>');
    return [api.ommlToLatex(root), api.ommlToMathml(root)];
  });
  assert.match(latex, /before<img\/>.*after/);
  assert.match(ml, /&lt;img\/&gt;&amp;/);
  assert.doesNotMatch(ml, /<img/);
});

test('located diagnostics', async () => {
  for (const [s, pos] of [['x+\\bad', 2], ['x^', 2], ['{x', 2], ['x_1_2', 3], ['\\frac{x}', 8]]) {
    assert.equal(await page.evaluate(input => {
      try { api.latexToOmml(input, false); }
      catch (e) { return e instanceof api.LatexError && /[가-힣]/.test(e.message) && e.position; }
    }, s), pos);
  }
});

test('100 characters including DOM parsing and both readers', async () => {
  const ms = await page.evaluate(() => {
    const s = 'x_i^2+\\frac{a}{b}+'.repeat(5).padEnd(100, 'x');
    const start = performance.now();
    for (let i = 0; i < 100; i++) {
      const root = parse(api.latexToOmml(s, false));
      if (root.localName !== 'oMath') throw Error('inline');
      api.ommlToLatex(root);
      api.ommlToMathml(root);
    }
    return (performance.now() - start) / 100;
  });
  console.log(ms, 'ms');
  assert.ok(ms <= 5);
});

test('Chromium renders native MathML, bold identifiers and aligned rows', async () => {
  const info = await page.evaluate(() => {
    const xml = api.latexToOmml('\\begin{aligned}\\mathbf{x}&=1\\\\y&=2\\end{aligned}', true);
    document.body.innerHTML = api.ommlToMathml(parse(xml));
    const math = document.querySelector('math');
    return [math instanceof MathMLElement, math.getBoundingClientRect().width > 0,
      math.querySelectorAll('mtd').length, !!math.querySelector('b'), math.querySelector('mi').textContent];
  });
  assert.deepEqual(info, [true, true, 4, false, '𝐱']);
});

test('standalone OMML limit and grouped style names remain editable', async () => {
  const [limit, styled] = await page.evaluate(() => [
    api.ommlToLatex(parse('<limLow><e><r><t>lim</t></r></e><lim><r><t>x→0</t></r></lim></limLow>')),
    api.ommlToLatex(parse(api.latexToOmml('\\mathrm{kg}+\\mathbf{AB}', false))),
  ]);
  assert.match(limit, /^\\lim\s*_\{x\\to\s*0\}$/);
  assert.equal(styled, '\\mathrm{kg}+\\mathbf{AB}');
});

test('malicious properties stay text, nested and invalid inputs report LatexError', async () => {
  const result = await page.evaluate(() => {
    const xml = '<d><dPr><begChr val="&lt;img src=x&gt;"/></dPr><e><r><t>&lt;script&gt;</t></r></e></d>';
    const ml = parse(api.ommlToMathml(parse(xml)));
    return [!ml.querySelector('img,script'), ...['{'.repeat(500), '\0', '\\begin{cases}a\\end{matrix}', '\\left(x'].map(s => {
      try { api.latexToOmml(s, false); } catch (e) { return e instanceof api.LatexError; }
    })];
  });
  assert.ok(result.every(Boolean));
});

test('PowerPoint alignment markers in m:t split both combined and standalone runs', async () => {
  const [xml, source, columns] = await page.evaluate(() => {
    const xml = api.latexToOmml('\\begin{aligned}x&=1\\\\xyz&=2\\end{aligned}', true);
    const root = parse('<eqArr><e><r><t>x&amp;=1</t></r></e></eqArr>');
    return [xml, api.ommlToLatex(root), parse(api.ommlToMathml(root)).querySelectorAll('mtd').length];
  });
  assert.match(xml, /<m:t>&amp;<\/m:t>/);
  assert.equal(source, '\\begin{aligned}x&=1\\end{aligned}');
  assert.equal(columns, 2);
});
