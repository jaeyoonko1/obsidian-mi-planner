import { bindTopLayerMotion } from '../ui/motion';
import { escapeHtml as esc } from '../core/markdown/sanitize';
import { resolveExcelChart, type Area, type Chart, type Table } from './excel/bridge.js';

const kinds = { bar: '막대', line: '선', scatter: '산점도' };
const inks = ['accent', 'mint', 'violet', 'orange', 'red', 'green'];
const ink = (i: number) => 'var(--mi-' + inks[i % inks.length] + ')';
const label = (value: string | number) => esc(String(value).slice(0, 16));
const number = (value: number) => String(Number(value.toPrecision(4)));

export function chartHtml(chart: Chart, table?: Table): string {
  const data = resolveExcelChart(table, chart.source);
  const toolbar = '<header><b>' + kinds[chart.kind] + ' 차트</b><span class="sp"></span>' +
    '<button type="button" data-chart-edit>차트 편집</button><button type="button" data-chart-remove>삭제</button></header>';
  if (data.status !== 'ready') return toolbar + '<p role="status">' +
    (data.status === 'missing-reference' ? '참조한 행이나 열이 없어요.' : '연결한 표를 찾을 수 없어요.') +
    ' 되돌리거나 차트 편집에서 범위를 다시 선택하세요.</p>';
  const { rows, series } = data;
  const scatter = chart.kind === 'scatter';
  const ys = rows.flatMap(row => scatter && row.x === null ? [] : row.y.filter((y): y is number => y !== null));
  if (!ys.length) return toolbar + '<p>숫자 원본 값이 없어요. Excel에서 숫자가 있는 범위를 복사해 붙여넣으세요.</p>';
  const min = Math.min(0, ...ys);
  const max = Math.max(0, ...ys) || (min ? 0 : 1);
  const xs = rows.map(row => row.x).filter((x): x is number => typeof x === 'number');
  const left = Math.min(...xs), right = Math.max(...xs);
  const scaled = (v: number, a: number, b: number) => a === b ? 0.5 :
    Number.isFinite(b - a) ? (v - a) / (b - a) : (v / 2 - a / 2) / (b / 2 - a / 2);
  const y = (value: number) => 171 - 154 * scaled(value, min, max);
  const x = (i: number) => scatter ? 57 + 520 * scaled(Number(rows[i].x), left, right) : 48 + 544 * (i + .5) / rows.length;
  const width = 544 / rows.length * .78 / series.length;
  const legend = series.map((s, i) => '<span style="color:' + ink(i) + '">● ' + esc(s.label || s.columnId) + '</span>').join('');
  let marks = '';
  for (const tick of [...new Set([max, min / 2 + max / 2, 0, min])]) {
    if (tick && Math.abs(y(tick) - y(0)) < 11) continue;
    marks += '<path d="M48 ' + y(tick) + 'H592" stroke="var(--mi-line-2)"/>' +
      '<text x="43" y="' + (y(tick) + 4) + '" text-anchor="end">' + number(tick) + '</text>';
  }
  const ticks = scatter ? [...new Set([left, right])] : rows.map(r => r.x);
  ticks.forEach((value, i) => {
    if (i % Math.ceil(ticks.length / 6)) return;
    const at = scatter ? 57 + 520 * scaled(Number(value), left, right) : x(i);
    marks += '<text x="' + at + '" y="190" text-anchor="middle">' + label(value ?? '') + '</text>';
  });
  series.forEach((s, j) => {
    let prev = '';
    marks += '<g fill="' + ink(j) + '">';
    rows.forEach((row, i) => {
      const value = row.y[j];
      if (value === null || (scatter && row.x === null)) { prev = ''; return; }
      const cx = x(i), cy = y(value);
      const tip = '<title>' + esc([s.label || s.columnId, row.x, value].join(' · ')) + '</title>';
      if (chart.kind === 'bar') {
        marks += '<rect x="' + (cx + width * (j - series.length / 2)) + '" y="' + Math.min(y(0), cy) +
          '" width="' + width * .94 + '" height="' + Math.abs(cy - y(0)) + '">' + tip + '</rect>';
      } else {
        if (prev && !scatter) marks += '<path stroke="' + ink(j) + '" stroke-width="2" d="M' + prev + 'L' + cx + ' ' + cy + '"/>';
        marks += '<circle cx="' + cx + '" cy="' + cy + '" r="3">' + tip + '</circle>';
        prev = cx + ' ' + cy;
      }
    });
    marks += '</g>';
  });
  return toolbar + '<div class="excel-legend">' + legend + '</div><svg role="img" aria-label="' + kinds[chart.kind] +
    ' 차트" viewBox="0 0 600 200">' + marks + '</svg>';
}

export function chartForm(host: HTMLElement, tables: Table[], initial: Table | undefined, area: Area | undefined,
  existing: Chart | undefined, apply: (chart: Chart) => void): void {
  const dialog = host.ownerDocument.createElement('dialog');
  dialog.className = 'excel-dialog';
  const option = (id: string, text: string, selected = false) =>
    '<option value="' + id + '"' + (selected ? ' selected' : '') + '>' + esc(text) + '</option>';
  dialog.innerHTML = '<form><b>' + (existing ? '차트 편집' : '차트 만들기') + '</b><label>종류<select name="kind">' +
    Object.entries(kinds).map(([id, name]) => option(id, name, existing?.kind === id)).join('') +
    '</select></label><label>표<select name="table">' +
    tables.map((t, i) => option(t.id, (i + 1) + ' · ' + (t.rows[0].cells[0]?.displayText || t.id), initial === t)).join('') +
    '</select></label><section></section><small>Ctrl 또는 Shift로 여러 항목을 선택하세요. 숫자 원본 값만 차트에 표시해요.</small>' +
    '<p role="alert"></p><footer><button type="button">취소</button><button type="submit">적용</button></footer></form>';
  host.append(dialog);
  const form = dialog.querySelector('form')!;
  const field = (name: string) => form.elements.namedItem(name) as HTMLSelectElement;
  const selected = (name: string) => [...field(name).selectedOptions].map(o => o.value);
  let table: Table;
  function refresh() {
    table = tables.find(t => t.id === field('table').value)!;
    const ref = existing?.source.tableId === table.id ? existing.source : undefined;
    const rc = table === initial && area && (area.r1 > area.r0 || area.c1 > area.c0) ? area : undefined;
    const r0 = rc?.r0 ?? 0, c0 = rc?.c0 ?? 0;
    const heading = ref ? ref.headerRowId : table.rows.length > 1 && (!rc || rc.r0 === 0) ? table.rows[0].id : null;
    const rowLabel = (i: number) => (i + 1) + ' · ' + (table.rows[i].cells[c0]?.displayText || table.rows[i].id);
    const colLabel = (i: number) => (i + 1) + ' · ' + (table.rows.find(r => r.id === heading)?.cells[i]?.displayText || table.columns[i]);
    const rows = new Set(ref?.rowIds ?? table.rows.slice(r0, (rc?.r1 ?? table.rows.length - 1) + 1).map(r => r.id));
    const yCols = ref?.yColumnIds ?? table.columns.slice(c0 + 1, (rc?.c1 ?? table.columns.length - 1) + 1);
    form.querySelector('section')!.innerHTML = '<label>머리글<select name="header">' + option('', '없음') +
      table.rows.map((r, i) => option(r.id, rowLabel(i), r.id === heading)).join('') + '</select></label>' +
      '<label>X축<select name="x">' + table.columns.map((id, i) => option(id, colLabel(i), id === (ref?.xColumnId ?? table.columns[c0]))).join('') +
      '</select></label><label>Y축<select multiple name="y">' +
      table.columns.map((id, i) => option(id, colLabel(i), yCols.includes(id))).join('') +
      '</select></label><label>데이터 행<select multiple name="rows">' +
      table.rows.map((r, i) => option(r.id, rowLabel(i), r.id !== heading && rows.has(r.id))).join('') + '</select></label>';
  }
  field('table').onchange = refresh;
  refresh();
  form.querySelector('button')!.onclick = () => dialog.close();
  form.onsubmit = e => {
    e.preventDefault();
    const kind = field('kind').value as Chart['kind'];
    const headerRowId = field('header').value || null;
    const rowIds = selected('rows').filter(id => id !== headerRowId);
    const ys = selected('y');
    if (!rowIds.length || !ys.length) {
      form.querySelector('p')!.textContent = '데이터 행과 Y축을 하나 이상 선택하세요.';
      return;
    }
    const prior = existing?.source.tableId === table.id ? existing.source.yColumnIds : [];
    const yColumnIds = [...prior.filter(id => ys.includes(id)), ...ys.filter(id => !prior.includes(id))];
    dialog.close();
    apply({ version: 1, id: existing?.id ?? crypto.randomUUID(), kind,
      source: { tableId: table.id, rowIds, headerRowId, xColumnId: field('x').value, yColumnIds,
        xAxis: kind === 'scatter' ? 'number' : 'category' } });
  };
  bindTopLayerMotion(dialog);
  dialog.showModal();
}
