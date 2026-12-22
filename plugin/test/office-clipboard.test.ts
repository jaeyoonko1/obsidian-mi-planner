import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openZip, writeZip } from '../src/office/ooxml/zip';
import { readGvml, writeGvml, resolveThemeColors, readSlidesPackage, writeSlidesPackage, readHtmlTable } from '../src/office/clipboard';

const fixture = (kind: string) => readFileSync('test/fixtures/office/clip-' + kind + '.zip');
const drawing = 'clipboard/drawings/drawing1.xml';
const text = (bytes: Uint8Array | null) => new TextDecoder().decode(bytes!);
const encode = (s: string) => new TextEncoder().encode(s);

test('only slides containing a table need the presentation table styles', () => {
  const { archive, slides } = readSlidesPackage(readFileSync('test/fixtures/office/basic.pptx'));
  assert.ok(openZip(writeSlidesPackage(archive, [slides[3]])).has('ppt/tableStyles.xml'));
  assert.equal(openZip(writeSlidesPackage(archive, [slides[2]])).has('ppt/tableStyles.xml'), false);
});

test('shape extension containers use the destination vocabulary and preserve their payload', () => {
  const src = openZip(fixture('picture'));
  const extension = '<a:extLst><a:ext uri="urn:sample"><sample:tag xmlns:sample="urn:sample"/></a:ext></a:extLst>';
  const xml = text(src.read(drawing)).replace('</a:pic>', extension + '</a:pic>');
  const clip = readGvml(writeZip(src, new Map([[drawing, encode(xml)]])));
  assert.match(clip.shapes[0], /<p:extLst><p:ext uri="urn:sample"><sample:tag/);
  assert.ok(text(openZip(writeGvml(clip)).read(drawing)).includes(extension));
});

test('basic presentation selection keeps OMML, fallback image and exact slide bytes', () => {
  const { archive, slides } = readSlidesPackage(readFileSync('test/fixtures/office/basic.pptx'));
  assert.equal(slides.length, 5);
  const out = readSlidesPackage(writeSlidesPackage(archive, [slides[4]]));
  assert.deepEqual(out.slides, ['ppt/slides/slide5.xml']);
  assert.deepEqual(out.archive.read(slides[4]), archive.read(slides[4]));
  assert.equal(out.archive.has('ppt/media/image1.png'), false);
  const image = out.archive.read('ppt/media/image2.png')!;
  assert.ok(image.length > 0);
  const equation = text(out.archive.read(slides[4])).match(/<mc:AlternateContent\b.*?<\/mc:AlternateContent>/)![0];
  const bytes = writeGvml({
    width: 6350000, height: 369332, shapes: [equation], themeXml: null,
    rels: [{ id: 'rId2', target: '../media/image2.png', type: 'urn:test/image', external: false }],
    parts: [{ path: 'clipboard/media/image2.png', bytes: image, contentType: 'image/png', rels: [] }],
  });
  assert.match(text(openZip(bytes).read(drawing)), /<a:chOff x="762000" y="762000"/);
  assert.deepEqual(readGvml(bytes).shapes, [equation]);
});

test('edited GVML keeps envelope extensions and text geometry, clears removed child relationships', () => {
  const zip = openZip(fixture('shapes'));
  const mark = '<x:ext xmlns:x="urn:test" data="1"/>';
  const types = '[Content_Types].xml';
  const custom = text(zip.read(drawing)).replace('<a:useSpRect/>', '<a:useSpRect/>' + mark);
  const customTypes = text(zip.read(types)).replace('</Types>', mark + '</Types>');
  const clip = readGvml(writeZip(zip, new Map([[drawing, encode(custom)], [types, encode(customTypes)]])));
  clip.shapes[0] = clip.shapes[0].replace('단계 ', '새 단계 ');
  const edited = openZip(writeGvml(clip));
  assert.ok(text(edited.read(drawing)).includes(mark));
  assert.ok(text(edited.read(drawing)).includes('새 단계 '));
  assert.equal(text(edited.read(types)), customTypes);
  const chart = readGvml(fixture('excel-chart'));
  chart.parts.find(p => p.path.endsWith('/chart1.xml'))!.rels = [];
  assert.deepEqual(readGvml(writeGvml(chart)), chart);
});

test('numeric CF_HTML fragment offsets count UTF-8 bytes and retain header styles', () => {
  const header = 'Version:1.0\r\nStartFragment:0000000000\r\nEndFragment:0000000000\r\n';
  const before = header + '<style>.x{color:#008800}</style>다른 표<table><tr><td>X</td></tr></table>';
  const target = '<table><tr><td class=x>선택</td></tr></table>';
  const html = before.replace('0000000000', String(encode(before).length).padStart(10,'0'))
    .replace('0000000000', String(encode(before + target).length).padStart(10,'0')) + target;
  const result = readHtmlTable(html);
  assert.equal(result?.rows[0][0].text, '선택');
  assert.equal(result?.rows[0][0].color, '#008800');
});
const kinds = [
  ['shapes', 6604000, 3302000, ['sp','sp','cxnSp']],
  ['picture', 5892829, 3429000, ['pic']],
  ['group', 1905000, 1270000, ['grpSp']],
  ['excel-chart', 3810000, 2540000, ['graphicFrame']],
] as const;
for (const [kind, width, height, tags] of kinds) {
  test(kind + ' reads original EMU geometry and Office relationships', () => {
    const clip = readGvml(fixture(kind));
    assert.deepEqual([clip.width, clip.height], [width, height]);
    assert.deepEqual(clip.shapes.map(s => /^<p:(\w+)/.exec(s)?.[1]), tags);
    assert.match(clip.themeXml!, /a:clrScheme/);
    const [s, , line] = clip.shapes;
    assert.match(s, /<p:nvPr\/>/);
    if (kind === 'shapes') {
      assert.match(s, /<a:gradFill/);
      assert.match(s, /<p:style>.*<p:txBody>.*단계 /);
      assert.match(line, /<a:stCxn id="2" idx="3"\/><a:endCxn id="3"/);
    } else if (kind === 'picture') {
      assert.match(s, /<p:blipFill>.*<a:srcRect l="3333".*rot="480000".*x="965171"/);
      assert.equal(clip.parts.find(p => p.contentType === 'image/png')?.bytes.length, 108056);
    } else if (kind === 'group') {
      assert.match(s, /a:chOff x="8255000" y="762000".*<p:sp>.*<p:sp>/);
    } else {
      assert.match(s, /<p:xfrm>.*<a:graphic>.*<c:chart .*r:id="rId1"/);
      const chart = clip.parts.find(p => p.path === 'clipboard/charts/chart1.xml')!;
      assert.equal(chart.rels[0].external, true);
      assert.equal(chart.bytes.length, 3177);
    }
  });

  test(kind + ' round-trips through a new GVML package', () => {
    const clip = readGvml(fixture(kind));
    const bytes = writeGvml({ ...clip });
    assert.deepEqual(readGvml(bytes), clip);
    const xml = text(openZip(bytes).read(drawing));
    assert.match(xml, /<lc:lockedCanvas/);
    assert.doesNotMatch(xml, /<p:(sp|pic|graphicFrame|grpSp|cxnSp)\b/);
    if (kind === 'shapes') assert.match(xml, /<a:txSp><a:txBody>.*<a:useSpRect\/><\/a:txSp><a:style>/);
  });
}

test('theme mapping preserves modifiers and the source', () => {
  const clip = readGvml(fixture('shapes'));
  const resolved = resolveThemeColors(clip);
  assert.match(resolved.shapes[0], /<a:srgbClr val="156082"><a:shade val="15000"\/><\/a:srgbClr>/);
  assert.match(resolved.shapes[2], /a:srgbClr val="000000"/);
  assert.doesNotMatch(resolved.shapes.join(''), /schemeClr/);
  assert.match(clip.shapes[0], /schemeClr/);
});

test('alternate content, math, unknown markup and internal chart descendants survive', () => {
  const source = openZip(fixture('excel-chart'));
  const rels = 'clipboard/charts/_rels/chart1.xml.rels';
  const ext = '<mc:AlternateContent xmlns:mc="urn:mc"><mc:Choice Requires="a14"><a14:m xmlns:a14="urn:a14"><x:custom xmlns:x="urn:x" a="&amp;">x</x:custom></a14:m></mc:Choice></mc:AlternateContent>';
  const changes = new Map([
    [drawing, encode(text(source.read(drawing)).replace('</a:graphicFrame>', '<a:extLst>' + ext + '</a:extLst></a:graphicFrame>'))],
    [rels, encode(text(source.read(rels)).replace('</Relationships>', '<Relationship Id="rId9" Type="urn:child" Target="sub/data.xml"/></Relationships>'))],
    ['clipboard/charts/sub/data.xml', encode('<data/>')],
  ]);
  const clip = readGvml(writeZip(source, changes));
  assert.ok(clip.shapes[0].includes(ext));
  assert.equal(text(clip.parts.find(p => p.path.endsWith('sub/data.xml'))!.bytes), '<data/>');
  assert.deepEqual(readGvml(writeGvml(clip)), clip);
});

test('slides read presentation order, size and paths from relationships', () => {
  const clip = readSlidesPackage(fixture('slides'));
  assert.equal(clip.presentationPath, 'clipboard/presentation.xml');
  assert.deepEqual(clip.slides, ['clipboard/slides/slide1.xml', 'clipboard/slides/slide2.xml']);
  assert.deepEqual([clip.slideWidth, clip.slideHeight], [12192000, 6858000]);
});

test('slides round-trip preserves slide data, size, theme, master and shared layout', () => {
  const { archive, ...before } = readSlidesPackage(fixture('slides'));
  const { archive: after, ...info } = readSlidesPackage(writeSlidesPackage(archive, before.slides));
  assert.deepEqual(info, before);
  for (const path of [...before.slides, 'clipboard/media/image1.png', 'clipboard/theme/theme1.xml', 'clipboard/slideLayouts/slideLayout7.xml']) {
    assert.deepEqual(after.read(path), archive.read(path));
  }
  assert.ok(after.has('clipboard/slideMasters/slideMaster1.xml'));
});

test('selection excludes unused slide, image, layouts, thumbnail and stale references', () => {
  const { archive, slides } = readSlidesPackage(fixture('slides'));
  const subset = readSlidesPackage(writeSlidesPackage(archive, [slides[0]]));
  assert.deepEqual(subset.slides, [slides[0]]);
  assert.doesNotMatch(subset.archive.names().join(' '), /slide2\.xml|image1\.png|slideLayout3\.xml|thumbnail/);
  assert.doesNotMatch(text(subset.archive.read('[Content_Types].xml')), /slide2\.xml|slideLayout3\.xml/);
  assert.doesNotMatch(text(subset.archive.read('clipboard/_rels/presentation.xml.rels')), /slide2\.xml/);
  const reversed = [...slides].reverse();
  assert.deepEqual(readSlidesPackage(writeSlidesPackage(archive, reversed)).slides, reversed);
  assert.throws(() => writeSlidesPackage(archive, ['missing.xml']), /[가-힣]/);
});

test('CF_HTML reads Excel CSS, entities, merges, inline PowerPoint text and ignores active content', () => {
  const html = 'Version:1.0\r\nStartHTML:00000000\r\n<html><head><style>.xl1{background:#123456;color:#ABCDEF;font-weight:700;text-align:right}</style></head>' +
    '<body><!--StartFragment--><table><tr><td class=xl1 colspan=2 rowspan=2>A&amp;B<br>한글<script>throw 1</script><img src="invalid:asset"></td><td>1</td></tr>' +
    '<tr><td align=center><b>2</b></td></tr></table><!--EndFragment--></body></html>\0';
  const rows = readHtmlTable(html)!.rows;
  assert.deepEqual(rows[0][0], { text:'A&B\n한글', bold:true, fill:'#123456', color:'#ABCDEF', align:'right', colSpan:2, rowSpan:2 });
  assert.deepEqual(rows[1], [{ text:'2', bold:true, fill:null, color:null, align:'center', colSpan:1, rowSpan:1 }]);
  assert.equal(readHtmlTable('<table><tr><td><span style="color:#ff0000">A</span></td></tr></table>')?.rows[0][0].color, '#ff0000');
  assert.equal(readHtmlTable('<script>"<table><tr><td>fake</td></tr></table>"</script>'), null);
});
