
import { isTag } from '../util/node';
import type { Context, Plan, RecordFields, Write } from '../contract';
import { nextRandomId } from '../core/ids';
import { splitDocument } from '../data/markdown';
import { dialog, escapeHtml as h, hydrateIcons, icon, message } from './dialog';
import { parseClipboard } from './clipboard';
import { detectHeader, fields, fieldKeys, guessColumns, type Columns, type Field } from './headers';
import { planTerms } from '../core/plan/terms';
import { importTargets, defaultRule, mapRows, previewImport, stages, targetKey, type KindRule, type Result } from './mapping';
import { frontmatter, importWrites, pathSegment, snapshotPlan, type Snapshot } from './planFile';
import { parseXlsx, type Sheet } from './xlsx';

const labels: Record<Result, string> = { new: '새로', changed: '바뀜', same: '같음', missing: '파일에 없음', review: '확인 필요' };
const categories = Object.keys(labels) as Result[];
const pageSize = 50;

type ImportUndo = (run: () => Promise<void>) => void;
function showImportResult(ctx: Context, doc: Document, plan: Plan, counts: Pending['preview']['counts'], onUndo?: ImportUndo): void {
  const root = doc.createElement('div');
  root.className = 'mi-root mi-overlay-root';
  root.innerHTML = '<div class="toast show mi-import-toast" role="status"><span>'
    + h(plan.productName + ' · ' + plan.plan + ' · 새로 ' + counts.new + ' · 바뀜 ' + counts.changed + ' · 같음 ' + counts.same
      + (counts.missing ? ' · 파일에 없음 ' + counts.missing : '') + (counts.review ? ' · 확인 필요 ' + counts.review : ''))
    + '</span><button type="button" class="btn">되돌리기</button></div>';
  doc.body.append(root);
  const clear = () => {
    clearTimeout(timer);
    unsubscribe();
    root.remove();
  };
  // Undo is workspace-wide. Retire this action when a subsequent edit arrives.
  const undo = ctx.data.captureUndo?.();
  const unsubscribe = ctx.data.subscribe(path => {
    if (path && !path.startsWith('MI/.mi/') && !path.startsWith('MI/보관/')) clear();
  });
  const timer = setTimeout(clear, 4000);
  root.querySelector('button')!.addEventListener('click', () => {
    clear();
    if (!undo || undo.label !== '엑셀에서 Step 가져오기') {
      ctx.notify('최근 변경이 달라졌어요. Plan에서 변경 내역을 확인하세요.');
      return;
    }
    if (onUndo) return onUndo(undo.run);
    void undo.run().then(() => {
      ctx.refresh();
      ctx.notify(plan.productName + ' · ' + plan.plan + ' 엑셀 가져오기를 되돌렸어요.');
    }, error => ctx.notify(message(error)));
  }, { once: true });
}

interface Pending {
  plan: Plan;
  snapshot?: Snapshot;
  productWrite?: Write;
  preview: ReturnType<typeof previewImport>;
}

async function importTarget(ctx: Context, product: string, name: string): Promise<Pick<Pending, 'plan' | 'snapshot' | 'productWrite'>> {
  const records = Array.from(ctx.data.plans.values());
  const matching = records.find(plan => plan.productName === product && plan.plan === name);
  if (matching) {
    const snapshot = await snapshotPlan(ctx.data, matching);
    const meta = splitDocument(snapshot.original).fields.mi_pack as RecordFields | undefined;
    if (matching.owner !== ctx.me || meta?.owner !== ctx.me) throw new Error('다른 담당자의 Plan이에요. 팩 가져오기를 사용하세요.');
    return { plan: matching, snapshot };
  }

  if (!pathSegment(product) || !pathSegment(name) || name.toLowerCase() === '_제품') {
    throw new Error('파일에 쓸 수 없는 제품 또는 Plan 이름이에요. 열 지정을 확인하세요.');
  }
  const directory = 'MI/제품/' + product + '/';
  const productPath = directory + '_제품.md';
  const productFile = await ctx.data.read(productPath);
  const previous = records.find(plan => plan.productName === product);
  let productId: string;
  let packVer = 0;
  let productWrite: Write | undefined;
  if (productFile !== null) {
    const { fields: props } = splitDocument(productFile);
    const pack = props.mi_pack as RecordFields | undefined;
    if (props.mi_type !== 'product' || typeof props.mi_id !== 'string' || props.name !== product || pack?.owner !== ctx.me
        || (previous && previous.productId !== props.mi_id)) {
      throw new Error('제품 정보 또는 담당자가 달라요. 기존 제품 원문을 확인하세요.');
    }
    productId = props.mi_id;
    packVer = Number(pack.ver) || 0;
  } else {
    if (previous) throw new Error('기존 제품의 _제품.md 파일을 복구한 뒤 다시 시도하세요.');
    productId = nextRandomId('P', id => records.some(plan => plan.productId === id));
    productWrite = { path: productPath, expected: null, text: frontmatter({
      mi_type: 'product', mi_id: productId, name: product, mi_pack: { owner: ctx.me, ver: 0 },
    }) };
  }
  const id = nextRandomId('PL', candidate => ctx.data.plans.has(candidate));
  return { plan: { id, path: directory + name + '.md', productId, productName: product, plan: name, owner: ctx.me, packVer }, productWrite };
}

export function emptyProduct(host: HTMLElement, ctx: Context, evaluation = false) {
  const prompt = evaluation ? '제품에서 평가를 시작해요. 제품을 추가한 뒤 평가 만들기를 누르세요.'
    : '제품을 추가하거나 엑셀에서 Step을 가져오세요.';
  host.innerHTML = '<div data-empty-product><div class="empty mi-empty-action"><span>' + prompt + '</span>' +
    '<div data-choices><button type="button" class="btn pri" data-create data-add-product>제품 추가</button>' +
    '<button type="button" class="btn" data-import>엑셀에서 가져오기</button></div></div>' +
    (evaluation ? '' : '<p class="meta">' + Object.values(planTerms).map(h).join('<br>') + '</p>') + '</div>';
  host.querySelector('[data-import]')!.addEventListener('click', () => openImport(ctx));
  host.querySelector('[data-create]')!.addEventListener('click', () => {
    if (!ctx.me.trim()) { ctx.notify('설정에서 내 이름을 입력한 뒤 만드세요.'); return; }
    const ui = dialog('빈 제품 만들기', 'box');
    ui.content.innerHTML = '<form><label class="mrow">제품 이름<input required maxlength="140"></label>' +
      '<p class="red" role="alert"></p><button class="btn pri" type="submit">만들기</button></form>';
    const input = ui.content.querySelector('input')!;
    input.focus();
    ui.content.querySelector('form')!.addEventListener('submit', async event => {
      event.preventDefault();
      if (ui.content.inert) return;
      ui.content.inert = true;
      ui.busy(true);
      try {
        const { plan, productWrite } = await importTarget(ctx, input.value.trim(), 'Plan');
        if (!productWrite) throw new Error('이미 있는 제품이에요. 다른 이름을 입력하세요.');
        await ctx.data.commit('빈 제품 만들기', [productWrite, ...importWrites(plan, undefined, [], null)]);
        ui.busy(false);
        ui.close();
        ctx.open('plan', plan.id);
        ctx.refresh();
      } catch (error) {
        ui.busy(false);
        ui.content.inert = false;
        ui.content.querySelector('[role=alert]')!.textContent = message(error);
        input.focus();
      }
    });
  });
}

export function openImport(ctx: Context, planId?: string, onUndo?: ImportUndo): void {
  const initial = planId ? ctx.data.plans.get(planId) : undefined;
  if (!ctx.me.trim()) { ctx.notify('설정에서 내 이름을 입력한 뒤 가져오세요.'); return; }
  if (initial && initial.owner !== ctx.me) { ctx.notify('다른 담당자의 Plan이에요. 팩 가져오기를 사용하세요.'); return; }

  const ui = dialog('엑셀에서 Step 가져오기', 'imp', initial ? initial.productName + ' · ' + initial.plan : '');
  let sheets: Sheet[] = [], selectedSheet = 0, headerIndex = 0, score = 0;
  let columns: Columns = {}, rule: KindRule = 'method', fileName = '', fileSize = 0;
  let productDefault = initial?.productName ?? '', target = '', error = '', loading = false;
  let sourceKey = '', newName = '', placement = '';
  let pending: Pending | undefined;
  let invalid = '';
  let ownerExplicit = false;
  let protectedOwner = false;
  const stageChoices = new Map<string,string>();
  let revision = 0;
  let category: Result | '' = '', page = 0;

  const current = () => sheets[selectedSheet];
  const controls = () => current()?.rows[headerIndex] ?? [];
  const mapHeader = () => {
    columns = guessColumns(controls());
    score = Object.keys(columns).length;
    // Only assignees require an explicit mapping on re-import.
    ownerExplicit = protectedOwner = false;
    stageChoices.clear();
  };
  const scan = () => {
    const header = detectHeader(current()?.rows ?? []);
    headerIndex = header.index;
    mapHeader();
    rule = defaultRule(columns);
    sourceKey = target = placement = '';
  };

  function render(): void {
    const sheet = current();
    const headers = controls();
    const preview = pending?.preview;
    const destination = pending?.plan;
    const subtitle = ui.overlay.querySelector<HTMLElement>('.mh .meta')!;
    subtitle.textContent = destination ? destination.productName + ' · ' + destination.plan
      : !sheet && initial ? initial.productName + ' · ' + initial.plan : '';
    const result = preview?.results ?? [];
    const counts = pending?.preview.counts ?? { new: 0, changed: 0, same: 0, missing: 0, review: 0 };
    const edits = counts.new + counts.changed;
    const applyLabel = !edits && pending?.preview.changed ? '파일에 없음 표시' : edits + '개 반영';
    const entries = category ? result.filter(entry => entry.result === category) : result;
    const pageRows = entries.slice(page * pageSize, (page + 1) * pageSize);
    const targets = distinctTargets(sheet ? mapRows(sheet, headerIndex, columns, productDefault, rule) : []);
    const source = targets.get(sourceKey);
    const choices = source && importTargets(source, ctx.data.plans.values(), initial);
    const active = ui.overlay.ownerDocument.activeElement as HTMLElement | null;
    const focusKey = active?.getAttribute('data-focus');
    const editingName = isTag(active, 'input') && active.matches('[data-product],[data-new-plan]');
    const draft = editingName ? { value: active.value, start: active.selectionStart, end: active.selectionEnd } : null;
    const scrollTop = ui.content.scrollTop;
    ui.content.innerHTML = '<div class="drop" data-drop>' + icon('table', 'lg') + '<div><b>'
      + h(fileName || '.xlsx 파일') + '</b>'
      + (fileName ? ' <span class="meta">· ' + (fileSize ? h(Math.ceil(fileSize / 1024)) + ' KB · ' : '') + sheets.length + '개 시트</span>' : '')
      + '<div class="meta">끌어 놓거나 고르세요. Excel에서 복사한 범위를 Ctrl+V로 붙여 넣을 수 있어요.</div></div>'
      + '<span class="sp"></span><button type="button" class="btn" data-pick data-focus="pick">' + (fileName ? '다른 파일' : '파일 고르기')
      + '</button><input type="file" hidden accept=".xlsx"></div>'
      + (sheet ? '<div class="mrow"><span>시트</span><div class="cnts">' + sheets.map((item, index) =>
        '<button type="button" class="chip' + (index === selectedSheet ? ' on' : '') + '" data-sheet="' + index + '" data-focus="sheet-' + index
        + '" aria-pressed="' + (index === selectedSheet) + '">' + h(item.name) + '</button>').join('') + '</div></div>'
        + '<div class="mrow"><label for="mi-import-header">머리글 줄</label><div class="cnts">'
        + '<input id="mi-import-header" type="number" data-header data-focus="header" min="1" max="' + (sheet.rowNumbers.at(-1) ?? 1)
        + '" value="' + (sheet.rowNumbers[headerIndex] ?? 1) + '"> <span class="meta">자동 탐지 · 별칭 ' + score + '개 일치</span>'
        + '<button type="button" class="chip" data-change-header>바꾸기</button></div></div>'
        + '<div class="mrow"><span>열 지정</span><div class="maps">' + fieldKeys.map(field =>
          '<div><label for="mi-import-' + field + '">' + fields[field] + '</label><select class="mono" id="mi-import-' + field
          + '" data-column="' + field + '" data-focus="col-' + field + '"><option value="">지정 안 함</option>'
          + headers.map((value, index) => value?.trim() ? '<option value="' + index + '"' + (columns[field] === index && !(field === 'owner' && protectedOwner) ? ' selected' : '')
            + '>' + h(value) + ' (' + (index + 1) + '열)</option>' : '').join('') + '</select></div>').join('')
        + '<div><b>기타 열 ' + headers.filter((name, index) => name?.trim() && !Object.values(columns).includes(index)).length
        + '</b><span class="meta">가져오기 메모로 보존</span></div></div></div>'
        + '<div class="mrow"><label for="mi-import-rule">행 구분</label><div class="cnts">'
        + '<select id="mi-import-rule" data-rule data-focus="rule">' + [
          ['method', '방식 열이 채워진 행은 MI Step'], ['all-mi', '모든 행을 MI Step으로 가져오기'], ['group-code', '코드가 000으로 끝나는 행은 공정 묶음'],
        ].map(([key, title]) => '<option value="' + key + '"' + (rule === key ? ' selected' : '') + '>' + title + '</option>').join('') + '</select></div></div>'
        + '<div class="mrow"><label for="mi-import-product">제품·Plan</label><div class="cnts">'
        + '<input id="mi-import-product" data-product data-focus="product" aria-label="기본 제품 이름" placeholder="기본 제품 이름" value="' + h(productDefault) + '">'
        + (targets.size > 1 ? '<select data-source data-focus="source" aria-label="가져올 행"><option value="">가져올 행 선택</option>'
          + [...targets].map(([key, value]) => '<option value="' + h(key) + '"' + (key === sourceKey ? ' selected' : '') + '>'
            + h(value.product + ' · ' + value.plan) + '</option>').join('') + '</select>' : '')
        + (choices ? '<select data-target data-focus="target" aria-label="반영할 제품과 Plan" title="' + h(planTerms.plan) + '">'
          + [...choices.existing].map(([key, name]) => '<option value="' + h(key) + '"' + (key === target ? ' selected' : '') + '>'
            + h(source!.product + ' · ' + name) + '</option>').join('')
          + '<option value="new"' + (target === 'new' ? ' selected' : '') + '>새 Plan</option></select>'
          + (target === 'new' ? '<input data-new-plan data-focus="new-plan" aria-label="새 Plan 이름" placeholder="새 Plan 이름" maxlength="140" value="' + h(newName) + '">' : '')
          + (choices.suggestion && choices.existing.get(target) !== choices.suggestion ? '<span class="meta" data-suggestion>시트와 이름이 같은 ' + h(choices.suggestion) + ' Plan도 있어요.</span>' : '') : '')
        + (source && productDefault && source.product !== productDefault
          ? '<span class="meta">파일의 제품 ' + h(source.product) + '에 반영해요. 기본 제품을 쓰지 않아요.</span>' : '')
        + '</div></div>'
        + (preview?.unmatched.length ? '<div class="mrow"><span>셋업 확인</span><div class="cnts">'
          + preview.unmatched.map((raw, i) => '<label>' + h(raw)
            + ' <select data-stage-choice="' + h(raw) + '" data-focus="stage-' + i + '" aria-label="' + h(raw + ' 셋업 단계') + '">'
            + '<option value="">메모에 남기기</option>' + stages.map((stage, index) =>
              '<option value="' + (index + 1) + '"' + (stageChoices.get(raw) === String(index + 1) ? ' selected' : '') + '>' + stage + '</option>').join('')
            + '</select></label>').join('') + '</div></div>' : '')
        + (preview ? '<div class="mrow"><span>공정 묶음</span><div class="cnts" data-destinations>'
          + (preview.unknown ? '<label>묶음 없는 새 행 ' + preview.unknown + '개 <select data-placement data-focus="placement">'
            + '<option value="">미분류</option><option value="estimate"' + (placement === 'estimate' ? ' selected' : '') + '>공정 행·코드로 추정</option>'
            + preview.choices.map(group => '<option value="group:' + h(group.code) + '"' + (placement === 'group:' + group.code ? ' selected' : '') + '>' + h(group.label) + '</option>').join('')
            + '</select></label>' : '')
          + '<span class="meta">미분류 ' + preview.noGroup + ' · 셋업 없음 ' + preview.noStage + '</span>'
          + preview.destinations.map(group => '<span class="tnum">· ' + h(group.label) + ' ' + group.before + ' → ' + group.after + '</span>').join('')
          + '</div></div>' : '')
        + '<div class="mrow"><span>결과</span><div class="cnts">' + categories.map(key =>
          '<button type="button" class="chip' + (category === key ? ' on' : '') + '" data-category="' + key + '" data-focus="result-' + key
          + '" aria-pressed="' + (category === key) + '">' + labels[key] + ' ' + counts[key] + '</button>').join('') + '</div></div>'
        + (result.length && destination ? '<table class="dt"><thead><tr><th>제품 · Plan</th><th>Step</th><th>이름</th><th>PPID</th><th>바뀌는 값</th><th>결과</th></tr></thead><tbody>'
          + pageRows.map(item => '<tr><td class="mi-import-detail">' + h(destination.productName + ' · ' + destination.plan)
            + '</td><td class="mi-import-detail tnum">' + h(item.code) + '</td><td class="mi-import-detail">' + h(item.name)
            + '</td><td class="mi-import-detail">' + h(item.ppid || '—') + '</td><td class="mi-import-detail">'
            + h(item.detail || '—') + (item.display ? '<div class="meta">표시값 · ' + h(item.display) + '</div>' : '')
            + '</td><td>' + labels[item.result] + '</td></tr>').join('') + '</tbody></table>' : '')
        + (entries.length > pageSize ? '<div class="cnts mi-product-pages"><button type="button" class="btn" data-page="-1"'
          + (page ? '' : ' disabled') + '>이전</button><span class="meta">' + (page + 1) + ' / ' + Math.ceil(entries.length / pageSize)
          + '</span><button type="button" class="btn" data-page="1"' + ((page + 1) * pageSize >= entries.length ? ' disabled' : '') + '>다음</button></div>' : '') : '')
      + (sheet ? '<div class="meta">제품·Plan·Step 코드로 맞춰요. 셋업은 단계 이름이나 1~6으로 맞춰요. 빈 셀은 기존 단계를 유지해요. 기존 담당은 직접 지정할 때만 바뀌어요. 이슈 연결은 유지하고 빠진 Step은 파일에 없음으로 표시해요.</div>' : '')
      + (loading ? '<div class="meta" role="status">미리보기를 준비 중이에요.</div>' : '')
      + (error && !invalid ? '<div class="banner red" role="alert">' + h(error) + '</div>' : '');
    ui.footer.innerHTML = '<span class="meta">반영 전에는 아무것도 저장하지 않아요. 반영 후에는 되돌릴 수 있어요.</span><span class="sp"></span>'
      + '<button type="button" class="btn" data-close>취소</button><button type="button" class="btn pri" data-apply'
      + (pending?.preview.changed && !loading ? '' : ' disabled') + '>' + applyLabel + '</button>';
    hydrateIcons(ui.content);
    ui.content.scrollTop = scrollTop;
    const field = invalid && ui.content.querySelector<HTMLElement>('[data-focus="' + invalid + '"]');
    if (field && error) {
      const reason = ui.content.ownerDocument.createElement('span');
      reason.className = 'red';
      reason.id = 'mi-import-problem';
      reason.setAttribute('role', 'alert');
      reason.textContent = error;
      field.after(reason);
      field.setAttribute('aria-invalid', 'true');
      field.setAttribute('aria-describedby', reason.id);
      if (!editingName) {
        field.focus();
        reason.scrollIntoView({ block: 'nearest' });
      }
    }
    if (focusKey && (!field || editingName)) {
      const next = Array.from(ui.content.querySelectorAll<HTMLElement>('[data-focus]'))
        .find(element => element.dataset.focus === focusKey);
      next?.focus({ preventScroll: true });
      if (draft && isTag(next, 'input') && next.value === draft.value.trim()) {
        next.value = draft.value;
        next.setSelectionRange(draft.start, draft.end);
      }
    }
  }

  async function recalculate(editingName = false): Promise<void> {
    const ticket = ++revision;
    const sheet = current();
    pending = undefined;
    category = '';
    page = 0;
    loading = !!sheet;
    error = invalid = '';
    protectedOwner = false;
    if (!editingName) render();
    if (!sheet) return;
    try {
      invalid = 'col-code';
      if (columns.code === undefined) throw new Error('Step 코드 열을 지정하세요.');
      const rows = mapRows(sheet, headerIndex, columns, productDefault, rule, stageChoices);
      if (!rows.length) { invalid = 'header'; throw new Error('머리글 아래에 데이터가 없어요. 머리글 줄을 확인하세요.'); }
      if (!rows.some(row => row.code)) throw new Error('Step 코드가 비어 있어요. 코드가 있는 열을 지정하세요.');
      const targets = distinctTargets(rows);
      const initialKey = initial ? targetKey(initial.productName, initial.plan) : '';
      if (!targets.has(sourceKey)) {
        sourceKey = targets.has(initialKey) ? initialKey : targets.size === 1 ? [...targets.keys()][0] : '';
        target = '';
      }
      const selected = targets.get(sourceKey);
      invalid = targets.size ? 'source' : 'product';
      if (!selected) throw new Error(targets.size ? '가져올 행의 제품과 Plan을 선택하세요.' : '제품 이름을 입력하세요.');
      const choices = importTargets(selected, ctx.data.plans.values(), initial);
      if (!target) {
        target = choices.preferred;
        newName = choices.existing.has(targetKey(selected.product, selected.plan)) ? '' : selected.plan;
      }
      if (!pathSegment(selected.product)) {
        invalid = columns.product === undefined ? 'product' : 'col-product';
        throw new Error('파일에 쓸 수 있는 제품 이름을 입력하세요.');
      }
      invalid = 'target';
      const name = target === 'new' ? newName : choices.existing.get(target);
      if (target === 'new') {
        invalid = 'new-plan';
        if (!name || !pathSegment(name)) throw new Error('파일에 쓸 수 있는 새 Plan 이름을 입력하세요.');
        if (choices.existing.has(targetKey(selected.product, name))) throw new Error('이미 있는 Plan이에요. 다른 이름을 입력하세요.');
      }
      if (!name) throw new Error('반영할 Plan을 다시 선택하세요.');
      const resolved = await importTarget(ctx, selected.product, name);
      if (ticket !== revision || !ui.overlay.open) return;
      const incoming = rows.filter(row => targetKey(row.product, row.plan) === sourceKey);
      const previous = resolved.snapshot?.rows ?? [];
      const preview = previewImport(incoming, previous, { preserveOwner: !ownerExplicit,
        estimate: placement === 'estimate', fallback: placement.startsWith('group:') ? placement.slice(6) : undefined });
      protectedOwner = !ownerExplicit && previous.length > 0 && !preview.results.some(row => row.result === 'new');
      pending = { ...resolved, preview };
      invalid = '';
      if (!preview.changed && !preview.results.some(row => row.result === 'review')) {
        error = '바뀐 Step이 없어요. 반영할 제품과 Plan을 확인하세요.';
        invalid = 'target';
      } else if (!preview.changed && preview.results.length && preview.results.every(row => row.result === 'review')) {
        error = preview.results[0].detail;
        invalid = error.includes('구분') ? 'rule' : error.includes('셋업') ? 'col-stage'
          : error.includes('다음 Lot') ? 'col-next_lot' : 'col-code';
      }
    } catch (failure) {
      if (ticket === revision) error = message(failure);
    } finally {
      if (ticket === revision && ui.overlay.open) { loading = false; render(); }
    }
  }

  async function receive(file: File): Promise<void> {
    const ticket = ++revision;
    pending = undefined;
    loading = true;
    error = invalid = '';
    render();
    try {
      if (file.size > 128 * 1024 * 1024 || !/\.xlsx$/i.test(file.name)) throw new Error('128MB 이하의 .xlsx 파일을 고르세요.');
      const parsed = await parseXlsx(new Uint8Array(await file.arrayBuffer()));
      if (ticket !== revision || !ui.overlay.open) return;
      sheets = parsed;
      fileName = file.name;
      fileSize = file.size;
      selectedSheet = Math.max(0, sheets.findIndex(sheet => sheet.name === initial?.plan));
      scan();
      await recalculate();
    } catch (failure) {
      if (ticket !== revision || !ui.overlay.open) return;
      sheets = [];
      fileName = '';
      error = message(failure);
      loading = false;
      render();
    }
  }

  let committing = false;
  async function apply(): Promise<void> {
    const job = pending;
    if (!job?.preview.changed || loading || committing) return;
    committing = true;
    ui.busy(true);
    const button = ui.footer.querySelector<HTMLButtonElement>('[data-apply]');
    if (button) button.disabled = true;
    ui.content.inert = true;
    const progress = ui.footer.querySelector<HTMLElement>('.meta')!;
    progress.setAttribute('role', 'status');
    const { counts } = job.preview;
    const count = (counts.new + counts.changed).toLocaleString('ko');
    const summary = count + '행' + (counts.missing ? ' · 파일에 없음 ' + counts.missing + '행' : '');
    progress.textContent = summary + ' 확인 중';
    try {
      const latest = ctx.data.plans.get(job.plan.id);
      if (job.snapshot && (!latest || latest.owner !== ctx.me)) throw new Error('Plan 담당자가 바뀌었어요. 가져오기를 다시 열어 주세요.');
      const writes = importWrites(job.plan, job.snapshot, job.preview.rows, {
        file: fileName || '클립보드', sheet: current().name, header_row: current().rowNumbers[headerIndex], imported: new Date().toISOString(),
      });
      if (job.productWrite) writes.unshift(job.productWrite);
      progress.innerHTML = '<progress aria-label="Step 저장 중"></progress> ' + summary + ' 저장 중';
      await ctx.data.commit('엑셀에서 Step 가져오기', writes);
      ui.busy(false);
      ui.close();
      showImportResult(ctx, ui.overlay.ownerDocument, job.plan, job.preview.counts, initial?.id === job.plan.id ? onUndo : undefined);
      // The active Plan already subscribes to the committed table and metadata.
      if (initial?.id !== job.plan.id) ctx.open('plan', job.plan.id);
    } catch (failure) {
      error = message(failure);
      render();
    } finally {
      committing = false;
      ui.busy(false);
      ui.content.inert = false;
    }
  }

  ui.overlay.addEventListener('click', event => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (!button || committing) return;
    if (button.hasAttribute('data-change-header')) {
      const input = ui.content.querySelector<HTMLInputElement>('[data-header]');
      input?.focus();
      input?.select();
    }
    if (button.hasAttribute('data-pick')) ui.content.querySelector<HTMLInputElement>('input[type=file]')?.click();
    if (button.dataset.sheet !== undefined) {
      selectedSheet = Number(button.dataset.sheet);
      scan();
      void recalculate();
    }
    if (button.dataset.category) {
      category = category === button.dataset.category ? '' : button.dataset.category as Result;
      page = 0;
      render();
    }
    if (button.dataset.page) { page += Number(button.dataset.page); render(); }
    if (button.hasAttribute('data-apply')) void apply();
  });
  // Blur replaces the Apply button before its click. Invalidate the old destination
  // immediately, but wait for typing and IME composition to finish before rendering.
  let previewTimer: ReturnType<typeof setTimeout> | undefined;
  function editDestination(event: Event) {
    const input = event.target as HTMLInputElement;
    if (committing || !input.matches('[data-product],[data-new-plan]')) return;
    clearTimeout(previewTimer);
    const ticket = ++revision;
    pending = undefined;
    ui.footer.querySelector<HTMLButtonElement>('[data-apply]')!.disabled = true;
    if (event.type === 'compositionstart' || (event as InputEvent).isComposing) return;
    if (input.hasAttribute('data-product')) { productDefault = input.value.trim(); target = placement = ''; }
    else newName = input.value.trim();
    previewTimer = setTimeout(() => {
      if (ticket === revision && ui.overlay.open) void recalculate(true);
    }, 150);
  }
  ui.content.addEventListener('compositionstart', editDestination);
  ui.content.addEventListener('compositionend', editDestination);
  ui.content.addEventListener('input', editDestination);
  ui.content.addEventListener('change', event => {
    if (committing) return;
    const input = event.target as HTMLInputElement;
    if (input.type === 'file') {
      const file = input.files?.[0];
      if (file) void receive(file);
      return;
    }
    if (input.hasAttribute('data-stage-choice')) {
      const raw = input.dataset.stageChoice;
      if (!raw) return;
      if (input.value) stageChoices.set(raw, input.value);
      else stageChoices.delete(raw);
      ui.footer.querySelector<HTMLButtonElement>('[data-apply]')!.disabled = true;
      void recalculate(true);
      return;
    }
    placement = input.hasAttribute('data-placement') ? input.value : '';
    if (input.hasAttribute('data-header')) {
      const index = current().rowNumbers.indexOf(Number(input.value));
      if (index < 0) {
        revision++;
        pending = undefined;
        loading = false;
        invalid = 'header';
        error = '표시된 행 번호를 입력하세요.';
        render();
        return;
      }
      headerIndex = index;
      mapHeader();
      rule = defaultRule(columns);
    } else if (input.dataset.column) {
      const field = input.dataset.column as Field;
      if (field === 'owner') ownerExplicit = true;
      if (field === 'stage') stageChoices.clear();
      delete columns[field];
      if (input.value !== '') {
        const index = Number(input.value);
        for (const previous of fieldKeys) if (columns[previous] === index) delete columns[previous];
        columns[field] = index;
      }
    } else if (input.hasAttribute('data-rule')) rule = input.value as KindRule;
    else if (input.hasAttribute('data-source')) { sourceKey = input.value; target = ''; }
    else if (input.hasAttribute('data-target')) target = input.value;
    else if (!input.hasAttribute('data-placement')) return;
    void recalculate();
  });
  ui.content.addEventListener('dragover', event => { if ((event.target as HTMLElement).closest('[data-drop]')) event.preventDefault(); });
  ui.content.addEventListener('drop', event => {
    if (!(event.target as HTMLElement).closest('[data-drop]')) return;
    event.preventDefault();
    const file = event.dataTransfer?.files[0];
    if (file && !committing) void receive(file);
  });
  ui.overlay.addEventListener('paste', event => {
    if (committing || !event.clipboardData) return;
    const html = event.clipboardData.getData('text/html');
    const plain = event.clipboardData.getData('text/plain');
    if ((event.target as HTMLElement).closest('input') && !html && !/[\t\r\n]/.test(plain)) return;
    event.preventDefault();
    try {
      sheets = [parseClipboard(html, plain, initial?.plan ?? '가져온 Plan', ui.overlay.ownerDocument)];
      selectedSheet = 0;
      fileName = '클립보드';
      fileSize = 0;
      scan();
      void recalculate();
    } catch (failure) {
      revision++;
      pending = undefined;
      loading = false;
      invalid = '';
      error = message(failure);
      render();
    }
  });
  render();
}

function distinctTargets(rows: ReturnType<typeof mapRows>) {
  return new Map(rows.filter(row => row.product && row.plan).map(row =>
    [targetKey(row.product, row.plan), { product: row.product, plan: row.plan }]));
}
