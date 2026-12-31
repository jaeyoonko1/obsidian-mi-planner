// MI_Planner f04aa8c web/test/run_paste_table.mjs L1-1589
// V-001: clipboard HTML / TSV -> note table, and cell-range operations. Fake data only.
import assert from "node:assert/strict";

import { copyExcelRange, excelTableFromPaste, pasteCopiedExcelRange, readExcelTable, serializeExcelTable } from "../src/core/markdown/excel/excel-table-block.js";
import { PASTE_LIMITS, clipboardToTable, pasteNotes, tableBlockToSource, tsvToBlock } from "../src/core/markdown/excel/paste-html.js";
import { planPaste } from "../src/core/markdown/excel/paste-doc.js";
import {
  clearRange, fillDown, fillRight, cellHtml, cellPlain, isRichCell, moveCursor, nextSortDirection, normalizeRange,
  parsePayload, pasteIntoRange, pasteSources, rangeToHtml, rangeToPayload, rangeToTsv, restoreRowOrder, tabTarget,
} from "../src/core/markdown/excel/note-table-range.js";
import { cellSource, cellText, parseNoteTable, setTableCell, sortTableRows, writeNoteTable } from "../src/core/markdown/excel/note-table-model.js";

const fixture = (name: string) => ({"excel-clipboard.html":"<html xmlns:v=\"urn:schemas-microsoft-com:vml\"\nxmlns:o=\"urn:schemas-microsoft-com:office:office\"\nxmlns:x=\"urn:schemas-microsoft-com:office:excel\"\nxmlns=\"http://www.w3.org/TR/REC-html40\">\n\n<head>\n<meta http-equiv=Content-Type content=\"text/html; charset=utf-8\">\n<meta name=ProgId content=Excel.Sheet>\n<meta name=Generator content=\"Microsoft Excel 15\">\n<style>\n<!--table\n\t{mso-displayed-decimal-separator:\"\\.\";\n\tmso-displayed-thousand-separator:\"\\,\";}\ntr\n\t{mso-height-source:auto;}\ncol\n\t{mso-width-source:auto;}\nbr\n\t{mso-data-placement:same-cell;}\n.style0\n\t{mso-number-format:General;\n\ttext-align:general;\n\tvertical-align:bottom;\n\twhite-space:nowrap;\n\tfont-size:11.0pt;\n\tfont-family:\"맑은 고딕\", monospace;\n\tmso-generic-font-family:auto;}\ntd\n\t{mso-style-parent:style0;\n\tpadding-top:1px;\n\tpadding-right:1px;\n\tpadding-left:1px;\n\tmso-ignore:padding;\n\tcolor:black;\n\tfont-size:11.0pt;\n\tfont-weight:400;\n\tfont-style:normal;\n\ttext-decoration:none;\n\tfont-family:\"맑은 고딕\", monospace;\n\tmso-number-format:General;\n\ttext-align:general;\n\tvertical-align:bottom;\n\tborder:none;\n\twhite-space:nowrap;}\n.xl65\n\t{font-weight:700;\n\tbackground:#D9D9D9;\n\tmso-pattern:black none;}\n.xl66\n\t{mso-number-format:\"\\@\";\n\tcolor:#C00000;}\n.xl67\n\t{background:yellow;\n\tmso-pattern:black none;}\n.xl68\n\t{text-align:center;}\n.xl69\n\t{mso-number-format:\"0\\.00\";\n\ttext-align:right;}\n.xl70\n\t{white-space:normal;}\n-->\n</style>\n</head>\n\n<body link=\"#0563C1\" vlink=\"#954F72\">\n<!--StartFragment-->\n<table border=0 cellpadding=0 cellspacing=0 width=424 style='border-collapse:\n collapse;table-layout:fixed;width:318pt'>\n <col width=87 span=2 style='width:65pt'>\n <col width=125 style='width:94pt'>\n <col width=125 style='width:94pt'>\n <tr height=20 style='height:15.0pt'>\n  <td height=20 class=xl65 width=87 style='height:15.0pt;width:65pt'>항목</td>\n  <td class=xl65 width=87 style='width:65pt'>수량</td>\n  <td class=xl65 width=125 style='width:94pt'>비고</td>\n  <td class=xl65 width=125 style='width:94pt'>그룹</td>\n </tr>\n <tr height=20 style='height:15.0pt'>\n  <td height=20 class=xl66 style='height:15.0pt'>EQ-A01</td>\n  <td class=xl69 align=right x:num=\"7\">007.00</td>\n  <td class=xl67>점검&nbsp;필요</td>\n  <td class=xl68 rowspan=2>A조</td>\n </tr>\n <tr height=20 style='height:15.0pt'>\n  <td height=20 style='height:15.0pt'>a|b</td>\n  <td class=xl69 align=right x:num=\"1234.5\">1,234.50</td>\n  <td class=xl70 style='white-space:normal'>첫 줄<br>\n    둘째 줄</td>\n  <td class=xl68 style='display:none'>숨김</td>\n </tr>\n <tr height=20 style='height:15.0pt'>\n  <td colspan=2 height=20 class=xl68 style='height:15.0pt'>병합 제목</td>\n  <td><font color=\"#0070C0\"><i>파랑 기울임</i></font> 일반 <u>밑줄</u> <s>취소</s></td>\n  <td>2*3*4 ~~ `x`</td>\n </tr>\n <![if supportMisalignedColumns]>\n <tr height=0 style='display:none'>\n  <td width=87 style='width:65pt'></td>\n </tr>\n <![endif]>\n</table>\n<!--EndFragment-->\n</body>\n\n</html>\n","sheets-clipboard.html":"<meta charset='utf-8'><google-sheets-html-origin><style type=\"text/css\"><!--td {border: 1px solid #cccccc;}br {mso-data-placement:same-cell;}--></style><table xmlns=\"http://www.w3.org/1999/xhtml\" cellspacing=\"0\" cellpadding=\"0\" dir=\"ltr\" border=\"1\" style=\"table-layout:fixed;font-size:10pt;font-family:Arial;width:0px;border-collapse:collapse;border:none\"><colgroup><col width=\"100\"/><col width=\"100\"/></colgroup><tbody><tr style=\"height:21px;\"><td style=\"overflow:hidden;padding:2px 3px 2px 3px;vertical-align:bottom;font-weight:bold;background-color:#fff2cc;text-align:center;\" data-sheets-value=\"{&quot;1&quot;:2,&quot;2&quot;:&quot;Lot&quot;}\">Lot</td><td style=\"overflow:hidden;padding:2px 3px 2px 3px;vertical-align:bottom;font-weight:bold;\" data-sheets-value=\"{&quot;1&quot;:2,&quot;2&quot;:&quot;값&quot;}\">값</td></tr><tr style=\"height:21px;\"><td style=\"overflow:hidden;padding:2px 3px 2px 3px;vertical-align:bottom;color:#ff0000;text-decoration:underline;\" data-sheets-value=\"{&quot;1&quot;:2,&quot;2&quot;:&quot;LOT-TEST-001&quot;}\">LOT-TEST-001</td><td style=\"overflow:hidden;padding:2px 3px 2px 3px;vertical-align:bottom;text-align:right;\" data-sheets-value=\"{&quot;1&quot;:3,&quot;3&quot;:0.5}\" data-sheets-numberformat=\"{}\">0.5</td></tr></tbody></table>\n"})[name];
const grid = (source) => parseNoteTable(source).rows.map((row) => row.cells);

// ---- Excel (Windows) clipboard HTML: class based styles, fragment markers, merged cells, hidden cells
const excel = clipboardToTable({ html: fixture("excel-clipboard.html"), text: "ignored" });
assert.equal(excel.via, "html");
const eb = excel.block;
assert.equal(eb.rows.length, 4);
assert.equal(eb.cols, 4);
assert.deepEqual(eb.rows[0].map((c) => c.plain), ["항목", "수량", "비고", "그룹"]);
assert.equal(eb.rows[0][0].md, "**항목**"); // .xl65 bold; the gray header fill is NOT turned into a highlight
assert.equal(eb.rows[1][0].md, '<span style="color:#d93025">EQ-A01</span>'); // #C00000 -> nearest text preset
assert.equal(eb.rows[1][1].plain, "007.00"); // number text verbatim (leading zeros, decimals)
assert.equal(eb.rows[2][1].plain, "1,234.50");
assert.equal(eb.rows[1][2].md, "<mark>점검 필요</mark>"); // yellow -> default highlight; &nbsp; -> space
assert.equal(eb.rows[2][2].plain, "첫 줄\n둘째 줄"); // <br> + source newline inside a cell
assert.equal(eb.rows[3][2].md, '<span style="color:#1a73e8">*파랑 기울임*</span> 일반 <u>밑줄</u> ~~취소~~');
assert.equal(eb.rows[3][3].md, "2\\*3\\*4 \\~\\~ \\`x\\`");
assert.deepEqual(eb.aligns, ["", "right", "", "center"]);
// rowspan repeats the value down, colspan leaves a blank cell, hidden cells and rows are dropped
assert.equal(eb.rows[2][3].plain, "A조");
assert.equal(eb.rows[3][0].plain, "병합 제목");
assert.equal(eb.rows[3][1].plain, "");
assert.equal(eb.merged, 2);
assert.equal(eb.hasFormat, true);
assert.match(pasteNotes(eb)[0], /병합 셀 2개/);

// The same parse exposes the source geometry independently of its GFM projection.
const sourceCell = (block, row, col) => block.excel.cells.find((cell) => cell.row === row && cell.col === col);
assert.deepEqual(eb.excel.columnWidths, ["65pt", "65pt", "94pt", "94pt"]);
assert.deepEqual(eb.excel.rowHeights, Array(4).fill("15.0pt"));
assert.deepEqual(eb.excel.numberSeparators, { decimal: String.raw`"\."`, thousands: String.raw`"\,"` });
assert.equal(sourceCell(eb, 0, 0).styles["background-color"], "#D9D9D9");
assert.equal(sourceCell(eb, 0, 0).styles["font-family"], '"맑은 고딕", monospace');
assert.equal(sourceCell(eb, 1, 0).styles.color, "#C00000");
assert.deepEqual(sourceCell(eb, 1, 1).value, { type: "number", raw: "7" });
assert.equal(sourceCell(eb, 1, 1).displayText, "007.00");
assert.equal(sourceCell(eb, 1, 1).numberFormat, String.raw`"0\.00"`);
assert.equal(sourceCell(eb, 1, 3).rowSpan, 2);
assert.equal(sourceCell(eb, 2, 3), undefined);
assert.equal(sourceCell(eb, 3, 0).colSpan, 2);
assert.equal(sourceCell(eb, 3, 1), undefined);
assert.equal(sourceCell(eb, 3, 3).displayText, "2*3*4 ~~ `x`");

// A clipboard fragment may retain just the table and its Excel cell attributes.
const excelFragment = fixture("excel-clipboard.html").split("<!--StartFragment-->")[1].split("<!--EndFragment-->")[0];
const fragmentBlock = planPaste({ html: excelFragment, keepSingleExcelCell: true }).block;
assert.deepEqual(sourceCell(fragmentBlock, 1, 1).value, { type: "number", raw: "7" });
assert.equal(sourceCell(fragmentBlock, 1, 1).displayText, "007.00");
const singleExcelFragment = '<table><tr><td x:str="001" style="color:#D93025;mso-number-format:000">001</td></tr></table>';
const fragmentCell = sourceCell(planPaste({ html: singleExcelFragment, keepSingleExcelCell: true }).block, 0, 0);
assert.deepEqual(fragmentCell.value, { type: "text", raw: "001" });
assert.equal(fragmentCell.numberFormat, "000");
assert.equal(fragmentCell.styles.color, "#D93025");
assert.equal(clipboardToTable({ html: singleExcelFragment }), null);
const ordinaryTable = '<table><tr><td>Lot</td><td><span x:num="7">007</span></td></tr></table>';
assert.equal(clipboardToTable({ html: ordinaryTable + singleExcelFragment }).block.excel, undefined);

const duplicateAttributes = `<table><tr>
  <td X:NUM="0.125" x:num="125" style="color:#D93025;mso-number-format:0.0%" STYLE="display:none">12.5%</td>
  <td x:str="001" X:STR="1" colspan="2" COLSPAN="1">001</td>
</tr></table>`;
const duplicateBlock = clipboardToTable({ html: duplicateAttributes }).block;
assert.equal(duplicateBlock.cols, 3);
assert.deepEqual(sourceCell(duplicateBlock, 0, 0).value, { type: "number", raw: "0.125" });
assert.equal(sourceCell(duplicateBlock, 0, 0).displayText, "12.5%");
assert.equal(sourceCell(duplicateBlock, 0, 0).numberFormat, "0.0%");
assert.equal(sourceCell(duplicateBlock, 0, 0).styles.color, "#D93025");
assert.deepEqual(sourceCell(duplicateBlock, 0, 1).value, { type: "text", raw: "001" });
assert.equal(sourceCell(duplicateBlock, 0, 1).colSpan, 2);

// HTML numeric references in cell text and attributes must be decoded the same way.
const numericReferences = '<table><tr><td x:str="Yield &#37">Yield &#37</td>'
  + '<td x:str="&#151; &#x3BC;m &#x1F4CF;">&#151; &#x3BC;m &#x1F4CF;</td>'
  + '<td x:str="A&#0;B&#xD800;C&#1114112;D">A&#0;B&#xD800;C&#1114112;D</td>'
  + '<td x:num="0.&#54&#50&#53">62.5&#37</td></tr></table>';
const referenceBlock = clipboardToTable({ html: numericReferences }).block;
for (const [col, expected] of ["Yield %", "— μm 📏", "A�B�C�D"].entries()) {
  const cell = sourceCell(referenceBlock, 0, col);
  assert.equal(cell.displayText, expected);
  assert.deepEqual(cell.value, { type: "text", raw: expected });
}
assert.equal(sourceCell(referenceBlock, 0, 3).displayText, "62.5%");
assert.deepEqual(sourceCell(referenceBlock, 0, 3).value, { type: "number", raw: "0.625" });

const namedReferences = '<table><tr><td x:str="&constructor; &toString; &AMP; &aMp;">&constructor; &toString; &AMP; &aMp;</td>'
  + '<td x:str="&Delta; &delta; &COPY; &Copy; &amp;lt;">&Delta; &delta; &COPY; &Copy; &amp;lt;</td>'
  + '<td x:str="mm&sup2; &ohm; &NotEqualTilde; &Afr;">mm&sup2; &ohm; &NotEqualTilde; &Afr;</td>'
  + '<td x:str="&notin; &not; &CounterClockwiseContourIntegral;">&notin; &not; &CounterClockwiseContourIntegral;</td></tr></table>';
const namedBlock = clipboardToTable({ html: namedReferences }).block;
const namedModel = excelTableFromPaste(namedBlock, { id: "named-refs", rowIds: ["r0"], columnIds: ["c0", "c1", "c2", "c3"] });
const savedNamedTable = readExcelTable(serializeExcelTable(namedModel), namedModel.id);
for (const [col, expected] of ["&constructor; &toString; & &aMp;", "Δ δ © &Copy; &lt;", "mm² Ω ≂̸ 𝔄", "∉ ¬ ∳"].entries()) {
  const cell = sourceCell(namedBlock, 0, col);
  assert.equal(cell.displayText, expected);
  assert.deepEqual(cell.value, { type: "text", raw: expected });
  assert.equal(savedNamedTable.rows[0].cells[col].displayText, expected);
  assert.deepEqual(savedNamedTable.rows[0].cells[col].value, cell.value);
}

// A semicolonless legacy name can be a prefix in text but stay literal in attribute values.
const legacyNamedReferences = '<table><tr><td x:str="Lot&nbsp A&copy">Lot&nbsp A&copy</td>'
  + '<td x:str="&ampCode &amp= &alpha">&ampCode &amp= &alpha</td>'
  + '<td x:str="&nbsp;A &AMP &ltcc; &ltCustom;">&nbsp;A &AMP &ltcc; &ltCustom;</td></tr></table>';
const legacyNamedBlock = clipboardToTable({ html: legacyNamedReferences }).block;
const legacyNamedModel = excelTableFromPaste(legacyNamedBlock, {
  id: "legacy-named-refs", rowIds: ["r0"], columnIds: ["c0", "c1", "c2"],
});
const legacyNamedCells = readExcelTable(serializeExcelTable(legacyNamedModel), legacyNamedModel.id).rows[0].cells;
assert.deepEqual(legacyNamedCells.map((cell) => cell.displayText), ["Lot\u00a0 A©", "&Code &= &alpha", "\u00a0A & ⪦ <Custom;"]);
assert.deepEqual(legacyNamedCells.map((cell) => cell.value.raw), ["Lot\u00a0 A©", "&ampCode &amp= &alpha", "\u00a0A & ⪦ &ltCustom;"]);

// HTML source line endings are normalized before character references are decoded.
const sourceEndings = '<table><tr><td style="white-space:pre-wrap;color:#D93025" x:str="Lot\r\nA\rB">Lot\r\nA\rB</td>'
  + '<td x:str="A&#13;B">A&#13;B</td></tr></table>';
const endingsBlock = clipboardToTable({ html: sourceEndings }).block;
const endingsModel = excelTableFromPaste(endingsBlock, { id: "line-endings", rowIds: ["r0"], columnIds: ["c0", "c1"] });
const endingCells = readExcelTable(serializeExcelTable(endingsModel), endingsModel.id).rows[0].cells;
assert.equal(endingCells[0].displayText, "Lot\nA\nB");
assert.deepEqual(endingCells[0].value, { type: "text", raw: "Lot\nA\nB" });
assert.equal(endingCells[0].styles.color, "#D93025");
assert.deepEqual(endingCells[1].value, { type: "text", raw: "A\rB" });

// Only ASCII HTML whitespace delimits unquoted attributes.
const unitText = ["12\u00a0mm", "24\u202fμm", "36\u2007Ω"];
const unitFragment = `<table><tr>${unitText.map((value) =>
  `<td\tx:str=${value}\fstyle="color:#D93025">${value}</td>`).join("")}</tr></table>`;
const unitBlock = clipboardToTable({ html: unitFragment }).block;
const unitModel = excelTableFromPaste(unitBlock, { id: "unit-spacing", rowIds: ["r0"], columnIds: ["c0", "c1", "c2"] });
const unitCells = readExcelTable(serializeExcelTable(unitModel), unitModel.id).rows[0].cells;
assert.deepEqual(unitCells.map((cell) => cell.displayText), unitText);
assert.deepEqual(unitCells.map((cell) => cell.value), unitText.map((raw) => ({ type: "text", raw })));
assert.deepEqual(unitCells.map((cell) => cell.styles.color), Array(3).fill("#D93025"));

// A Unicode space inside a class name must not activate a different class's styles.
const classFragment = `<style>
  .hidden{display:none}.xl65{color:#D93025;mso-number-format:0.0%}
  .control\u00a0{display:none}.discard\u00a0row{display:none}
  \t td.office\u202fxl65 {color:#D93025;mso-number-format:000}
  .office\u2007xl65{color:#D93025}
</style><table><tr class="control office&nbsp;hidden">
  <td x:num="0.625" class="office\txl65">62.5%</td>
  <td x:str="007" class="office\u202fxl65">007</td>
  <td x:str="006" class="office\u2007xl65">006</td>
</tr><tr class="office\fhidden"><td x:num="1">Hidden</td></tr>
<tr class="discard&nbsp;row"><td x:num="2">Also hidden</td></tr></table>`;
const classBlock = clipboardToTable({ html: classFragment }).block;
assert.deepEqual(classBlock.rows.map((row) => row.map(({ plain }) => plain)), [["62.5%", "007", "006"]]);
const classModel = excelTableFromPaste(classBlock, { id: "class-spacing", rowIds: ["r0"], columnIds: ["c0", "c1", "c2"] });
const classCells = readExcelTable(serializeExcelTable(classModel), classModel.id).rows[0].cells;
assert.deepEqual(classCells.map((cell) => cell.displayText), ["62.5%", "007", "006"]);
assert.deepEqual(classCells.map((cell) => cell.value), [
  { type: "number", raw: "0.625" }, { type: "text", raw: "007" }, { type: "text", raw: "006" },
]);
assert.deepEqual(classCells.map((cell) => cell.styles.color), ["#D93025", "#D93025", "#D93025"]);
assert.deepEqual(classCells.map((cell) => cell.numberFormat || ""), ["0.0%", "000", ""]);

// Unescaped digits cannot start a CSS class selector, even if that class exists in HTML.
const numericClassFragment = `<style>
  .25{display:none}.xl65.-5{display:none}.-{display:none}
  td.xl65{color:#D93025;mso-number-format:0.0%}
  .--hidden{display:none}.-also-hidden{display:none}
</style><table><tr class="25">
  <td class="xl65 -5" x:num="0.625">62.5%</td><td class="-" x:str="007">007</td>
</tr><tr class="--hidden"><td>Hidden</td></tr>
<tr class="-also-hidden"><td>Also hidden</td></tr></table>`;
const numericClassBlock = clipboardToTable({ html: numericClassFragment }).block;
assert.deepEqual(numericClassBlock.rows.map((row) => row.map(({ plain }) => plain)), [["62.5%", "007"]]);
const numericClassModel = excelTableFromPaste(numericClassBlock, { id: "numeric-class", rowIds: ["r0"], columnIds: ["c0", "c1"] });
const numericClassCells = readExcelTable(serializeExcelTable(numericClassModel), numericClassModel.id).rows[0].cells;
assert.deepEqual(numericClassCells.map((cell) => cell.value), [
  { type: "number", raw: "0.625" }, { type: "text", raw: "007" },
]);
assert.equal(numericClassCells[0].styles.color, "#D93025");
assert.equal(numericClassCells[0].numberFormat, "0.0%");

const selectorListFragment = `<style>
  .result, .25 { display:none }
  .unmatched:is(.unused, .result, .also-unused) { display:none }
  .result, { color:#1A73E8 }
  .hidden, td[data-label="a,b"], .also-hidden { display:none }
  td.xl65, th.xl65 { color:#D93025; mso-number-format:0.0% }
</style><table><tr class="result">
  <td class="xl65" x:num="0.625">62.5%</td><td class="result" x:str="007">007</td>
</tr><tr class="hidden"><td>Hidden</td></tr>
<tr class="also-hidden"><td>Also hidden</td></tr></table>`;
const selectorListBlock = clipboardToTable({ html: selectorListFragment }).block;
assert.deepEqual(selectorListBlock.rows.map((row) => row.map(({ plain }) => plain)), [["62.5%", "007"]]);
const selectorListModel = excelTableFromPaste(selectorListBlock, { id: "selector-list", rowIds: ["r0"], columnIds: ["c0", "c1"] });
const selectorListCells = readExcelTable(serializeExcelTable(selectorListModel), selectorListModel.id).rows[0].cells;
assert.deepEqual(selectorListCells.map((cell) => cell.value), [
  { type: "number", raw: "0.625" }, { type: "text", raw: "007" },
]);
assert.equal(selectorListCells[0].styles.color, "#D93025");
assert.equal(selectorListCells[0].numberFormat, "0.0%");
assert.equal(selectorListCells[1].styles.color, undefined);

// Escaped class identifiers used by CSS must match the literal HTML class tokens.
const escapedClassFragment = String.raw`<style>
  .\32 5, .discard\,row, .discard\@row, .discard\{row { display:none }
  td.xl65.office\.result { color:#D93025; mso-number-format:0.0% }
  td.\000030 07 { color:#D93025; mso-number-format:000 }
  .\32 5-visible { display:none }
</style><table><tr class="25visible">
  <td class="xl65 office.result" x:num="0.625">62.5%</td><td class="007" x:str="007">007</td>
</tr><tr class="25"><td>Hidden digit</td></tr>
<tr class="discard,row"><td>Hidden comma</td></tr>
<tr class="discard@row"><td>Hidden at sign</td></tr>
<tr class="discard{row"><td>Hidden brace</td></tr></table>`;
const escapedClassBlock = clipboardToTable({ html: escapedClassFragment }).block;
assert.deepEqual(escapedClassBlock.rows.map((row) => row.map(({ plain }) => plain)), [["62.5%", "007"]]);
const escapedClassModel = excelTableFromPaste(escapedClassBlock, { id: "escaped-class", rowIds: ["r0"], columnIds: ["c0", "c1"] });
const escapedClassCells = readExcelTable(serializeExcelTable(escapedClassModel), escapedClassModel.id).rows[0].cells;
assert.deepEqual(escapedClassCells.map((cell) => cell.value), [
  { type: "number", raw: "0.625" }, { type: "text", raw: "007" },
]);
assert.deepEqual(escapedClassCells.map((cell) => cell.styles.color), ["#D93025", "#D93025"]);
assert.deepEqual(escapedClassCells.map((cell) => cell.numberFormat), ["0.0%", "000"]);

const escapedDisplayFragment = String.raw`<style>
  .off { display:n\6f ne !important }
  .restore { d\69 splay:table-cell !important }
  .result { color:#D93025; mso-number-format:0.0% }
  .lot { color:#D93025; mso-number-format:000 }
</style><table><tr>
  <td class="result" x:num="0.625">62.5%</td><td class="restore lot" hidden style="display:none" x:str="007">007<span class="off">Hidden suffix</span></td>
</tr><tr class="off" style="display:table-row"><td>Hidden stylesheet row</td></tr>
<tr style="d\69 splay:\6e one !important;display:table-row"><td>Hidden inline row</td></tr></table>`;
const escapedDisplayBlock = clipboardToTable({ html: escapedDisplayFragment }).block;
assert.deepEqual(escapedDisplayBlock.rows.map((row) => row.map(({ plain }) => plain)), [["62.5%", "007"]]);
const escapedDisplayModel = excelTableFromPaste(escapedDisplayBlock, { id: "escaped-display", rowIds: ["r0"], columnIds: ["c0", "c1"] });
const escapedDisplayCells = readExcelTable(serializeExcelTable(escapedDisplayModel), escapedDisplayModel.id).rows[0].cells;
assert.deepEqual(escapedDisplayCells.map((cell) => cell.value), [
  { type: "number", raw: "0.625" }, { type: "text", raw: "007" },
]);
assert.deepEqual(escapedDisplayCells.map((cell) => cell.styles.color), ["#D93025", "#D93025"]);
assert.deepEqual(escapedDisplayCells.map((cell) => cell.numberFormat), ["0.0%", "000"]);

const escapedPriorityFragment = String.raw`<style>
  .off { display:none !\69 mportant }
  .restore { display:table-cell !impor\74 ant; display:none }
  .result { color:#D93025 !importan\74; color:#1A73E8; mso-number-format:0.0% }
  .lot { color:#D93025; mso-number-format:000\!important }
</style><table><tr>
  <td class="result" x:num="0.625">62.5%</td><td class="restore lot" hidden style="display:none" x:num="7">007</td>
</tr><tr class="off" style="display:table-row"><td>Hidden stylesheet row</td></tr>
<tr style="display:none !\69 mportant;display:table-row"><td>Hidden inline row</td></tr></table>`;
const escapedPriorityBlock = clipboardToTable({ html: escapedPriorityFragment }).block;
assert.deepEqual(escapedPriorityBlock.rows.map((row) => row.map(({ plain }) => plain)), [["62.5%", "007"]]);
const escapedPriorityModel = excelTableFromPaste(escapedPriorityBlock, { id: "escaped-priority", rowIds: ["r0"], columnIds: ["c0", "c1"] });
const escapedPriorityCells = readExcelTable(serializeExcelTable(escapedPriorityModel), escapedPriorityModel.id).rows[0].cells;
assert.equal(escapedPriorityCells[0].styles.color, "#D93025");
assert.deepEqual(escapedPriorityCells.map((cell) => cell.numberFormat), ["0.0%", String.raw`000\!important`]);

const invalidDisplayFragment = String.raw`<style>
  .off { display:none; display:no/**/ne !important }
  .restore { display:table-cell; display:"none" !important }
  .result { color:#D93025; mso-number-format:0.0% }
  .lot { color:#D93025; mso-number-format:000 }
</style><table><tr>
  <td class="result" x:num="0.625">62.5%</td><td class="restore lot" hidden x:num="7">0<span hidden style="display:flow inline">07</span></td>
  <td hidden style="display:table-cell none !important">Hidden cell</td>
</tr><tr class="off" style="display:table-row nonsense"><td>Hidden stylesheet row</td></tr>
<tr style="display:none;display:no\ ne !important"><td>Hidden inline row</td></tr></table>`;
const invalidDisplayBlock = clipboardToTable({ html: invalidDisplayFragment }).block;
assert.deepEqual(invalidDisplayBlock.rows.map((row) => row.map(({ plain }) => plain)), [["62.5%", "007"]]);
const invalidDisplayModel = excelTableFromPaste(invalidDisplayBlock, { id: "invalid-display", rowIds: ["r0"], columnIds: ["c0", "c1"] });
const invalidDisplayCells = readExcelTable(serializeExcelTable(invalidDisplayModel), invalidDisplayModel.id).rows[0].cells;
assert.deepEqual(invalidDisplayCells.map((cell) => cell.value), [{ type: "number", raw: "0.625" }, { type: "number", raw: "7" }]);
assert.deepEqual(invalidDisplayCells.map((cell) => cell.styles.color), ["#D93025", "#D93025"]);
assert.deepEqual(invalidDisplayCells.map((cell) => cell.numberFormat), ["0.0%", "000"]);

const cssWhitespaceFragment = `<style>
  .off { display:none; display:table-row\u00a0!important }
  .restore { display:table-cell; display\u00a0:none !important }
  .result { color:#D93025; mso-number-format:0.0% }
  .lot { color:#D93025; mso-number-format:000 }
</style><table><tr>
  <td class="result" x:num="0.625">62.5%</td><td class="restore lot" hidden x:str="007">007</td>
  <td hidden style="display:table-cell!important&#160;">Hidden cell</td>
</tr><tr class="off"><td>Hidden stylesheet row</td></tr>
<tr style="display:none;display:&#8239;table-row"><td>Hidden inline row</td></tr>
<tr style="display:none;\t display: table-row \t!important \t"><td>Visible row</td><td>1</td></tr></table>`;
const cssWhitespaceBlock = clipboardToTable({ html: cssWhitespaceFragment }).block;
assert.deepEqual(cssWhitespaceBlock.rows.map((row) => row.map(({ plain }) => plain)), [["62.5%", "007"], ["Visible row", "1"]]);
const cssWhitespaceModel = excelTableFromPaste(cssWhitespaceBlock, { id: "css-whitespace", rowIds: ["r0", "r1"], columnIds: ["c0", "c1"] });
const cssWhitespaceCells = readExcelTable(serializeExcelTable(cssWhitespaceModel), cssWhitespaceModel.id).rows[0].cells;
assert.deepEqual(cssWhitespaceCells.map((cell) => cell.value), [{ type: "number", raw: "0.625" }, { type: "text", raw: "007" }]);
assert.deepEqual(cssWhitespaceCells.map((cell) => cell.styles.color), ["#D93025", "#D93025"]);
assert.deepEqual(cssWhitespaceCells.map((cell) => cell.numberFormat), ["0.0%", "000"]);

// Excel's web export gives a hidden <col> zero width, while its cells still contain values.
const hiddenColumnTable = `<table>
  <colgroup><col width="50"><col width="0" span="2" style="display:none"><col width="90"></colgroup>
  <tr><td>Metric</td><td>Hidden</td><td>Also hidden</td><td>Result</td></tr>
  <tr><td colspan="4" style="border-right:1pt solid black">Merged across hidden columns</td></tr>
  <tr><td>LOT-TEST-001</td><td colspan="3">Merged from a hidden column</td></tr>
  <tr><td>Visible</td><td colspan="2">Entirely hidden merge</td><td x:num="0.125">12.5%</td></tr>
</table>`;
const hiddenColumnExcel = clipboardToTable({
  html: '<html xmlns:x="urn:schemas-microsoft-com:office:excel">' + hiddenColumnTable + '</html>',
}).block;
assert.deepEqual(hiddenColumnExcel.rows.map((row) => row.map(({ plain }) => plain)), [
  ["Metric", "Result"], ["Merged across hidden columns", ""],
  ["LOT-TEST-001", "Merged from a hidden column"], ["Visible", "12.5%"],
]);
assert.deepEqual(hiddenColumnExcel.excel.columnWidths, ["50", "90"]);
assert.equal(hiddenColumnExcel.merged, 1);
assert.equal(sourceCell(hiddenColumnExcel, 1, 0).colSpan, 2);
assert.equal(sourceCell(hiddenColumnExcel, 1, 0).styles["border-right"], "1pt solid black");
assert.equal(sourceCell(hiddenColumnExcel, 2, 1).colSpan, 1);
assert.deepEqual(sourceCell(hiddenColumnExcel, 3, 1).value, { type: "number", raw: "0.125" });
assert.doesNotMatch(tableBlockToSource(hiddenColumnExcel), /Entirely hidden merge|Also hidden/);
assert.equal(clipboardToTable({ html: hiddenColumnTable.replace(' x:num="0.125"', "") }).block.cols, 4);

// A column group can define columns by span or by child <col> elements.
const groupedColumnsTable = `<table><colgroup span="2" style="width:54pt"></colgroup>
  <colgroup><col style="display:none"><col width="90"></colgroup>
  <tbody><tr><td>Metric</td><td>Band</td><td>Hidden</td><td>Result</td></tr>
  <tr><td colspan="3">Merged across hidden column</td><td x:num="0.125">12.5%</td></tr></tbody>
</table>`;
const excelWithGroupedColumns = (html) => clipboardToTable({
  html: '<html xmlns:x="urn:schemas-microsoft-com:office:excel">' + html + '</html>',
}).block;
const groupedColumns = excelWithGroupedColumns(groupedColumnsTable);
assert.deepEqual(groupedColumns.excel.columnWidths, ["54pt", "54pt", "90"]);
assert.deepEqual(groupedColumns.rows.map((row) => row.map(({ plain }) => plain)), [
  ["Metric", "Band", "Result"], ["Merged across hidden column", "", "12.5%"],
]);
assert.equal(sourceCell(groupedColumns, 1, 0).colSpan, 2);
assert.deepEqual(sourceCell(groupedColumns, 1, 2).value, { type: "number", raw: "0.125" });
assert.deepEqual(excelWithGroupedColumns(groupedColumnsTable.replaceAll("</colgroup>", "")), groupedColumns);

const collapsedColumnsFragment = `<style>
  colgroup.collapsed { visibility: collapse; width: 80px }
  col.reset { visibility: visible; width: 40px }
  col.fold { visibility: coll\\61 pse; width: 75px }
  col.fold { visibility: 'visible' !important }
  colgroup.results { width: 96px }
</style><table style="border-collapse:collapse;table-layout:fixed;width:481px">
  <colgroup class="collapsed"><col span="2"><col class="reset"></colgroup>
  <colgroup class="results"><col class="fold"><col><col width="110"></colgroup>
  <tr><td>Hidden A</td><td>Hidden B</td><td x:str>Lot</td><td>Hidden C</td>
    <td x:num="0.625" style="color:#D93025;mso-number-format:0.0%">62.5%</td><td>Control</td></tr>
  <tr><td colspan="5" x:str>Merged result</td><td>End</td></tr>
</table>`;
const collapsedColumnsBlock = clipboardToTable({ html: collapsedColumnsFragment }).block;
assert.deepEqual(collapsedColumnsBlock.rows.map((row) => row.map(({ plain }) => plain)), [
  ["Lot", "62.5%", "Control"], ["Merged result", "", "End"],
]);
const collapsedColumnsModel = excelTableFromPaste(collapsedColumnsBlock, {
  id: "collapsed-columns", rowIds: ["r0", "r1"], columnIds: ["c0", "c1", "c2"],
});
const collapsedColumnsTable = readExcelTable(serializeExcelTable(collapsedColumnsModel), collapsedColumnsModel.id);
assert.deepEqual(collapsedColumnsTable.columnWidths, { c0: "40px", c1: "96px", c2: "110" });
assert.equal(collapsedColumnsTable.rows[1].cells[0].colSpan, 2);
assert.deepEqual(collapsedColumnsTable.rows[0].cells[1].value, { type: "number", raw: "0.625" });
assert.equal(collapsedColumnsTable.rows[0].cells[1].numberFormat, "0.0%");

const inlineSlashFragment = `<table><tr>
  <td x:str="Red bold plain"><span style="color:#d93025"/>Red <b/>bold</b></span> plain</td>
  <td x:num="0.625" style="mso-number-format:0.0%"><span style="display:none"/>omit</span>62.5%</td>
</tr></table>`;
const inlineSlashBlock = clipboardToTable({ html: inlineSlashFragment }).block;
assert.deepEqual(inlineSlashBlock.rows[0].map(({ plain }) => plain), ["Red bold plain", "62.5%"]);
const inlineSlashModel = excelTableFromPaste(inlineSlashBlock, {
  id: "inline-slash", rowIds: ["r0"], columnIds: ["c0", "c1"],
});
const inlineSlashTable = readExcelTable(serializeExcelTable(inlineSlashModel), inlineSlashModel.id);
const [inlineTextCell, inlineNumberCell] = inlineSlashTable.rows[0].cells;
assert.deepEqual(inlineTextCell.value, { type: "text", raw: "Red bold plain" });
assert.deepEqual(inlineTextCell.richText[0].map(({ text, styles }) => [text, styles.color, styles["font-weight"]]), [
  ["Red ", "#d93025", undefined], ["bold", "#d93025", "bold"], [" plain", undefined, undefined],
]);
assert.deepEqual(inlineNumberCell.value, { type: "number", raw: "0.625" });
assert.equal(inlineNumberCell.numberFormat, "0.0%");

const inlineVisibilityFragment = `<style>
  .hidden-value { visibility:hidden }
  .visible-value { visibility:visible; color:#d93025; font-weight:bold }
</style><table><tr>
  <td x:str="A restored!">A <span class="hidden-value">omit <span class="visible-value">restored</span><span style="visibility:inherit"> omit</span><br></span>!</td>
  <td x:num="0.625" style="mso-number-format:0.0%"><span style="visibility:collapse">omit</span>62.5%</td>
</tr></table>`;
const inlineVisibilityBlock = clipboardToTable({ html: inlineVisibilityFragment }).block;
assert.deepEqual(inlineVisibilityBlock.rows[0].map(({ plain }) => plain), ["A restored!", "62.5%"]);
const inlineVisibilityModel = excelTableFromPaste(inlineVisibilityBlock, {
  id: "inline-visibility", rowIds: ["r0"], columnIds: ["c0", "c1"],
});
const inlineVisibilityTable = readExcelTable(serializeExcelTable(inlineVisibilityModel), inlineVisibilityModel.id);
const [visibilityTextCell, visibilityNumberCell] = inlineVisibilityTable.rows[0].cells;
assert.deepEqual(visibilityTextCell.value, { type: "text", raw: "A restored!" });
assert.deepEqual(visibilityTextCell.richText[0].map(({ text, styles }) => [text, styles.color, styles["font-weight"]]), [
  ["A ", undefined, undefined], ["restored", "#d93025", "bold"], ["!", undefined, undefined],
]);
assert.deepEqual(visibilityNumberCell.value, { type: "number", raw: "0.625" });
assert.equal(visibilityNumberCell.numberFormat, "0.0%");

const displayOverrideFragment = `<style>
  .block-run { display: flow-root block }
  .inline-run { display: inline }
</style><table><tr>
  <td x:str="A&#10;B&#10;C">A<span style="display:block;color:#d93025;font-weight:bold">B</span>C</td>
  <td>A<div class="inline-run">B</div>C</td>
  <td>A<div style="display:contents">B</div>C</td>
  <td>A<div style="display:initial">B</div>C</td>
  <td>A<span class="block-run">B</span>C</td>
  <td>A<span style="display:inline flow-root">B</span>C</td>
  <td>A<span style="display:block;visibility:hidden">omit</span>C</td>
  <td>A<span style="display:block;visibility:hidden">omit<span style="display:block;visibility:visible">B</span></span>C</td>
  <td x:num="0.625" style="mso-number-format:0.0%">6<div class="inline-run">2.</div>5%</td>
</tr></table>`;
const displayOverrideBlock = clipboardToTable({ html: displayOverrideFragment }).block;
const displayOverrideText = ["A\nB\nC", "ABC", "ABC", "ABC", "A\nB\nC", "ABC", "AC", "A\nB\nC", "62.5%"];
const displayOverrideModel = excelTableFromPaste(displayOverrideBlock, {
  id: "display-override", rowIds: ["r0"], columnIds: displayOverrideText.map((_, index) => "c" + index),
});
const displayOverrideCells = readExcelTable(serializeExcelTable(displayOverrideModel), displayOverrideModel.id).rows[0].cells;
assert.deepEqual(displayOverrideCells.map(({ displayText }) => displayText), displayOverrideText);
assert.deepEqual(displayOverrideCells[0].value, { type: "text", raw: "A\nB\nC" });
assert.deepEqual(displayOverrideCells[0].richText[1].map(({ text, styles }) => [text, styles.color, styles["font-weight"]]), [
  ["B", "#d93025", "bold"],
]);
assert.deepEqual(displayOverrideCells[8].value, { type: "number", raw: "0.625" });
assert.equal(displayOverrideCells[8].numberFormat, "0.0%");

const scriptPositionFragment = `<meta name="ProgId" content="Excel.Sheet"><style>
  td, .font6, .font7 { font-size:11pt; color:#252525; }
  .font7 { font-weight:700; }
</style><table><tr>
  <td x:str="mm2">mm<font class="font6"><sup>2</sup></font></td>
  <td>H<font class="font7"><sub><span>2</span></sub></font>O</td>
  <td x:num="0.625" style="mso-number-format:0.0%">62.5%</td>
</tr></table>`;
const scriptPositionModel = excelTableFromPaste(clipboardToTable({ html: scriptPositionFragment }).block, {
  id: "script-position", rowIds: ["r0"], columnIds: ["c0", "c1", "c2"],
});
const [squareUnit, water, unchangedPercent] = readExcelTable(
  serializeExcelTable(scriptPositionModel), scriptPositionModel.id,
).rows[0].cells;
assert.equal(squareUnit.displayText, "mm2");
assert.deepEqual(squareUnit.value, { type: "text", raw: "mm2" });
assert.deepEqual(squareUnit.richText[0].map(({ text, script }) => [text, script]), [["mm", undefined], ["2", "sup"]]);
assert.equal(water.displayText, "H2O");
assert.deepEqual(water.richText[0].map(({ text, script, styles }) => [text, script, styles["font-weight"]]), [
  ["H", undefined, undefined], ["2", "sub", "700"], ["O", undefined, undefined],
]);
assert.deepEqual(unchangedPercent.value, { type: "number", raw: "0.625" });
assert.equal(unchangedPercent.numberFormat, "0.0%");
assert.equal(unchangedPercent.richText, undefined);
const copiedScripts = copyExcelRange(scriptPositionModel, { r0: 0, r1: 0, c0: 0, c1: 1 });
assert.equal(copiedScripts.text, "mm2\tH2O");
const pastedScripts = pasteCopiedExcelRange(scriptPositionModel, "r0", "c1", copiedScripts.data).table.rows[0].cells;
assert.deepEqual(pastedScripts.slice(1).map(({ richText }) => richText), [squareUnit.richText, water.richText]);
const invalidScript = structuredClone(scriptPositionModel);
invalidScript.rows[0].cells[0].richText[0][1].script = "span";
assert.equal(serializeExcelTable(invalidScript), null);
assert.equal(readExcelTable(
  serializeExcelTable(scriptPositionModel).replace(/("script"\s*:\s*)"sup"/, '$1"span"'),
  scriptPositionModel.id,
), null);

const diagonalBorderFragment = `<meta name="ProgId" content="Excel.Sheet"><style>
  .xl65 { mso-diagonal-down:.5pt solid red; }
  .xl66 { mso-diagonal-down:.5pt dashed green; mso-diagonal-up:.5pt dashed green; }
</style><table><tr>
  <td class="xl65" x:num="0.625" style="mso-number-format:0.0%">62.5%</td>
  <td class="xl66" style="background-color:#ffd8a8">Both</td>
  <td style="mso-diagonal-up:inherit">Control</td>
  <td style="mso-diagonal-up:.5pt dot-dot-dash windowtext"></td>
  <td style="mso-diagonal-up:2.0pt double windowtext; mso-diagonal-down:3px double red"></td>
</tr></table>`;
const diagonalBorderModel = excelTableFromPaste(clipboardToTable({ html: diagonalBorderFragment }).block, {
  id: "diagonal-border", rowIds: ["r0"], columnIds: ["c0", "c1", "c2", "c3", "c4"],
});
const [downBorder, bothBorders, noBorder, blankWithBorder, doubleBorders] = readExcelTable(
  serializeExcelTable(diagonalBorderModel), diagonalBorderModel.id,
).rows[0].cells;
assert.equal(downBorder.styles["mso-diagonal-down"], ".5pt solid red");
assert.deepEqual(downBorder.value, { type: "number", raw: "0.625" });
assert.equal(downBorder.numberFormat, "0.0%");
assert.equal(bothBorders.styles["mso-diagonal-down"], ".5pt dashed green");
assert.equal(bothBorders.styles["mso-diagonal-up"], ".5pt dashed green");
assert.equal(bothBorders.styles["background-color"], "#ffd8a8");
assert.equal(noBorder.styles?.["mso-diagonal-up"], undefined);
assert.equal(blankWithBorder.displayText, "");
assert.equal(blankWithBorder.styles["mso-diagonal-up"], ".5pt dot-dot-dash windowtext");
assert.equal(doubleBorders.displayText, "");
assert.equal(doubleBorders.styles?.["mso-diagonal-up"], "2.0pt double windowtext");
assert.equal(doubleBorders.styles?.["mso-diagonal-down"], "3px double red");
const copiedDouble = copyExcelRange(diagonalBorderModel, { r0: 0, r1: 0, c0: 4, c1: 4 });
const pastedDouble = pasteCopiedExcelRange(diagonalBorderModel, "r0", "c2", copiedDouble.data);
assert.deepEqual(pastedDouble.table.rows[0].cells[2].styles, doubleBorders.styles);
const copiedDiagonals = copyExcelRange(diagonalBorderModel, { r0: 0, r1: 0, c0: 0, c1: 1 });
const pastedDiagonals = pasteCopiedExcelRange(diagonalBorderModel, "r0", "c2", copiedDiagonals.data);
assert.deepEqual(pastedDiagonals.table.rows[0].cells.slice(2, 4).map(({ styles }) => styles), [
  downBorder.styles, bothBorders.styles,
]);

const edgeBorderFragment = `<meta name="ProgId" content="Excel.Sheet"><style>
  .xl68 { border-top:none; border-right:.5pt dot-dash red; border-bottom:.5pt dot-dot-dash green;
    border-left:1.0pt dot-dash-slanted windowtext; mso-number-format:0.0%; }
</style><table><tr>
  <td class="xl68" x:num="0.625">62.5%</td>
  <td style="border-top:1pt dot-dash blue"></td>
  <td style="border-bottom:1pt dot-dash unknown(1)">Control</td>
</tr></table>`;
const edgeBorderModel = excelTableFromPaste(clipboardToTable({ html: edgeBorderFragment }).block, {
  id: "edge-border", rowIds: ["r0"], columnIds: ["c0", "c1", "c2"],
});
const [patternedEdges, blankWithEdge, invalidEdge] = readExcelTable(
  serializeExcelTable(edgeBorderModel), edgeBorderModel.id,
).rows[0].cells;
assert.deepEqual(patternedEdges.styles, {
  "border-top": "none",
  "border-right": ".5pt dot-dash red",
  "border-bottom": ".5pt dot-dot-dash green",
  "border-left": "1.0pt dot-dash-slanted windowtext",
});
assert.deepEqual(patternedEdges.value, { type: "number", raw: "0.625" });
assert.equal(patternedEdges.numberFormat, "0.0%");
assert.equal(blankWithEdge.styles["border-top"], "1pt dot-dash blue");
assert.equal(invalidEdge.styles?.["border-bottom"], undefined);
const copiedEdges = copyExcelRange(edgeBorderModel, { r0: 0, r1: 0, c0: 1, c1: 1 });
const pastedEdges = pasteCopiedExcelRange(edgeBorderModel, "r0", "c2", copiedEdges.data);
assert.deepEqual(pastedEdges.table.rows[0].cells[2].styles, blankWithEdge.styles);

const adjacentBreakFragment = `<table><tr>
  <td x:str="A&#10;&#10;B&#10;C">A<br><div><b style="color:#d93025">B</b></div>C</td>
  <td>A<div>B</div><br>C</td>
  <td>A<div>B<br></div>C</td>
  <td>A<div><br>B</div>C</td>
  <td>A<div></div>C</td>
  <td>A<div> </div>C</td>
  <td>A<div><br></div>C</td>
  <td>A<br><div><br>B</div>C</td>
  <td>A<div>B</div> <div>C</div>D</td>
  <td x:num="0.625" style="mso-number-format:0.0%">62.5%</td>
</tr></table>`;
const adjacentBreakText = [
  "A\n\nB\nC", "A\nB\n\nC", "A\nB\n\nC", "A\n\nB\nC", "A\nC",
  "A\nC", "A\n\n\nC", "A\n\n\nB\nC", "A\nB\nC\nD", "62.5%",
];
const adjacentBreakModel = excelTableFromPaste(clipboardToTable({ html: adjacentBreakFragment }).block, {
  id: "adjacent-break", rowIds: ["r0"], columnIds: adjacentBreakText.map((_, index) => "c" + index),
});
const adjacentBreakCells = readExcelTable(serializeExcelTable(adjacentBreakModel), adjacentBreakModel.id).rows[0].cells;
assert.deepEqual(adjacentBreakCells.map(({ displayText }) => displayText), adjacentBreakText);
assert.deepEqual(adjacentBreakCells[0].value, { type: "text", raw: "A\n\nB\nC" });
assert.deepEqual(adjacentBreakCells[0].richText[2].map(({ text, styles }) => [text, styles.color, styles["font-weight"]]), [
  ["B", "#d93025", "bold"],
]);
assert.deepEqual(adjacentBreakCells[9].value, { type: "number", raw: "0.625" });
assert.equal(adjacentBreakCells[9].numberFormat, "0.0%");

const hiddenWhitespaceFragment = `<table><tr>
  <td x:str="A  B" style="white-space:normal">A <span style="visibility:hidden">omit</span> <b style="color:#d93025">B</b></td>
  <td>A <span style="visibility:hidden"> </span> B</td>
  <td>A<span style="visibility:hidden"> omit </span> B</td>
  <td style="white-space:nowrap"><span style="visibility:hidden">omit</span> B</td>
  <td>A <span style="visibility:hidden">omit</span></td>
  <td>A <div style="visibility:hidden">omit</div> B</td>
  <td>A<span style="visibility:hidden"><br></span> B</td>
  <td style="white-space:pre-wrap">A <span style="visibility:hidden">omit <br>more</span> B</td>
  <td x:num="0.625" style="mso-number-format:0.0%"><span style="visibility:hidden;color:blue">omit</span>62.5%</td>
</tr></table>`;
const hiddenWhitespace = clipboardToTable({ html: hiddenWhitespaceFragment }).block;
const visibleWhitespaceText = ["A  B", "A B", "AB", " B", "A ", "AB", "AB", "A  B", "62.5%"];
assert.deepEqual(hiddenWhitespace.rows[0].map(({ plain }) => plain), visibleWhitespaceText);
const hiddenWhitespaceModel = excelTableFromPaste(hiddenWhitespace, {
  id: "hidden-whitespace", rowIds: ["r0"], columnIds: visibleWhitespaceText.map((_, index) => "c" + index),
});
const hiddenWhitespaceTable = readExcelTable(serializeExcelTable(hiddenWhitespaceModel), hiddenWhitespaceModel.id);
const hiddenWhitespaceCells = hiddenWhitespaceTable.rows[0].cells;
assert.deepEqual(hiddenWhitespaceCells.map(({ displayText }) => displayText), visibleWhitespaceText);
assert.deepEqual(hiddenWhitespaceCells[0].value, { type: "text", raw: "A  B" });
assert.deepEqual(hiddenWhitespaceCells[0].richText[0].map(({ text, styles }) => [text, styles.color, styles["font-weight"]]), [
  ["A  ", undefined, undefined], ["B", "#d93025", "bold"],
]);
assert.deepEqual(hiddenWhitespaceCells[8].value, { type: "number", raw: "0.625" });
assert.equal(hiddenWhitespaceCells[8].numberFormat, "0.0%");
assert.equal(hiddenWhitespaceCells[8].richText, undefined);

const hiddenBlockFragment = `<table><tr>
  <td x:str="AB">A<div style="visibility:hidden">omit</div>B</td>
  <td x:str="ArestoredB">A<div style="visibility:hidden">omit<span style="visibility:visible;color:#d93025;font-weight:bold">restored</span></div>B</td>
  <td x:str="A&#10;restored&#10;B">A<div style="visibility:hidden">omit<div style="visibility:visible">restored</div></div>B</td>
  <td x:num="0.625" style="mso-number-format:0.0%"><div style="visibility:hidden">omit</div>62.5%</td>
</tr></table>`;
const hiddenBlock = clipboardToTable({ html: hiddenBlockFragment }).block;
assert.deepEqual(hiddenBlock.rows[0].map(({ plain }) => plain), ["AB", "ArestoredB", "A\nrestored\nB", "62.5%"]);
const hiddenBlockModel = excelTableFromPaste(hiddenBlock, {
  id: "hidden-block", rowIds: ["r0"], columnIds: ["c0", "c1", "c2", "c3"],
});
const hiddenBlockTable = readExcelTable(serializeExcelTable(hiddenBlockModel), hiddenBlockModel.id);
const [unbroken, restoredInline, restoredBlock, unaffectedNumber] = hiddenBlockTable.rows[0].cells;
assert.equal(unbroken.displayText, "AB");
assert.deepEqual(unbroken.value, { type: "text", raw: "AB" });
assert.equal(restoredInline.displayText, "ArestoredB");
assert.deepEqual(restoredInline.richText[0].map(({ text, styles }) => [text, styles.color, styles["font-weight"]]), [
  ["A", undefined, undefined], ["restored", "#d93025", "bold"], ["B", undefined, undefined],
]);
assert.equal(restoredBlock.displayText, "A\nrestored\nB");
assert.deepEqual(unaffectedNumber.value, { type: "number", raw: "0.625" });
assert.equal(unaffectedNumber.numberFormat, "0.0%");

const cellVisibilityFragment = `<style>
  .hidden-root { visibility:hidden }
  .shown { visibility:visible; color:#d93025; font-weight:bold }
</style><div class="hidden-root"><table>
  <tbody><tr style="visibility:inherit">
    <td colspan="2" x:num="123">Hidden number</td>
    <td x:str="Hidden source">Hidden <span class="shown">restored</span></td>
    <td style="visibility:initial;mso-number-format:0.0%" x:num="0.625">62.5%</td>
  </tr><tr style="visibility:visible">
    <td style="visibility:hidden" x:str="Hidden cell">Hidden cell</td>
    <td style="visibility:collapse" x:num="456">Hidden collapse</td>
    <td x:str>Control</td><td>End</td>
  </tr></tbody>
</table></div>`;
const cellVisibilityModel = excelTableFromPaste(
  clipboardToTable({ html: cellVisibilityFragment }).block,
  { id: "cell-visibility", rowIds: ["r0", "r1"], columnIds: ["c0", "c1", "c2", "c3"] },
);
const cellVisibilityTable = readExcelTable(serializeExcelTable(cellVisibilityModel), cellVisibilityModel.id);
assert.deepEqual(cellVisibilityTable.rows.map((row) => row.cells.map((cell) => cell?.displayText ?? "")), [
  ["", "", "restored", "62.5%"], ["", "", "Control", "End"],
]);
const [[hiddenMerged, , restoredText, restoredNumber], [hiddenCell, collapsedCell, controlCell]] =
  cellVisibilityTable.rows.map((row) => row.cells);
assert.equal(hiddenMerged.colSpan, 2);
for (const cell of [hiddenMerged, restoredText, hiddenCell, collapsedCell]) assert.equal(cell.value, null);
assert.deepEqual(restoredText.richText[0].map(({ text, styles }) => [text, styles.color, styles["font-weight"]]), [
  ["restored", "#d93025", "bold"],
]);
assert.deepEqual(restoredNumber.value, { type: "number", raw: "0.625" });
assert.equal(restoredNumber.numberFormat, "0.0%");
assert.deepEqual(controlCell.value, { type: "text", raw: "Control" });

const collapsedRowsFragment = `<style>
  tbody.fold { visibility: collapse }
  tr.fold { visibility: coll\\61 pse }
  tr.fold { visibility: 'visible' !important }
</style><table>
  <tbody class="fold">
    <tr><td colspan="4">Hidden group</td></tr>
    <tr style="visibility:visible"><td>Hidden group override</td></tr>
  </tbody>
  <tbody>
    <tr height="24"><td rowspan="3" x:str>Batch A</td><td>Start</td></tr>
    <tr class="fold" height="80"><td>Hidden row</td></tr>
    <tr height="36"><td x:num="0.625" style="color:#D93025;mso-number-format:0.0%">62.5%</td></tr>
  </tbody>
  <tbody>
    <tr class="fold"><td rowspan="2">Hidden anchor</td><td>Hidden value</td></tr>
    <tr><td>Still aligned</td></tr>
  </tbody>
  <tfoot><tr class="fold" style="visibility:visible"><td>Control</td><td>End</td></tr></tfoot>
</table>`;
const collapsedRowsBlock = clipboardToTable({ html: collapsedRowsFragment }).block;
assert.deepEqual(collapsedRowsBlock.rows.map((row) => row.map(({ plain }) => plain)), [
  ["Batch A", "Start"], ["Batch A", "62.5%"], ["", "Still aligned"], ["Control", "End"],
]);
const collapsedRowsModel = excelTableFromPaste(collapsedRowsBlock, {
  id: "collapsed-rows", rowIds: ["r0", "r1", "r2", "r3"], columnIds: ["c0", "c1"],
});
const collapsedRowsTable = readExcelTable(serializeExcelTable(collapsedRowsModel), collapsedRowsModel.id);
assert.deepEqual(collapsedRowsTable.rows.map((row) => row.height), ["24", "36", null, null]);
assert.equal(collapsedRowsTable.rows[0].cells[0].rowSpan, 2);
assert.deepEqual(collapsedRowsTable.rows[1].cells[1].value, { type: "number", raw: "0.625" });
assert.equal(collapsedRowsTable.rows[1].cells[1].numberFormat, "0.0%");

const inheritedCollapseFragment = `<style>
  .wrapper { visibility: collapse }
  tbody.restore { visibility: initial }
  colgroup.restore { visibility: visible }
</style><div class="wrapper">
  <table style="visibility:inherit">
    <colgroup class="restore" span="2"></colgroup>
    <colgroup style="visibility:inherit"></colgroup>
    <thead><tr style="visibility:visible"><td>Hidden inherited header</td><td>Hidden</td></tr></thead>
    <tbody style="visibility:unset"><tr><td>Hidden inherited body</td><td>Hidden</td></tr></tbody>
    <tbody class="restore">
      <tr style="height:24px"><td rowspan="2" x:str="Batch A">Batch A</td><td>Start</td><td>Hidden column</td></tr>
      <tr style="height:36px;visibility:inherit"><td x:num="0.625" style="color:#d93025;mso-number-format:0.0%">62.5%</td><td>Hidden column</td></tr>
    </tbody>
    <tr style="visibility:visible"><td>Hidden implicit body</td><td>Hidden</td></tr>
    <tfoot style="visibility:visible"><tr style="visibility:unset"><td>Control</td><td>End</td><td>Hidden column</td></tr></tfoot>
  </table>
</div>`;
const inheritedCollapseBlock = clipboardToTable({ html: inheritedCollapseFragment }).block;
assert.deepEqual(inheritedCollapseBlock.rows.map((row) => row.map(({ plain }) => plain)), [
  ["Batch A", "Start"], ["Batch A", "62.5%"], ["Control", "End"],
]);
const inheritedCollapseModel = excelTableFromPaste(inheritedCollapseBlock, {
  id: "inherited-collapse", rowIds: ["r0", "r1", "r2"], columnIds: ["c0", "c1"],
});
const inheritedCollapseTable = readExcelTable(serializeExcelTable(inheritedCollapseModel), inheritedCollapseModel.id);
assert.deepEqual(inheritedCollapseTable.rows.map((row) => row.height), ["24px", "36px", null]);
assert.equal(inheritedCollapseTable.rows[0].cells[0].rowSpan, 2);
assert.deepEqual(inheritedCollapseTable.rows[1].cells[1].value, { type: "number", raw: "0.625" });
assert.equal(inheritedCollapseTable.rows[1].cells[1].numberFormat, "0.0%");

// Excel rowspans include hidden worksheet rows in the HTML geometry.
const hiddenRowsExcel = clipboardToTable({ html: `
  <html xmlns:x="urn:schemas-microsoft-com:office:excel">
  <style>.hidden{display:none}.pattern{background:#DACA66;mso-pattern:#BB5522 diag-cross}</style>
  <table><col><col style="display:none"><col>
    <tr height="24"><td class="pattern" rowspan="3" colspan="2">Visible anchor</td><td>First</td></tr>
    <tr class="hidden"><td>Hidden row value</td></tr>
    <tr height="36"><td>Second</td></tr>
    <tr class="hidden"><td rowspan="2" class="pattern">Hidden anchor</td><td colspan="2">Hidden row value</td></tr>
    <tr height="42"><td>Hidden column value</td><td>Third</td></tr>
    <tr class="hidden"><td rowspan="2">Entirely hidden merge</td></tr>
    <tr class="hidden"><td colspan="6">Hidden row value</td></tr>
    <tr><td style="background:yellow;mso-pattern:black none">After merges</td>
      <td></td><td style="mso-pattern:url(invalid) diag-cross">Fourth</td></tr>
  </table></html>` }).block;
assert.deepEqual(hiddenRowsExcel.rows.map((row) => row.map(({ plain }) => plain)), [
  ["Visible anchor", "First"], ["Visible anchor", "Second"], ["Hidden anchor", "Third"], ["After merges", "Fourth"],
]);
assert.deepEqual(hiddenRowsExcel.excel.rowHeights, ["24", "36", "42", null]);
assert.equal(hiddenRowsExcel.merged, 1);
assert.equal(sourceCell(hiddenRowsExcel, 0, 0).rowSpan, 2);
assert.equal(sourceCell(hiddenRowsExcel, 0, 0).colSpan, 1);
assert.equal(sourceCell(hiddenRowsExcel, 1, 0), undefined);
assert.equal(sourceCell(hiddenRowsExcel, 2, 0).rowSpan, 1);
assert.equal(hiddenRowsExcel.rows[2][0].repeated, false);
assert.equal(sourceCell(hiddenRowsExcel, 0, 0).styles["background-color"], "#DACA66");
assert.deepEqual(sourceCell(hiddenRowsExcel, 2, 0).fillPattern, { pattern: "diag-cross", foreground: "#BB5522" });
assert.equal(sourceCell(hiddenRowsExcel, 3, 0).fillPattern, undefined);
assert.equal(sourceCell(hiddenRowsExcel, 3, 1).fillPattern, undefined);
assert.doesNotMatch(tableBlockToSource(hiddenRowsExcel), /Entirely hidden merge|Hidden (?:row|column) value/);

// Hidden sections have no rendered rows or columns, but still separate implicit bodies.
const hiddenSections = `<style>.hidden{display:none}</style><table>
  <thead class="hidden"><tr><th colspan="5">Hidden header</th></tr></thead>
  <tr><td rowspan="0">Metric</td><td>Result</td></tr>
  <tbody class="hidden"><tr><td rowspan="0" colspan="4">Hidden body</td></tr>
    <tr style="display:table-row"><td>Hidden child</td></tr></tbody>
  <tr><td>Visible</td><td x:num="0.125">12.5%</td></tr>
  <tfoot style="display:none"><tr><td colspan="6">Hidden footer</td></tr></tfoot>
</table>`;
for (const html of [hiddenSections.replace(' x:num="0.125"', ""), `<html xmlns:x="urn:schemas-microsoft-com:office:excel">${hiddenSections}</html>`]) {
  const block = clipboardToTable({ html }).block;
  assert.equal(block.cols, 2);
  assert.deepEqual(block.rows.map((row) => row.map(({ plain }) => plain)), [
    ["Metric", "Result"], ["Visible", "12.5%"],
  ]);
  assert.equal(block.merged, 0);
  assert.doesNotMatch(tableBlockToSource(block), /Hidden/);
  if (block.excel) assert.deepEqual(sourceCell(block, 1, 1).value, { type: "number", raw: "0.125" });
}

// The HTML hidden attribute supplies a default display value that CSS may override.
const hiddenAttributeTable = `<style>.shown{display:table-row-group}</style><table>
  <thead hidden><tr><th colspan="5">Hidden header</th></tr></thead>
  <tbody hidden="false"><tr><td colspan="4">Hidden body</td></tr></tbody>
  <tbody hidden class="shown">
    <tr><td>Metric</td><td>Result</td><td hidden>Hidden cell</td></tr>
    <tr hidden><td colspan="6">Hidden row</td></tr>
    <tr hidden style="display:table-row"><td>Visible</td><td x:num="0.125">12.5%</td></tr>
  </tbody>
</table>`;
for (const html of [hiddenAttributeTable.replace(' x:num="0.125"', ""), `<html xmlns:x="urn:schemas-microsoft-com:office:excel">${hiddenAttributeTable}</html>`]) {
  const block = clipboardToTable({ html }).block;
  assert.equal(block.cols, 2);
  assert.deepEqual(block.rows.map((row) => row.map(({ plain }) => plain)), [
    ["Metric", "Result"], ["Visible", "12.5%"],
  ]);
  assert.doesNotMatch(tableBlockToSource(block), /Hidden/);
  if (block.excel) assert.deepEqual(sourceCell(block, 1, 1).value, { type: "number", raw: "0.125" });
}

// Excel's web export also uses colspans for text overflow and compressed runs of blank cells.
const layoutSpans = `<table><col><col style="display:none"><col><col>
  <tr><td>Group</td><td></td><td>Value</td><td>End</td></tr>
  <tr><td colspan="3" style="mso-ignore:colspan">Overflow text</td><td>Right</td></tr>
  <tr><td colspan="3" style="mso-ignore:padding">True merge</td><td>Right</td></tr>
  <tr><td colspan="2" style="mso-ignore:colspan"></td><td>After blanks</td><td>Right</td></tr>
  <tr><td>Left</td><td colspan="2" style="mso-ignore:colspan">Hidden overflow</td><td>Right</td></tr>
</table>`;
const layoutSpanExcel = clipboardToTable({
  html: '<html xmlns:x="urn:schemas-microsoft-com:office:excel">' + layoutSpans + '</html>',
}).block;
assert.deepEqual(layoutSpanExcel.rows.map((row) => row.map(({ plain }) => plain)), [
  ["Group", "Value", "End"], ["Overflow text", "", "Right"], ["True merge", "", "Right"],
  ["", "After blanks", "Right"], ["Left", "", "Right"],
]);
assert.equal(layoutSpanExcel.merged, 1);
assert.equal(sourceCell(layoutSpanExcel, 1, 0).colSpan, 1);
assert.equal(sourceCell(layoutSpanExcel, 1, 0).overflowRight, 1);
assert.equal(sourceCell(layoutSpanExcel, 2, 0).colSpan, 2);
assert.equal(sourceCell(layoutSpanExcel, 2, 0).overflowRight, undefined);
assert.equal(sourceCell(layoutSpanExcel, 3, 0).overflowRight, undefined);
assert.equal(sourceCell(layoutSpanExcel, 3, 1).displayText, "After blanks");
assert.doesNotMatch(tableBlockToSource(layoutSpanExcel), /Hidden overflow/);
assert.equal(clipboardToTable({ html: layoutSpans }).block.merged, 4);

const centerAcrossExcel = clipboardToTable({ html: `
  <meta name="ProgId" content="Excel.Sheet">
  <style>.label{text-align:center-across;mso-number-format:"0.0%"}</style>
  <table><col style="width:75pt"><col style="display:none"><col span="2" style="width:75pt">
    <tr><td class="label" align="center" colspan="3" x:num="0.125"
      style="mso-ignore:colspan">12.5%</td><td>Next</td></tr>
  </table>`,
}).block;
assert.deepEqual(centerAcrossExcel.rows[0].map(cell => cell.plain), ["12.5%", "", "Next"]);
assert.equal(centerAcrossExcel.merged, 0);
assert.equal(sourceCell(centerAcrossExcel, 0, 0).colSpan, 1);
assert.equal(sourceCell(centerAcrossExcel, 0, 0).overflowRight, 1);
assert.equal(sourceCell(centerAcrossExcel, 0, 0).styles["text-align"], "center-across");
assert.deepEqual(sourceCell(centerAcrossExcel, 0, 0).value, { type: "number", raw: "0.125" });

const customExcel = clipboardToTable({ html: `
  <style>br{mso-data-placement:same-cell}td{mso-number-format:General}</style>
  <table><colgroup><col span="2" width="88"></colgroup>
    <tr height="24"><td x:num="0.125" style='mso-number-format:"0.0%;[Red]-0.0%";
      vertical-align:middle; border-bottom:.5pt solid windowtext; text-indent:2pt;
      mso-rotate:45; background-image:url(https://invalid.example)'>12.5%</td>
    <td x:str="0017" style='color:var(--external);font-family:url(evil)'>0017</td></tr>
    <tr><td x:num>1,234</td><td x:num>1.234</td></tr>
  </table>` }).block;
assert.deepEqual(customExcel.excel.columnWidths, ["88", "88"]);
assert.deepEqual(customExcel.excel.rowHeights, ["24", null]);
assert.equal(sourceCell(customExcel, 0, 0).numberFormat, '"0.0%;[Red]-0.0%"');
assert.deepEqual(sourceCell(customExcel, 0, 0).styles, {
  "border-bottom": ".5pt solid windowtext",
  "vertical-align": "middle",
  "text-indent": "2pt",
  "mso-rotate": "45",
});
assert.deepEqual(sourceCell(customExcel, 0, 1).value, { type: "text", raw: "0017" });
assert.deepEqual(sourceCell(customExcel, 0, 1).styles, {});
assert.equal(sourceCell(customExcel, 1, 0).value, null);
assert.equal(sourceCell(customExcel, 1, 1).value, null);
assert.deepEqual(customExcel.excel.numberSeparators, { decimal: null, thousands: null });

// Excel's General alignment is not a CSS keyword. The exported HTML align attribute
// supplies the rendered direction without changing the legacy GFM projection.
const alignedExcel = clipboardToTable({ html: String.raw`
  <head><meta name="Generator" content="Microsoft Excel 15">
  <style>td{text-align:general}.center{text-align:center}</style></head>
  <table style='mso-displayed-decimal-separator:"\,";mso-displayed-thousand-separator:"\."'>
    <tr><td>Heading</td><td>Summary</td></tr>
    <tr><td align="RIGHT">12,5%</td><td class="center" align="right">LOT-TEST-001</td></tr>
  </table>` }).block;
assert.equal(sourceCell(alignedExcel, 0, 0).styles["text-align"], "general");
assert.equal(sourceCell(alignedExcel, 1, 0).styles["text-align"], "right");
assert.equal(sourceCell(alignedExcel, 1, 0).displayText, "12,5%");
assert.equal(sourceCell(alignedExcel, 1, 0).value, null);
assert.equal(sourceCell(alignedExcel, 1, 1).styles["text-align"], "center");
assert.deepEqual(alignedExcel.aligns, ["", "center"]);
assert.deepEqual(alignedExcel.excel.numberSeparators, {
  decimal: String.raw`"\,"`, thousands: String.raw`"\."`,
});

// Excel exports mixed cell fonts as class-based <font> elements, including Office-only double underline.
const mixedExcel = clipboardToTable({ html: `
  <head><meta name=Generator content="Microsoft Excel 15"></head>
  <style>
    td { color:black; font-size:11.0pt; font-weight:400; text-decoration:none }
    .xl65 { color:#12265B; font-weight:700 }
    .font0 { color:black; font-weight:400 }
    .font7 { color:black; font-weight:400; font-family:Arial,sans-serif; font-size:16.0pt; font-style:italic }
    .font8 { color:black; font-weight:400; text-decoration:underline; text-underline-style:double }
  </style>
  <table><tr><td class=xl65>LOT<font class=font0>-</font><font class=font7>TEST</font><font
    class=font0>-001<br></font><font class=font8><s>READY</s></font></td>
    <td>Same <span style="color:var(--external);font-family:url(evil)">font</span></td></tr></table>
` }).block;
const mixedCell = sourceCell(mixedExcel, 0, 0);
assert.equal(mixedCell.displayText, "LOT-TEST-001\nREADY");
assert.deepEqual(mixedCell.richText.map((line) => line.map((run) => run.text)), [["LOT", "-", "TEST", "-001"], ["READY"]]);
assert.equal(mixedCell.richText[0][0].styles.color, "#12265B");
assert.equal(mixedCell.richText[0][0].styles["font-weight"], "700");
assert.equal(mixedCell.richText[0][1].styles.color, "black");
assert.equal(mixedCell.richText[0][1].styles["font-weight"], "400");
assert.equal(mixedCell.richText[0][2].styles["font-family"], "Arial,sans-serif");
assert.equal(mixedCell.richText[0][2].styles["font-size"], "16.0pt");
assert.equal(mixedCell.richText[1][0].styles["text-decoration-line"], "underline line-through");
assert.equal(mixedCell.richText[1][0].styles["text-underline-style"], "double");
assert.equal(sourceCell(mixedExcel, 0, 1).richText, undefined);

const accountingExcel = clipboardToTable({ html: `
  <meta name=ProgId content=Excel.Sheet>
  <style>
    .accounting { text-decoration:underline; text-underline-style:double-accounting; mso-number-format:"0.0%" }
    .single { text-decoration:underline; text-underline-style:SINGLE-ACCOUNTING }
  </style>
  <table><tr><td class=accounting x:num=0.125>12.5%</td><td>Net <font class=single>reading</font></td></tr></table>
` }).block;
const accountingValue = sourceCell(accountingExcel, 0, 0);
assert.equal(accountingValue.styles["text-underline-style"], "double-accounting");
assert.deepEqual(accountingValue.value, { type: "number", raw: "0.125" });
assert.equal(accountingValue.displayText, "12.5%");
assert.match(accountingValue.numberFormat, /0.*0%/);
assert.equal(sourceCell(accountingExcel, 0, 1).richText[0][1].styles["text-underline-style"], "single-accounting");

for (const block of [eb, hiddenColumnExcel, hiddenRowsExcel, layoutSpanExcel, centerAcrossExcel, customExcel, alignedExcel, mixedExcel, accountingExcel]) {
  const ids = {
    id: "sheet-test",
    rowIds: block.rows.map((_, index) => "r" + index),
    columnIds: Array.from({ length: block.cols }, (_, index) => "c" + index),
  };
  const model = excelTableFromPaste(block, ids);
  assert.ok(model);
  const stored = serializeExcelTable(model);
  assert.ok(stored);
  const reopened = readExcelTable(stored, ids.id);
  assert.deepEqual(reopened.rows.map(row => row.id), ids.rowIds);
  assert.deepEqual(reopened.columns, ids.columnIds);
  assert.deepEqual(reopened.rows.map(row => row.height), block.excel.rowHeights);
  assert.deepEqual(reopened.columns.map(id => reopened.columnWidths[id] ?? null), block.excel.columnWidths);
  assert.deepEqual(reopened.numberSeparators, block.excel.numberSeparators);
  const cells = reopened.rows.flatMap((row, r) => row.cells.flatMap((cell, c) => cell ? [{ row: r, col: c, ...cell }] : []));
  assert.deepEqual(cells, JSON.parse(JSON.stringify(block.excel.cells)));
}
assert.equal(excelTableFromPaste(eb, { id: "test", rowIds: [], columnIds: [] }), null);
assert.equal(excelTableFromPaste(eb, {
  id: "test", rowIds: ["r1", "r1", "r3", "r4"], columnIds: ["c1", "c2", "c3", "c4"],
}), null);
assert.equal(excelTableFromPaste(tsvToBlock("왼쪽\t오른쪽"), {
  id: "test", rowIds: ["r1"], columnIds: ["c1", "c2"],
}), null);
assert.equal(mixedExcel.rows[0][0].plain, mixedCell.displayText);

const clippedExcel = clipboardToTable({ html: `
  <html xmlns:x="urn:schemas-microsoft-com:office:excel"><table>
    <tr><td colspan="70" rowspan="1000">Merged</td><td>Outside</td></tr><tr><td>Outside</td></tr>
  </table></html>` }).block;
assert.equal(clippedExcel.cols, PASTE_LIMITS.cols);
assert.equal(clippedExcel.excel.cells.length, 1);
assert.equal(sourceCell(clippedExcel, 0, 0).colSpan, clippedExcel.cols);
assert.equal(sourceCell(clippedExcel, 0, 0).rowSpan, clippedExcel.rows.length);

// Row groups end a positive rowspan and define the extent of rowspan="0".
const groupedHtml = `<table>
  <thead><tr><th rowspan="9">Heading</th><th>Unit</th></tr></thead>
  <tbody>
    <tr><td rowspan="0">Batch A</td><td>001</td></tr>
    <tr><td>002</td></tr>
  </tbody>
  <tbody><tr><td>Batch B</td><td>003</td></tr></tbody>
  <tfoot><tr><td>Total</td><td>3</td></tr></tfoot>
</table>`;
const grouped = clipboardToTable({ html: groupedHtml }).block;
assert.deepEqual(grouped.rows.map((row) => row.map((cell) => cell.plain)), [
  ["Heading", "Unit"], ["Batch A", "001"], ["Batch A", "002"], ["Batch B", "003"], ["Total", "3"],
]);
assert.equal(grouped.merged, 1);
assert.equal(grouped.truncated, null);

const groupedExcelHtml = groupedHtml.replace(
  '<tr><td>002</td></tr>',
  '<tr style="display:none"><td>Hidden</td></tr><tr><td x:num="2">002</td></tr>',
);
const groupedExcel = clipboardToTable({
  html: `<html xmlns:x="urn:schemas-microsoft-com:office:excel">${groupedExcelHtml}</html>`,
}).block;
assert.equal(groupedExcel.rows.length, 5);
assert.equal(groupedExcel.cols, 2);
assert.equal(groupedExcel.merged, 1);
assert.equal(sourceCell(groupedExcel, 0, 0).rowSpan, 1);
assert.equal(sourceCell(groupedExcel, 1, 0).rowSpan, 2);
assert.equal(sourceCell(groupedExcel, 2, 1).displayText, "002");
assert.deepEqual(sourceCell(groupedExcel, 2, 1).value, { type: "number", raw: "2" });
assert.equal(sourceCell(groupedExcel, 3, 0).displayText, "Batch B");

// Only HTML ASCII whitespace before the count is ignored.
const malformedSpanFragment = String.raw`<table>
  <colgroup><col span="&nbsp;2" width="70"><col width="90"></colgroup>
  <tbody>
    <tr><td rowspan="&nbsp;0">A</td><td colspan="&nbsp;2">nm</td></tr>
    <tr><td x:num="0.625" style="mso-number-format:0.0%;color:#d93025">62.5%</td><td x:str="007">007</td></tr>
    <tr><td rowspan="&#9;+0">B</td><td>1</td></tr>
    <tr><td>2</td></tr>
  </tbody>
</table>`;
const malformedSpanBlock = clipboardToTable({ html: malformedSpanFragment }).block;
assert.deepEqual(malformedSpanBlock.excel.columnWidths, ["70", "90"]);
assert.deepEqual(malformedSpanBlock.rows.map((row) => row.map(({ plain }) => plain)), [
  ["A", "nm"], ["62.5%", "007"], ["B", "1"], ["B", "2"],
]);
assert.deepEqual(clipboardToTable({ html: malformedSpanFragment.replace("&#9;+0", "-0") }).block, malformedSpanBlock);
const malformedSpanModel = excelTableFromPaste(malformedSpanBlock, {
  id: "span-counts", rowIds: ["r0", "r1", "r2", "r3"], columnIds: ["c0", "c1"],
});
const malformedSpanRows = readExcelTable(serializeExcelTable(malformedSpanModel), malformedSpanModel.id).rows;
assert.deepEqual(malformedSpanRows[1].cells.map(({ value }) => value), [
  { type: "number", raw: "0.625" }, { type: "text", raw: "007" },
]);
assert.equal(malformedSpanRows[1].cells[0].numberFormat, "0.0%");
assert.equal(malformedSpanRows[1].cells[0].styles.color, "#d93025");

// Older table exports can place the footer before the body. Match table.rows order.
const sectionOrder = (html) => {
  const head = html.match(/<thead>[\s\S]*?<\/thead>/)[0];
  const foot = html.match(/<tfoot>[\s\S]*?<\/tfoot>/)[0];
  return html.replace(head, "").replace(foot, "").replace("<table>", "<table>" + foot).replace("</table>", head + "</table>");
};
assert.deepEqual(clipboardToTable({ html: sectionOrder(groupedHtml) }).block, grouped);
assert.deepEqual(clipboardToTable({
  html: `<html xmlns:x="urn:schemas-microsoft-com:office:excel">${sectionOrder(groupedExcelHtml)}</html>`,
}).block, groupedExcel);

const implicitGroups = clipboardToTable({ html: `<table>
  <tr><td rowspan="0">Before</td><td>1</td></tr>
  <tfoot><tr><td>Total</td><td>3</td></tr></tfoot>
  <tr><td>After</td><td>2</td></tr>
</table>` }).block;
assert.deepEqual(implicitGroups.rows.map((row) => row.map((cell) => cell.plain)), [
  ["Before", "1"], ["After", "2"], ["Total", "3"],
]);

// HTML clipboard tables can omit the cell, row and row group end tags.
const optionalTableTags = (html) => html.replace(/<\/(?:t[dh]|tr|thead|tbody|tfoot)>/g, "");
assert.deepEqual(clipboardToTable({ html: optionalTableTags(groupedHtml) }).block, grouped);
assert.deepEqual(clipboardToTable({
  html: `<html xmlns:x="urn:schemas-microsoft-com:office:excel">${optionalTableTags(groupedExcelHtml)}</html>`,
}).block, groupedExcel);

const tableWithTrailingSlashes = `
<table/><tbody/><tr/><th/>Lot<td class=keep style="color:#D93025" x:str=LOT-A/>LOT-A/
<tr><th>Yield<td x:num=0.625 style="mso-number-format:0.0%" />62.5%</table>`;
const slashRows = [["Lot", "LOT-A/"], ["Yield", "62.5%"]];
assert.deepEqual(clipboardToTable({ html: tableWithTrailingSlashes }).block.rows
  .map((row) => row.map(({ plain }) => plain)), slashRows);
const slashPaste = planPaste({
  html: `<html xmlns:x="urn:schemas-microsoft-com:office:excel">${tableWithTrailingSlashes}</html>`,
  keepSingleExcelCell: true,
});
assert.equal(slashPaste.kind, "table");
assert.deepEqual(slashPaste.block.rows.map((row) => row.map(({ plain }) => plain)), slashRows);
assert.deepEqual(sourceCell(slashPaste.block, 0, 1).value, { type: "text", raw: "LOT-A/" });
assert.equal(sourceCell(slashPaste.block, 0, 1).styles.color, "#D93025");
assert.deepEqual(sourceCell(slashPaste.block, 1, 1).value, { type: "number", raw: "0.625" });
assert.equal(sourceCell(slashPaste.block, 1, 1).numberFormat, "0.0%");

// Rowspans contribute to the original width even where no output cells are retained.
const beforeRowLimit = "<tr><td>Sample</td></tr>".repeat(PASTE_LIMITS.rows - 1);
const clippedRowspan = clipboardToTable({ html: `<table>${beforeRowLimit}
  <tr><td rowspan="2">Group</td></tr>
  <tr><td>Value</td><td>Unit</td></tr>
  <tr><td>Sample</td><td>Value</td><td>Unit</td></tr>
</table>` }).block;
assert.deepEqual(clippedRowspan.truncated, { rows: 1002, cols: 3, keptRows: 1000, keptCols: 3 });
assert.deepEqual(clippedRowspan.rows.at(-1).map((cell) => cell.plain), ["Group", "", ""]);

const clippedHiddenRowspan = clipboardToTable({ html: `
<html xmlns:x="urn:schemas-microsoft-com:office:excel">
<table><col><col style="display:none"><col><col>${beforeRowLimit}
  <tr><td>Last kept</td></tr>
  <tr style="display:none"><td colspan="2" rowspan="2">Hidden anchor</td></tr>
  <tr><td>Value</td><td>Unit</td></tr>
  <tr><td>After span</td></tr>
</table></html>` }).block;
assert.deepEqual(clippedHiddenRowspan.truncated, { rows: 1002, cols: 3, keptRows: 1000, keptCols: 3 });
assert.equal(clippedHiddenRowspan.excel.cells.at(-1).displayText, "Last kept");
assert.equal(clippedHiddenRowspan.excel.columnWidths.length, 3);


const NL = "\n";
const source = tableBlockToSource(eb, { format: true, eol: NL });
const parsed = parseNoteTable(source);
assert.equal(writeNoteTable(parsed), source); // untouched: byte identical
assert.equal(parsed.width, 4);
assert.equal(parsed.rows.length, 4);
assert.equal(parsed.alignments[1], "---:");
assert.equal(parsed.alignments[3], ":---:");
assert.equal(cellText(parsed.rows[2].cells[0]), "a|b"); // pipe escaped in the file, plain again in the cell
assert.ok(source.includes("a\\|b"));
assert.ok(source.includes("첫 줄<br>둘째 줄"));
assert.equal(source.split(NL).length, 5); // no line break leaked out of a cell
assert.equal(cellPlain(parsed.rows[1].cells[0]), "EQ-A01");
assert.equal(cellPlain(parsed.rows[3].cells[3]), "2*3*4 ~~ `x`");
assert.equal(isRichCell(parsed.rows[1].cells[0]), true);
assert.equal(isRichCell(parsed.rows[1].cells[1]), false);
assert.equal(cellHtml(parsed.rows[3].cells[2]), '<span style="color:#1a73e8"><i>파랑 기울임</i></span> 일반 <u>밑줄</u> <s>취소</s>');

// "텍스트만": same text, no markup, no alignment
const plainSource = tableBlockToSource(eb, { format: false, eol: NL });
assert.ok(!/\*\*|<u>|<mark|<span|:---|---:/.test(plainSource.replace(/\\\*/g, "")));
assert.equal(cellText(parseNoteTable(plainSource).rows[3].cells[2]), "파랑 기울임 일반 밑줄 취소");

// Excel's Save as Web Page output puts the clipped tail in a trailing, plain hidden span.
const excelOverflowTable = `<table>
  <tr><td>Lot</td><td>Equipment</td></tr>
  <tr><td>LOT-TEST-<span style='display:none'>001</span></td><td>EQ-A01</td>
  <td style="display:none">Hidden column cell</td></tr>
  <tr><td>A<span style="display:none">Hidden</span>B</td><td>EQ-A02<span style="display:none;mso-hide:all">Hidden</span></td></tr>
  <tr><td><span style="display:none">Hidden</span></td><td>EQ-A03</td></tr>
  <tr style="display:none"><td>Hidden row</td><td>EQ-A04</td></tr>
</table>`;
const excelOverflowBlocks = [
  `<html><head><meta name=Generator content="Microsoft Excel 15"></head><body>${excelOverflowTable}</body></html>`,
  "<style>br{mso-data-placement:same-cell}td{mso-number-format:General}</style>" + excelOverflowTable,
];
for (const html of excelOverflowBlocks) {
  const { block } = clipboardToTable({ html });
  assert.deepEqual(block.rows.map((row) => row.map((cell) => cell.plain)), [
    ["Lot", "Equipment"], ["LOT-TEST-001", "EQ-A01"], ["AB", "EQ-A02"], ["", "EQ-A03"],
  ]);
  assert.equal(cellText(grid(tableBlockToSource(block))[1][0]), "LOT-TEST-001");
}
for (const html of [excelOverflowTable, "<style>td{mso-number-format:General}</style>" + excelOverflowTable]) {
  assert.equal(clipboardToTable({ html }).block.rows[1][0].plain, "LOT-TEST-");
}

// Supported tag and class selectors must follow the CSS cascade, including inline declarations.
const cascadeTable = `<style>
  .off { display: none !important }
  .restore { display: table-cell !important }
  td.lock { display: none }
  .lock { display: table-cell }
  .pair.lock { display: none }
  td.pair { display: table-cell }
  .equal { display: none }
  .equal { display: table-cell }
</style><table>
  <tbody class="off" style="display:table-row-group"><tr><td>Hidden group</td></tr></tbody>
  <tbody><tr><th>Metric</th><th>Result</th></tr>
  <tr style="display:none !important;display:table-row"><td>Hidden row</td></tr>
  <tr><td class="lock">Lower tag specificity</td><td class="pair lock">Lower class specificity</td>
      <td class="equal">Lot</td><td hidden class="restore" style="display:none" x:num="0.125">12.5%</td>
      <td class="restore" style="display:none ! important">Inline important</td></tr></tbody>
</table>`;
for (const prefix of ["", '<meta name="Generator" content="Microsoft Excel">']) {
  const { block } = clipboardToTable({ html: prefix + cascadeTable });
  assert.deepEqual(block.rows.map((row) => row.map((cell) => cell.plain)), [
    ["Metric", "Result"], ["Lot", "12.5%"],
  ]);
}

// Braces in an Excel number-format string belong to the declaration, not the rule.
const braceFormat = String.raw`"0\.0\ \{ms\};[Red]-0\.0\ \{ms\}"`;
const quotedFormatTable = clipboardToTable({ html:
  `<html xmlns:x="urn:schemas-microsoft-com:office:excel"><style>
    .result { mso-number-format:${braceFormat}; color:#D93025; text-align:right }
    td.hidden { mso-number-format:'0 "{hidden}"'; display:none }
    .label { font-weight:700 }
  </style><table><tr><td class="label">Duration</td>
    <td class="result" x:num="12.5">12.5 {ms}</td><td class="hidden">Hidden</td>
  </tr></table></html>`,
}).block;
assert.deepEqual(quotedFormatTable.rows[0].map((cell) => cell.plain), ["Duration", "12.5 {ms}"]);
assert.equal(quotedFormatTable.rows[0][0].md, "**Duration**");
assert.equal(quotedFormatTable.rows[0][1].align, "right");
const quotedFormatCell = sourceCell(quotedFormatTable, 0, 1);
assert.equal(quotedFormatCell.numberFormat, braceFormat);
assert.deepEqual(quotedFormatCell.value, { type: "number", raw: "12.5" });
assert.equal(quotedFormatCell.styles.color, "#D93025");
const quotedFormatModel = excelTableFromPaste(quotedFormatTable, {
  id: "brace-format", rowIds: ["r0"], columnIds: ["c0", "c1"],
});
const reopenedFormat = readExcelTable(serializeExcelTable(quotedFormatModel), quotedFormatModel.id);
assert.equal(reopenedFormat.rows[0].cells[1].numberFormat, braceFormat);

// CSS comments and Excel's legacy CSS wrappers can also appear as format text.
const literalFormat = String.raw`"0\.0\ \"/*rate*/<!--raw-->\""`;
const literalFormatTable = clipboardToTable({ html:
  `<html xmlns:x="urn:schemas-microsoft-com:office:excel"><style><!--
    /* .result {display:none} */
    .result { mso-number-format:${literalFormat}; /* real comment */ color:#D93025 }
    .hidden { display:none }
  --></style><table><tr><td class="result" x:num="12.5">12.5 /*rate*/&lt;!--raw--&gt;</td>
    <td class="hidden">Hidden</td></tr></table></html>`,
}).block;
assert.equal(literalFormatTable.cols, 1);
const literalFormatModel = excelTableFromPaste(literalFormatTable, {
  id: "literal-format", rowIds: ["r0"], columnIds: ["c0"],
});
const literalFormatCell = readExcelTable(serializeExcelTable(literalFormatModel), literalFormatModel.id).rows[0].cells[0];
assert.equal(literalFormatCell.displayText, '12.5 /*rate*/<!--raw-->');
assert.equal(literalFormatCell.numberFormat, literalFormat);
assert.deepEqual(literalFormatCell.value, { type: "number", raw: "12.5" });
assert.equal(literalFormatCell.styles.color, "#D93025");

const stylesheetCommentTokens = clipboardToTable({ html: `<style><!--
  .split-property { dis/**/play:none }
  .split-value { display:no/* first *//* second */ne }
  .split/**/selector { display:none }
  .result/**/.colored { color:/**/#D93025; mso-number-format:0.0% }
  .hidden { display:/**/none }
--></style><table><tr>
  <td class="split-property">Lot</td>
  <td class="split-value">Count</td>
  <td class="splitselector">Yield</td>
  <td class="result colored" x:num="0.625">62.5%</td>
  <td class="hidden">Hidden</td>
</tr></table>` }).block;
assert.deepEqual(stylesheetCommentTokens.rows[0].map(({ plain }) => plain), ["Lot", "Count", "Yield", "62.5%"]);
const commentModel = excelTableFromPaste(stylesheetCommentTokens, {
  id: "comment-tokens", rowIds: ["r0"], columnIds: ["c0", "c1", "c2", "c3"],
});
const commentCells = readExcelTable(serializeExcelTable(commentModel), commentModel.id).rows[0].cells;
assert.deepEqual(commentCells.map(({ displayText }) => displayText), ["Lot", "Count", "Yield", "62.5%"]);
assert.deepEqual(commentCells[3].value, { type: "number", raw: "0.625" });
assert.equal(commentCells[3].styles.color, "#D93025");
assert.equal(commentCells[3].numberFormat, "0.0%");

// Inline CSS comments can contain declaration separators, while quoted format text is literal.
const inlineComments = `<table><tr>
  <td style="/* ; display:none */ color:#D93025">Lot</td>
  <td style="display:/**/none">Hidden</td>
  <td style="display:no/**/ne">Visible</td>
  <td style="display:table-cell !/**/important; display:none">Restored</td>
</tr></table>`;
for (const prefix of ["", "<html xmlns:x='urn:schemas-microsoft-com:office:excel'>"]) {
  const { block } = clipboardToTable({ html: prefix + inlineComments });
  assert.deepEqual(block.rows[0].map((cell) => cell.plain), ["Lot", "Visible", "Restored"]);
}
const inlineFormat = clipboardToTable({ html:
  `<html xmlns:x="urn:schemas-microsoft-com:office:excel"><table><tr>
    <td x:num="12.5" style='mso-number-format:/* format */${literalFormat}; /* ;color:blue; */ color:#D93025'>12.5 /*rate*/&lt;!--raw--&gt;</td>
    <td style="display:/**/none">Hidden</td>
  </tr></table></html>`,
}).block;
assert.equal(inlineFormat.cols, 1);
const inlineFormatModel = excelTableFromPaste(inlineFormat, {
  id: "inline-format", rowIds: ["r0"], columnIds: ["c0"],
});
const inlineFormatCell = readExcelTable(serializeExcelTable(inlineFormatModel), inlineFormatModel.id).rows[0].cells[0];
assert.equal(inlineFormatCell.numberFormat, literalFormat);
assert.deepEqual(inlineFormatCell.value, { type: "number", raw: "12.5" });
assert.equal(inlineFormatCell.styles.color, "#D93025");

const hiddenTables = `<style>.hidden-sheet { display:none } .restore-sheet { display:table !important }</style>
<div class="hidden-sheet"><table style="display:table"><tr><td>Old</td><td>12%</td></tr></table></div>
<table hidden><tr><td>Backup</td><td>25%</td></tr></table>
<div hidden>Hidden worksheet title</div>
<table hidden class="restore-sheet" style="display:none"><tr><td>Lot</td><td x:num="0.625">62.5%</td></tr></table>`;
const hiddenTablesExcel = '<html xmlns:x="urn:schemas-microsoft-com:office:excel">' + hiddenTables + '</html>';
for (const html of [hiddenTables, hiddenTablesExcel]) {
  const { block } = clipboardToTable({ html });
  assert.deepEqual(block.rows.map(row => row.map(cell => cell.plain)), [["Lot", "62.5%"]]);
  assert.equal(planPaste({ html }).kind, "table");
}
assert.deepEqual(sourceCell(planPaste({ html: hiddenTablesExcel }).block, 0, 1).value, { type: "number", raw: "0.625" });
const captioned = planPaste({ html: '<p>Visible caption</p>' + hiddenTables });
assert.equal(captioned.kind, "doc");
assert.equal(captioned.block.stats.tables, 1);
assert.deepEqual(captioned.block.items.find(item => item.k === "table").block.rows[0].map(cell => cell.plain), ["Lot", "62.5%"]);
assert.equal(clipboardToTable({ html: '<div hidden><table><tr><td>Old</td><td>12%</td></tr></table></div>',
  text: "Lot\tValue\nA\t62.5%" }).via, "tsv");
assert.equal(planPaste({ html: '<html style="display:none"><body><table><tr><td>Old</td><td>12%</td></tr></table></body></html>',
  text: "Lot\tValue\nA\t62.5%" }).via, "tsv");

const emptyLeadingTables = '<table></table><table><tr hidden><td>Hidden row</td><td>1%</td></tr></table>'
  + '<table><tr><td hidden>Hidden cell</td><td style="display:none">2%</td></tr></table>';
const usableSheet = '<table><tr><td>Lot</td><td x:num="0.625" style="mso-number-format:0.0%">62.5%</td></tr></table>';
const emptyLeadingExcel = '<html xmlns:x="urn:schemas-microsoft-com:office:excel">' + emptyLeadingTables + usableSheet + '</html>';
for (const html of [emptyLeadingTables + usableSheet, emptyLeadingExcel]) {
  const text = "Fallback\tValue\nOther\t100%";
  assert.deepEqual(clipboardToTable({ html, text }).block.rows.map(row => row.map(cell => cell.plain)), [["Lot", "62.5%"]]);
  assert.equal(planPaste({ html, text }).via, "html");
}
assert.deepEqual(sourceCell(planPaste({ html: emptyLeadingExcel }).block, 0, 1).value, { type: "number", raw: "0.625" });
assert.equal(planPaste({ html: emptyLeadingTables, text: "Fallback\tValue\nOther\t100%" }).via, "tsv");
assert.equal(planPaste({ html: "<p>Caption</p>" + emptyLeadingTables + usableSheet }).block.stats.tables, 1);
assert.equal(planPaste({ html: '<html xmlns:x="urn:schemas-microsoft-com:office:excel"><table><tr><td style="background:#ff0000"></td><td></td></tr></table>' + usableSheet + '</html>' }).block.rows[0][0].plain, "");

// Hidden descendants must not contribute text, formatting, or line breaks inside a cell.
const hiddenCellContent = `<style>.restore { display:inline !important; color:#D93025 }</style>
<table><tr><td>Lot<span hidden><b>Hidden prefix</b></span><br hidden>-<span hidden class="restore" style="display:none">001</span><span hidden>Hidden tail</span></td>
<td x:num="0.125"><span hidden>Hidden label</span>12.5%</td></tr></table>`;
for (const prefix of ["", "<html xmlns:x='urn:schemas-microsoft-com:office:excel'>"]) {
  const { block } = clipboardToTable({ html: prefix ? prefix + hiddenCellContent : hiddenCellContent.replace(' x:num="0.125"', "") });
  assert.deepEqual(block.rows[0].map((cell) => cell.plain), ["Lot-001", "12.5%"]);
  assert.equal(block.rows[0][0].md, 'Lot-<span style="color:#d93025">001</span>');
  if (block.excel) {
    const model = excelTableFromPaste(block, { id: "hidden-content", rowIds: ["r0"], columnIds: ["c0", "c1"] });
    const [label, value] = readExcelTable(serializeExcelTable(model), model.id).rows[0].cells;
    assert.equal(label.displayText, "Lot-001");
    assert.equal(label.richText[0].at(-1).styles.color, "#D93025");
    assert.equal(value.displayText, "12.5%");
    assert.deepEqual(value.value, { type: "number", raw: "0.125" });
  }
}

// ---- Google Sheets
const sheets = clipboardToTable({ html: fixture("sheets-clipboard.html"), text: "" }).block;
assert.equal(sheets.excel, undefined);
assert.equal(sheets.rows[0][0].md, '<mark>**Lot**</mark>'); // pale yellow fill -> yellow highlight
assert.deepEqual(sheets.rows[1].map((c) => c.plain), ["LOT-TEST-001", "0.5"]);
assert.equal(sheets.rows[1][0].md, '<span style="color:#d93025"><u>LOT-TEST-001</u></span>');
assert.deepEqual(sheets.aligns, ["", "right"]);

// ---- tab separated text (no HTML)
const tsv = clipboardToTable({ html: "", text: 'A\tB\r\n"x\ny"\t007\r\n' });
assert.equal(tsv.via, "tsv");
assert.equal(tsv.block.rows[1][0].plain, "x\ny");
assert.equal(tsv.block.rows[1][1].plain, "007");
assert.equal(clipboardToTable({ html: "", text: "그냥 문장" }), null);
assert.equal(clipboardToTable({ html: "", text: "한 줄\t탭" }), null); // a single line is not a table
assert.equal(clipboardToTable({ html: "<p>문단</p>", text: "문단" }), null);
assert.equal(tsvToBlock("본문 문장입니다\n탭 하나\t있음\n다른 문장"), null);

// Line breaks can be declared directly on a cell or inherited from its table row/group.
const whitespaceTable = `<style>.lines { white-space: pre-line }</style>
<table style="white-space:break-spaces"><thead><tr><th>Test\nresult</th><th>Value</th></tr></thead><tbody class="lines">
<tr><td>First\n   second\r\nthird</td><td x:num="0.125" style="white-space:normal">12.5%</td></tr>
<tr style="white-space:normal"><td style="white-space:pre-wrap">AB\n<b>CD</b><span style="white-space:normal"> EF\nGH</span></td><td>A\nB</td></tr>
</tbody></table>`;
for (const prefix of ["", '<html xmlns:x="urn:schemas-microsoft-com:office:excel">']) {
  const { block } = clipboardToTable({ html: prefix ? prefix + whitespaceTable : whitespaceTable.replace(' x:num="0.125"', "") });
  assert.deepEqual(block.rows.map((row) => row.map(({ plain }) => plain)), [
    ["Test\nresult", "Value"], ["First\nsecond\nthird", "12.5%"], ["AB\nCD EF GH", "A B"],
  ]);
  if (prefix) {
    assert.equal(sourceCell(block, 2, 0).displayText, "AB\nCD EF GH");
    assert.equal(sourceCell(block, 2, 0).richText[1][0].text, "CD");
    assert.deepEqual(sourceCell(block, 1, 1).value, { type: "number", raw: "0.125" });
  }
}

// Invalid declarations must be discarded before collecting the winning whitespace mode.
const cssWhitespaceModeFragment = `<style>
.sheet { white-space: normal }
.multiline { white-space: pre-wrap; white-space: "normal" !important }
.no-wrap { white-space: no\\77 rap }
</style><table class="sheet"><tr>
<td class="multiline" style="white-space: pre-line\u00a0 !important; color:#D93025" x:str>  Lot
  A  </td><td class="no-wrap" x:num="0.625" style="mso-number-format:0.0%">62.5%</td>
</tr><tr><td style="white-space: preserve nowrap; white-space: pre/**/-line">  step
  two  </td>
<td style="white-space: nowrap; white-space: invalid">Control</td></tr></table>`;
const cssWhitespaceModeBlock = clipboardToTable({ html: cssWhitespaceModeFragment }).block;
const cssWhitespaceModeModel = excelTableFromPaste(cssWhitespaceModeBlock, {
  id: "css-whitespace-mode", rowIds: ["r0", "r1"], columnIds: ["c0", "c1"],
});
const cssWhitespaceModeRows = readExcelTable(serializeExcelTable(cssWhitespaceModeModel), cssWhitespaceModeModel.id).rows;
assert.deepEqual(cssWhitespaceModeRows.map(({ cells }) => cells.map((cell) => cell.styles["white-space"])), [
  ["pre-wrap", "nowrap"], ["pre", "nowrap"],
]);
assert.equal(cssWhitespaceModeRows[0].cells[0].displayText, "  Lot\n  A  ");
assert.equal(cssWhitespaceModeRows[1].cells[0].displayText, "  step\n  two  ");
assert.deepEqual(cssWhitespaceModeRows[0].cells[1].value, { type: "number", raw: "0.625" });

// The shorthand and its longhands compete in declaration order and inherit separately.
const cssWhitespaceLonghandsFragment = `<style>
.report { white-space-collapse: preserve; text-wrap-mode: nowrap }
.measurement { white-space: pre-line; text-wrap-mode: nowrap; white-space: pre-wrap }
.keep { white-space-collapse: preserve !important }
</style><div class="report"><table style="white-space-collapse:inherit; text-wrap-mode:inherit"><tr>
<td style="text-wrap-mode:wrap; color:#D93025" x:str>  Lot
  A  </td><td class="measurement" x:num="0.625" style="mso-number-format:0.0%">62.5%</td>
</tr><tr><td class="keep" style="white-space:nowrap; text-wrap-mode:bogus !important">  step
  two  </td><td style="white-space-collapse:initial">Control</td></tr></table></div>`;
const cssWhitespaceLonghands = excelTableFromPaste(clipboardToTable({ html: cssWhitespaceLonghandsFragment }).block, {
  id: "css-whitespace-longhands", rowIds: ["r0", "r1"], columnIds: ["c0", "c1"],
});
const cssWhitespaceLonghandRows = readExcelTable(serializeExcelTable(cssWhitespaceLonghands), cssWhitespaceLonghands.id).rows;
assert.deepEqual(cssWhitespaceLonghandRows.map(({ cells }) => cells.map((cell) => [cell.displayText, cell.styles["white-space"]])), [
  [["  Lot\n  A  ", "pre-wrap"], ["62.5%", "pre-wrap"]],
  [["  step\n  two  ", "pre"], ["Control", "nowrap"]],
]);
assert.deepEqual(cssWhitespaceLonghandRows[0].cells[1].value, { type: "number", raw: "0.625" });

const excelInvisibleTextFragment = `<table><tr>
<td x:str="Lot&#8203;A" style="color:#D93025">Lot&ZeroWidthSpace;<b>A</b></td>
<td x:num="0.625" style="mso-number-format:0.0%">62.5%</td>
</tr><tr><td x:str>part&#65279;code</td><td>Control</td></tr></table>`;
const excelInvisibleTable = excelTableFromPaste(clipboardToTable({ html: excelInvisibleTextFragment }).block, {
  id: "invisible-text", rowIds: ["r0", "r1"], columnIds: ["c0", "c1"],
});
const invisibleTextRows = readExcelTable(serializeExcelTable(excelInvisibleTable), excelInvisibleTable.id).rows;
assert.deepEqual(invisibleTextRows.map(({ cells }) => cells.map((cell) => cell.displayText)), [
  ["Lot\u200bA", "62.5%"], ["part\ufeffcode", "Control"],
]);
assert.deepEqual(invisibleTextRows[0].cells[0].value, { type: "text", raw: "Lot\u200bA" });
assert.deepEqual(invisibleTextRows[0].cells[1].value, { type: "number", raw: "0.625" });
assert.equal(invisibleTextRows[0].cells[0].richText[0].map((run) => run.text).join(""), "Lot\u200bA");

// Excel cells retain spacing explicitly preserved by the source CSS, including styled runs.
const spacingBlock = clipboardToTable({ html: `<html xmlns:x="urn:schemas-microsoft-com:office:excel">
<table><tbody style="white-space:pre-wrap"><tr><td x:str>  Lot <b>  A  </b> end  \n    check  </td>
<td style="white-space:normal">  plain <span>  text  </span>  </td></tr>
<tr><td style="white-space:break-spaces">    </td><td style="white-space:pre-line">  one  \n  two  </td></tr></tbody></table>` }).block;
const spacingModel = excelTableFromPaste(spacingBlock, {
  id: "preserved-spacing", rowIds: ["r0", "r1"], columnIds: ["c0", "c1"],
});
const spacingRows = readExcelTable(serializeExcelTable(spacingModel), spacingModel.id).rows;
assert.equal(spacingRows[1].cells[0].styles["white-space"], "break-spaces");
const spacingCell = spacingRows[0].cells[0];
assert.deepEqual(spacingRows.map(({ cells }) => cells.map(({ displayText }) => displayText)), [
  ["  Lot   A   end  \n    check  ", "plain text"], ["    ", "one\ntwo"],
]);
assert.deepEqual(spacingCell.value, { type: "text", raw: spacingCell.displayText });
assert.deepEqual(spacingCell.richText.map(line => line.map(run => run.text)), [
  ["  Lot ", "  A  ", " end  "], ["    check  "],
]);

// Table fragments can inherit white-space from an outer element, including across explicit inherit/unset.
const wrappedTable = `<style>body { white-space: pre-wrap } .sheet { white-space: inherit }</style>
<body><div class="sheet"><table style="white-space:unset"><tbody><tr>
<td x:str>  Lot <b>  A  </b> end  \n    check  </td>
<td x:num="0.125" style="white-space:initial">  12.5%  </td>
</tr><tr><td style="white-space:pre-line">  one  \n  two  </td><td>AB\nCD</td></tr></tbody></table></div></body>`;
const wrappedBlock = clipboardToTable({ html: '<html xmlns:x="urn:schemas-microsoft-com:office:excel">' + wrappedTable + '</html>' }).block;
assert.deepEqual(wrappedBlock.excel.cells.map(({ displayText }) => displayText), [
  "  Lot   A   end  \n    check  ", "12.5%", "one\ntwo", "AB\nCD",
]);
assert.deepEqual(sourceCell(wrappedBlock, 0, 0).value, { type: "text", raw: spacingCell.displayText });
assert.deepEqual(sourceCell(wrappedBlock, 0, 0).richText, spacingCell.richText);
assert.deepEqual(sourceCell(wrappedBlock, 0, 1).value, { type: "number", raw: "0.125" });
assert.deepEqual(wrappedBlock.excel.cells.map(({ styles }) => styles["white-space"]), [
  "pre-wrap", "normal", "pre-line", "pre-wrap",
]);
const inheritedModes = clipboardToTable({ html: '<html xmlns:x="urn:schemas-microsoft-com:office:excel">'
  + '<div style="white-space:break-spaces"><table><tbody><tr><td>A          </td>'
  + '<td style="white-space:inherit">B          </td></tr>'
  + '<tr style="white-space:nowrap"><td style="white-space:unset">long value</td>'
  + '<td style="white-space:initial">wrap this</td></tr></tbody></table></div>'
  + '</html>' }).block;
assert.deepEqual(inheritedModes.excel.cells.map(({ styles }) => styles["white-space"]), [
  "break-spaces", "break-spaces", "nowrap", "normal",
]);
const noDeclaredMode = clipboardToTable({ html: '<html xmlns:x="urn:schemas-microsoft-com:office:excel">'
  + '<table><tr><td style="mso-text-control:shrinktofit">long value</td><td>Control</td></tr></table></html>' }).block;
assert.equal(noDeclaredMode.excel.cells[0].styles["white-space"], undefined);
const nowrapAttributeHtml = `<table style="white-space:pre-wrap">
  <tr><td nowrap x:str>  long\nvalue  </td><th nowrap="false">  long\nheader  </th></tr>
  <tr><td nowrap class="wrap">  wrap\nthis  </td><td nowrap style="white-space:inherit">  keep\nspaces  </td></tr>
  <tr><td nowrap style="white-space:initial">  reset\nthis  </td><td>  inherit\nthis  </td></tr>
</table>`;
const nowrapAttribute = clipboardToTable({ html: '<html xmlns:x="urn:schemas-microsoft-com:office:excel">'
  + '<style>.wrap { white-space: pre-line !important }</style>' + nowrapAttributeHtml + '</html>' }).block;
assert.deepEqual(nowrapAttribute.excel.cells.map(({ styles }) => styles["white-space"]), [
  "nowrap", "nowrap", "pre-line", "pre-wrap", "normal", "pre-wrap",
]);
assert.deepEqual(nowrapAttribute.excel.cells.map(({ displayText }) => displayText), [
  "long value", "long header", "wrap\nthis", "  keep\nspaces  ", "reset this", "  inherit\nthis  ",
]);
assert.deepEqual(nowrapAttribute.excel.cells[0].value, { type: "text", raw: "long value" });
assert.equal(clipboardToTable({ html: nowrapAttributeHtml }).block.rows[0][0].plain, "long value");
const nowrapReset = clipboardToTable({ html: '<html xmlns:x="urn:schemas-microsoft-com:office:excel">'
  + '<table><tr><td nowrap style="white-space:unset">wrap this</td><td>Control</td></tr></table></html>' }).block;
assert.deepEqual(nowrapReset.excel.cells.map(({ styles }) => styles["white-space"]), ["normal", undefined]);
const resetWrapper = wrappedTable.replace("white-space: inherit", "white-space: initial");
assert.deepEqual(clipboardToTable({ html: resetWrapper }).block.rows.map((row) => row.map(({ plain }) => plain)), [
  ["Lot A end check", "12.5%"], ["one\ntwo", "AB CD"],
]);
const plainWrapper = clipboardToTable({ html: wrappedTable }).block;
assert.equal(plainWrapper.rows[1][1].plain, "AB\nCD");

// Preserve text newlines at Excel cell edges, including blank-only cells.
const edgeBreaks = clipboardToTable({ html: '<html xmlns:x="urn:schemas-microsoft-com:office:excel">'
  + '<table><tr><td x:str style="white-space:pre-wrap">\r\n<b>Lot</b>\n\n</td>'
  + '<td style="white-space:pre-line">\n  Check  \n</td>'
  + '<td style="white-space:break-spaces">\n\n</td>'
  + '<td style="white-space:normal">\n  Control  \n</td></tr>'
  + '<tr><td><div>Block</div></td><td>Done<br></td></tr></table></html>' }).block;
assert.deepEqual(edgeBreaks.excel.cells.slice(0, 4).map(({ displayText }) => displayText), [
  "\nLot\n\n", "\nCheck\n", "\n\n", "Control",
]);
const richEdge = sourceCell(edgeBreaks, 0, 0);
assert.deepEqual(richEdge.value, { type: "text", raw: "\nLot\n\n" });
assert.deepEqual(richEdge.richText.map((line) => line.map((run) => run.text)), [[], ["Lot"], [], []]);
assert.equal(richEdge.richText[1][0].styles["font-weight"], "bold");
assert.equal(sourceCell(edgeBreaks, 1, 0).displayText, "Block");
assert.equal(sourceCell(edgeBreaks, 1, 1).displayText, "Done");

// Excel uses same-cell br elements for explicit line breaks even in normal whitespace mode.
const officeBreakTable = '<style>.line { mso-data-placement:same-cell }</style>'
  + '<table><tr><td x:str><br class="line"><b>Lot</b><br style="mso-data-placement: same-cell"><br class="line"></td>'
  + '<td><br class="line"><br class="line"></td><td>Done<br></td></tr></table>';
const officeBreaks = clipboardToTable({
  html: '<html xmlns:x="urn:schemas-microsoft-com:office:excel">' + officeBreakTable + '</html>',
}).block;
assert.deepEqual(officeBreaks.excel.cells.map(({ displayText }) => displayText), ["\nLot\n\n", "\n\n", "Done"]);
const richOfficeBreak = sourceCell(officeBreaks, 0, 0);
assert.deepEqual(richOfficeBreak.value, { type: "text", raw: "\nLot\n\n" });
assert.deepEqual(richOfficeBreak.richText.map((line) => line.map((run) => run.text)), [[], ["Lot"], [], []]);
assert.equal(richOfficeBreak.richText[1][0].styles["font-weight"], "bold");
const ordinaryBreaks = clipboardToTable({ html: officeBreakTable.replace(" x:str", "") }).block;
assert.equal(ordinaryBreaks.excel, undefined);
assert.deepEqual(ordinaryBreaks.rows[0].map(({ plain }) => plain), ["Lot", "", "Done"]);

// Excel uses nonbreaking spaces for visible padding, including in mixed-format cells.
const officeSpacesTable = '<table><tr><td x:str>  &nbsp;<b> Lot&nbsp;&#160;</b>  end&nbsp;  </td>'
  + '<td>&nbsp;&#xA0;</td><td>  plain <span>  text  </span>  </td></tr></table>';
const officeSpaces = clipboardToTable({
  html: '<html xmlns:x="urn:schemas-microsoft-com:office:excel">' + officeSpacesTable + '</html>',
}).block;
const padded = "\u00a0 Lot\u00a0\u00a0 end\u00a0";
assert.deepEqual(officeSpaces.excel.cells.map(({ displayText }) => displayText), [padded, "\u00a0\u00a0", "plain text"]);
const richOfficeSpaces = sourceCell(officeSpaces, 0, 0);
assert.deepEqual(richOfficeSpaces.value, { type: "text", raw: padded });
assert.deepEqual(richOfficeSpaces.richText[0].map(({ text }) => text), ["\u00a0", " Lot\u00a0\u00a0", " end\u00a0"]);
assert.equal(richOfficeSpaces.richText[0][1].styles["font-weight"], "bold");
assert.deepEqual(officeSpaces.rows[0].map(({ plain }) => plain), ["Lot  end", "", "plain text"]);

// ---- large pastes stay bounded
const bigRows = Array.from({ length: 2000 }, (_, r) => Array.from({ length: 50 }, (_, c) => `r${r}c${c}`).join("\t")).join("\n");
const started = performance.now();
const big = clipboardToTable({ html: "", text: bigRows }).block;
assert.ok(big.rows.length * big.cols <= PASTE_LIMITS.cells);
assert.equal(big.truncated.rows, 2000);
assert.equal(big.truncated.cols, 50);
assert.match(pasteNotes(big).join(" "), /2000행 × 50열 중 앞 200행 × 50열/);
const bigHtml = "<table>" + Array.from({ length: 2000 }, (_, r) => "<tr>" + Array.from({ length: 50 }, (_, c) => `<td class=xl65 style='color:red'>r${r}c${c}</td>`).join("") + "</tr>").join("") + "</table>";
const bigBlock = clipboardToTable({ html: "<style>.xl65{font-weight:700}</style>" + bigHtml, text: "" }).block;
assert.ok(bigBlock.rows.length * bigBlock.cols <= PASTE_LIMITS.cells);
assert.ok(performance.now() - started < 4000, "large paste converts quickly");
const tall = clipboardToTable({ text: "항목\t값\r\n" + "측정\t007\r\n".repeat(150_000) + "마지막\t값\t추가" }).block;
assert.deepEqual(tall.truncated, { rows: 150_002, cols: 3, keptRows: 1000, keptCols: 2 });
assert.equal(tall.rows[999][1].plain, "007");

// ---- cell range operations
const base = ["| 항목 | 값 |", "| --- | --- |", "| A | 1 |", "| B | 2 |", "| C | 3 |"].join(NL);
const fresh = () => parseNoteTable(base);
let t = fresh();
assert.equal(writeNoteTable(t), base);
const rc = normalizeRange([3, 1], [2, 0]);
assert.deepEqual(rc, { r0: 2, r1: 3, c0: 0, c1: 1 });
assert.equal(rangeToTsv(t, rc), "B\t2\r\nC\t3");
assert.ok(rangeToHtml(t, normalizeRange([0, 0], [3, 1])).startsWith("<table><tbody><tr><td>항목</td><td>값</td></tr>"));
assert.deepEqual(parsePayload(rangeToPayload(t, rc)), [["B", "2"], ["C", "3"]]);
assert.equal(parsePayload("{}"), null);
assert.equal(parsePayload("not json"), null);

fillDown(t, normalizeRange([1, 0], [3, 1])); // range of several rows: first row goes down
assert.deepEqual(grid(writeNoteTable(t)).slice(1), [["A", "1"], ["A", "1"], ["A", "1"]]);
t = fresh();
assert.equal(fillDown(t, normalizeRange([2, 1], [2, 1])), true); // one cell: copy from the cell above
assert.equal(cellText(t.rows[2].cells[1]), "1");
assert.equal(fillDown(t, normalizeRange([0, 0], [0, 1])), false); // nothing above the header
t = fresh();
fillRight(t, normalizeRange([1, 0], [2, 1]));
assert.deepEqual(grid(writeNoteTable(t)).slice(1, 3), [["A", "A"], ["B", "B"]]);
assert.equal(fillRight(t, normalizeRange([1, 0], [1, 0])), false);

t = fresh();
assert.equal(clearRange(t, normalizeRange([1, 1], [2, 1])), true);
assert.equal(writeNoteTable(t), ["| 항목 | 값 |", "| --- | --- |", "| A |  |", "| B |  |", "| C | 3 |"].join(NL));
assert.equal(clearRange(t, normalizeRange([1, 1], [2, 1])), false); // already empty: no change, no undo entry

t = fresh();
assert.equal(pasteSources(t, 3, 1, [["x", "y"], ["z", "w"], ["q", "r"]]), true); // grows rows and columns
assert.equal(t.width, 3);
assert.equal(t.rows.length, 6);
assert.equal(parseNoteTable(writeNoteTable(t)).rows.length, 6);
assert.equal(cellText(t.rows[0].cells[2]), "열 3");
t = fresh();
assert.equal(pasteIntoRange(t, normalizeRange([1, 1], [3, 1]), [["9"]]), true); // one value fills the selection
assert.deepEqual(t.rows.slice(1).map((row) => row.cells[1]), ["9", "9", "9"]);
assert.equal(pasteIntoRange(t, normalizeRange([1, 1], [3, 1]), [["9"]]), false);

// sort chips: ascending -> descending -> off restores the exact original order and bytes
assert.deepEqual([nextSortDirection(0), nextSortDirection(1), nextSortDirection(-1)], [1, -1, 0]);
t = parseNoteTable(["| 이름 | 수 |", "| --- | --- |", "| b | 10 |", "| a | 9 |", "| c | 100 |"].join(NL));
const original = writeNoteTable(t);
const order = t.rows.slice(1);
assert.equal(sortTableRows(t, 1, 1), true);
assert.deepEqual(t.rows.slice(1).map((r) => r.cells[1]), ["9", "10", "100"]);
assert.equal(sortTableRows(t, 1, -1), true);
assert.deepEqual(t.rows.slice(1).map((r) => r.cells[1]), ["100", "10", "9"]);
assert.equal(restoreRowOrder(t, order), true);
assert.equal(writeNoteTable(t), original);
assert.equal(restoreRowOrder(t, order), false);
setTableCell(t, 1, 0, "z"); // edits survive restoring the order
sortTableRows(t, 1, 1);
restoreRowOrder(t, order);
assert.equal(cellText(t.rows[1].cells[0]), "z");

// navigation
const size = { rows: 3, cols: 2 };
assert.deepEqual(moveCursor([1, 1], "ArrowDown", size), [2, 1]);
assert.deepEqual(moveCursor([2, 1], "ArrowDown", size), [2, 1]);
assert.deepEqual(moveCursor([1, 1], "ArrowLeft", size, true), [1, 0]);
assert.deepEqual(moveCursor([1, 0], "End", size, true), [2, 1]);
assert.deepEqual(tabTarget([0, 1], size), { pos: [1, 0] });
assert.deepEqual(tabTarget([1, 0], size, true), { pos: [0, 1] });
assert.deepEqual(tabTarget([2, 1], size), { pos: [2, 1], append: true });

console.log("PASS paste table: Excel/Sheets/TSV conversion, formatting, merges, caps, range operations, sort off");
