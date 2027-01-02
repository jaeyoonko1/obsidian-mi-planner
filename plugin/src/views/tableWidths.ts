export function savedWidth(pixels: number, scale: number): number {
  return Math.min(800, Math.max(48, Math.round(pixels / scale)));
}

export function columnSizes(minimum: number[], weights: number[], available: number): number[] {
  const spare = Math.max(0, available - minimum.reduce((a,b) => a+b, 0));
  const total = weights.reduce((a,b) => a+b, 0);
  return minimum.map((size,i) => size + (total ? spare * weights[i] / total : 0));
}

interface Column {
  key: number;
  header: HTMLElement;
  min: number;
  weight: number;
  padding: number;
  width?: number;
  cell: (row: Element) => Element | null;
}

// Cache a bounded sample of the mounted window. Scrolling and row recycling do no measuring.
export function tableWidths(viewport: HTMLElement, header: HTMLElement, rows: () => NodeListOf<Element>,
  columns: () => Column[], overhead: (count: number) => number,
  apply: (sizes: number[], total: number) => void, save: (key: number, width: number) => void,
  signal: AbortSignal, waiting: () => boolean = () => false) {
  const doc = header.ownerDocument;
  const win = doc.defaultView!;
  const canvas = doc.createElement('canvas').getContext('2d')!;
  const samples = new Map<number,number>();
  const scale = () => Number(win.getComputedStyle(viewport).getPropertyValue('--mi-wide')) || 1;
  let frame = 0, applied = '';
  let drag: { id:number; key:number; x:number; start:number; width:number } | undefined;
  function measure(cols: Column[], unit: number) {
    const visible = Array.from(rows()).slice(0,48);
    if (!visible.length) return;
    const style = win.getComputedStyle(visible[0]);
    canvas.font = style.fontSize + ' ' + style.fontFamily;
    for (const col of cols) {
      let best = canvas.measureText(col.header.textContent ?? '').width / unit + 20;
      for (const row of visible) {
        const cell = col.cell(row);
        if (!cell) continue;
        const text = (cell.textContent ?? '').trim().slice(0,160);
        best = Math.max(best, canvas.measureText(text).width / unit + col.padding);
      }
      samples.set(col.key, Math.ceil(best));
    }
  }
  function layout() {
    if (signal.aborted || waiting() || !viewport.clientWidth) return;
    const cols = columns().filter(c => win.getComputedStyle(c.header).display !== 'none');
    const unit = scale();
    const missing = cols.filter(c => !samples.has(c.key));
    if (missing.length) measure(missing,unit);
    const fixed = cols.map(c => drag?.key === c.key ? drag.width : c.width);
    const min = cols.map((c,i) => Math.max(c.min, fixed[i] ?? 0));
    const growth = cols.map((c,i) => fixed[i] ? 0 :
      Math.max(0, Math.min(Math.max(c.min * 1.6,120), samples.get(c.key) ?? 0) - c.min));
    const extra = overhead(cols.length);
    const available = viewport.clientWidth/unit - extra;
    const preferred = min.map((size,i) => size + growth[i]);
    // Share a shortfall in proportion to each flexible column's room above its minimum.
    const sizes = preferred.reduce((a,b) => a+b,0) > available
      ? columnSizes(min, growth, available)
      : columnSizes(preferred, cols.map((c,i) => fixed[i] ? 0 : c.weight), available);
    const key = JSON.stringify([sizes,extra]);
    if (key !== applied) { applied = key; apply(sizes, sizes.reduce((a,b) => a+b,extra)); }
    addHandles(cols);
  }
  function addHandles(cols: Column[]) {
    for (const col of cols) {
      if (col.header.querySelector('[data-resize-column]')) continue;
      const button = doc.createElement('button');
      button.type = 'button';
      button.dataset.resizeColumn = String(col.key);
      button.ariaLabel = col.header.textContent!.trim() + ' 너비 조절';
      button.title = '끌어서 조절 · 두 번 눌러 맞춤';
      col.header.append(button);
    }
  }
  function schedule() {
    if (!frame) frame = win.requestAnimationFrame(() => { frame = 0; layout(); });
  }
  function handle(event: Event) {
    const button = (event.target as Element).closest<HTMLElement>('[data-resize-column]');
    if (button) { event.stopPropagation(); event.preventDefault(); }
    return button;
  }
  const options = {signal, capture:true};
  header.addEventListener('pointerdown', event => {
    const button = handle(event);
    if (!button || event.button || !event.isPrimary) return;
    const start = button.parentElement!.getBoundingClientRect().width;
    drag = { id:event.pointerId, key:Number(button.dataset.resizeColumn), x:event.clientX, start, width:start/scale() };
    button.setPointerCapture(event.pointerId);
  },options);
  header.addEventListener('pointermove', event => {
    if (!drag || drag.id !== event.pointerId) return;
    drag.width = savedWidth(drag.start + event.clientX - drag.x,scale());
    schedule();
  },options);
  header.addEventListener('pointerup', event => {
    if (!drag || drag.id !== event.pointerId) return;
    const {key,start,x} = drag;
    drag = undefined;
    if (Math.abs(event.clientX-x) >= 2) save(key,savedWidth(start+event.clientX-x,scale()));
    layout();
  },options);
  header.addEventListener('lostpointercapture', () => { if (drag) { drag = undefined; layout(); } },options);
  header.addEventListener('click', event => {
    const button = handle(event);
    if (!button || event.detail !== 0) return;
    fit(button);
  },options);
  function fit(button:HTMLElement) {
    const col = columns().find(c => c.key === Number(button.dataset.resizeColumn));
    if (!col) return;
    measure([col],scale());
    save(col.key, savedWidth(Math.max(col.min,samples.get(col.key) ?? 0),1));
    layout();
  }
  header.addEventListener('dblclick',event => {
    const button = handle(event);
    if (button) fit(button);
  },options);
  const observer = new ResizeObserver(schedule);
  observer.observe(viewport);
  signal.addEventListener('abort', () => { observer.disconnect(); win.cancelAnimationFrame(frame); });
  return { schedule, ready: () => { if (!samples.size) schedule(); } };
}

export function storedWidths(value: unknown): Record<number,number> {
  const widths: Record<number,number> = {};
  if (value && typeof value === 'object') for (const [key,n] of Object.entries(value)) {
    if (/^\d+$/.test(key) && Number.isInteger(n) && n >= 48 && n <= 800) widths[Number(key)] = n;
  }
  return widths;
}

export const scaled = (size:number) => 'calc(' + size + 'px * var(--mi-wide))';
