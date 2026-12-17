
import type { Context, Plan, RecordFields, Write } from '../contract';
import { splitDocument } from '../data/markdown';
import { dialog, escapeHtml as h, hydrateIcons, icon, message } from '../import/dialog';
import { patchHeader, pathSegment } from '../import/planFile';
import { buildPack, packWrites, previewPack, unpack, validProductName, type Pack, type PackStatus } from './pack';

const metadata = (text: string) => splitDocument(text).fields;
const statusLabels: Record<PackStatus, string> = { new: '새로', same: '같음', changed: '바뀜', local: '내 쪽이 바뀜' };
const productPath = (name: string) => 'MI/제품/' + name + '/';

interface Export {
  fileName: string;
  bytes: Uint8Array<ArrayBuffer>;
  writes: Write[];
  oldVersion: number;
  version: number;
  files: string[];
}

async function prepareExport(ctx: Context, plan: Plan): Promise<Export> {
  if (!ctx.me.trim() || plan.owner !== ctx.me || !validProductName(plan.productName)) {
    throw new Error('제품 담당자만 팩을 내보낼 수 있어요. 설정에서 내 이름을 확인하세요.');
  }
  const directory = productPath(plan.productName);
  const recordPath = directory + '_제품.md';
  const original = await ctx.data.read(recordPath);
  if (original === null) throw new Error('제품 정보 파일을 찾을 수 없어요. _제품.md를 확인하세요.');
  const product = metadata(original);
  const current = product.mi_pack as RecordFields | undefined;
  const oldVersion = Number(current?.ver);
  if (current?.owner !== ctx.me || product.mi_id !== plan.productId || product.name !== plan.productName
      || !Number.isSafeInteger(oldVersion) || oldVersion < 0 || oldVersion >= Number.MAX_SAFE_INTEGER) {
    throw new Error('제품 파일의 담당, 제품 이름 또는 버전을 확인하세요.');
  }
  const plans = [...ctx.data.plans.values()].filter(item => item.productId === plan.productId);
  const exported_at = new Date().toISOString();
  const version = oldVersion + 1;
  const packMeta = { owner: ctx.me, ver: version, exported: exported_at };
  const updated = patchHeader(original, 'mi_pack', packMeta);
  const files = new Map([['_제품.md', updated]]);
  const writes: Write[] = [{ path: recordPath, text: updated, expected: original }];
  for (const item of plans) {
    const name = item.plan + '.md';
    if (item.owner !== ctx.me || item.path !== directory + name || !pathSegment(name) || files.has(name)) {
      throw new Error('제품 폴더와 Plan 담당을 확인하세요.');
    }
    const text = await ctx.data.read(item.path);
    if (text === null) throw new Error('Plan 파일을 찾을 수 없어요. (' + name + ')');
    const fields = metadata(text);
    const recordedPack = fields.mi_pack as RecordFields | undefined;
    if (recordedPack?.owner !== ctx.me || fields.mi_id !== item.id) throw new Error('Plan 속성이 바뀌었어요. (' + name + ')');
    const planText = patchHeader(text, 'mi_pack', packMeta);
    const sidecar = fields.steps_file;
    if (typeof sidecar === 'string') {
      if (!pathSegment(sidecar) || !sidecar.endsWith('.steps.tsv') || files.has(sidecar)) throw new Error('Plan Step 옆 파일을 확인하세요.');
      const path = directory + sidecar;
      const tsv = await ctx.data.read(path);
      if (tsv === null) throw new Error('Plan Step 옆 파일이 없어요. (' + sidecar + ')');
      files.set(sidecar, tsv);
      // An expected-content write also checks the sidecar snapshot against an intervening edit.
      writes.push({ path, text: tsv, expected: tsv });
    }
    files.set(name, planText);
    writes.push({ path: item.path, text: planText, expected: text });
  }
  const packed = buildPack({
    product: { id: plan.productId, name: plan.productName }, owner: ctx.me, ver: version, exported_at,
  }, files, metadata);
  return { fileName: 'MI-팩_' + plan.productName + '_v' + version + '.zip', bytes: packed.bytes, writes, version, oldVersion, files: [...files.keys()] };
}

function download(doc: Document, bytes: Uint8Array<ArrayBuffer>, name: string): void {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }));
  const anchor = doc.createElement('a');
  anchor.href = url;
  anchor.download = name;
  doc.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function exportModal(ctx: Context, plan: Plan): void {
  const ui = dialog('제품 팩 내보내기', 'exp', plan.productName);
  let exported: Export | undefined;
  let error = '';
  let saving = false;

  function render() {
    ui.content.innerHTML = exported ? '<div class="mrow"><span>버전</span><b>v' + exported.oldVersion + ' → v' + exported.version + '</b></div>'
      + '<div class="mrow"><span>파일 이름</span><span class="mono">' + h(exported.fileName) + '</span></div>'
      + '<div class="mrow"><span>포함 파일</span><ul>' + exported.files.map(file => '<li>' + h(file) + '</li>').join('') + '</ul></div>'
      : error ? '' : '<div role="status" class="meta">팩에 담을 파일을 읽고 있어요.</div>';
    if (error) ui.content.insertAdjacentHTML('beforeend', '<div class="banner red" role="alert">' + h(error) + '</div>');
    ui.footer.innerHTML = '<span class="sp"></span><button type="button" class="btn" data-close>취소</button>'
      + '<button type="button" class="btn pri" data-export' + (exported && !saving ? '' : ' disabled') + '>ZIP 저장</button>';
  }

  ui.footer.addEventListener('click', async event => {
    if (!(event.target as HTMLElement).closest('[data-export]') || !exported || saving) return;
    const job = exported;
    saving = true;
    ui.busy(true);
    render();
    try {
      if (ctx.data.plans.get(plan.id)?.owner !== ctx.me) throw new Error('담당 정보가 바뀌었어요. 다시 열어 주세요.');
      await ctx.data.commit('제품 팩 내보내기', job.writes);
      download(ui.overlay.ownerDocument, job.bytes, job.fileName);
      ui.busy(false);
      ui.close();
      ctx.notify(job.fileName + ' 저장을 요청했어요.');
      ctx.refresh();
    } catch (failure) {
      exported = undefined;
      error = message(failure);
    } finally {
      saving = false;
      ui.busy(false);
      if (ui.overlay.open) render();
    }
  });
  render();
  void prepareExport(ctx, plan).then(
    result => { if (ui.overlay.open) { exported = result; render(); } },
    failure => { if (ui.overlay.open) { error = message(failure); render(); } },
  );
}

function importModal(ctx: Context, plan?: Plan): void {
  const ui = dialog(plan ? '팩 새로 가져오기' : '제품 팩 가져오기', 'pack', plan?.productName);
  let archive: Pack | undefined;
  let preview: Awaited<ReturnType<typeof previewPack>> | undefined;
  let fileName = '', error = '', loading = false, applying = false;
  let revision = 0;

  function render() {
    const info = archive?.manifest;
    const warn = !!preview?.entries.some(item => item.status === 'local')
      || (info !== undefined && preview?.priorVersion !== undefined && info.ver < preview.priorVersion);
    ui.content.innerHTML = '<div class="drop" data-drop>' + icon('pack', 'lg') + '<div><b>' + h(fileName || '제품 팩 ZIP')
      + '</b><div class="meta">파일을 끌어 놓거나 고르세요.</div></div><span class="sp"></span>'
      + '<button type="button" class="btn" data-pick>' + (fileName ? '다른 파일' : '파일 고르기') + '</button>'
      + '<input type="file" hidden accept=".zip"></div>'
      + (info && preview ? '<div class="mrow"><span>제품 팩</span><b>' + h(info.product.name + ' · v' + info.ver + ' · ' + info.owner) + '</b></div>'
        + '<table class="dt"><thead><tr><th>파일</th><th>결과</th></tr></thead><tbody>' + preview.entries.map(file =>
          '<tr><td class="mono">' + h(file.name) + '</td><td class="' + (file.status === 'local' ? 'orange' : '') + '">'
          + statusLabels[file.status] + '</td></tr>').join('') + '</tbody></table>'
        + (warn ? '<div class="banner" role="alert"><label><input type="checkbox" data-confirm> '
          + '내 쪽이 바뀌었거나 이전 버전인 파일을 확인했어요.</label></div>' : '') : '')
      + (loading ? '<div class="meta" role="status">파일 경로와 해시를 확인하고 있어요.</div>' : '')
      + (error ? '<div class="banner red" role="alert">' + h(error) + '</div>' : '');
    ui.footer.innerHTML = '<span class="meta">덮어쓸 원본은 보관해요.</span><span class="sp"></span>'
      + '<button type="button" class="btn" data-close>취소</button><button type="button" class="btn pri" data-apply'
      + (!preview || loading || applying || warn ? ' disabled' : '') + '>반영</button>';
    ui.content.inert = applying;
    hydrateIcons(ui.content);
  }

  async function receive(file: File) {
    const ticket = ++revision;
    archive = preview = undefined;
    loading = true;
    error = '';
    fileName = file.name;
    render();
    try {
      if (file.size > 128 * 1024 * 1024 || !/\.zip$/i.test(file.name)) throw new Error('128MB 이하의 제품 팩 ZIP을 고르세요.');
      const loaded = await unpack(new Uint8Array(await file.arrayBuffer()), metadata);
      const id = loaded.manifest.product.id;
      const name = loaded.manifest.product.name;
      if (plan && (plan.productId !== id || plan.productName !== name)) throw new Error('현재 열린 제품에 맞는 팩을 고르세요.');
      if ([...ctx.data.plans.values()].some(item => item.productId === id && !item.path.startsWith(productPath(name)))) {
        throw new Error('같은 제품이 다른 폴더에 있어요. 제품 폴더를 먼저 확인하세요.');
      }
      const existing = await previewPack(loaded, path => ctx.data.read(path));
      const product = existing.entries.find(item => item.name === '_제품.md');
      if (product?.previous !== undefined && product.previous !== null && metadata(product.previous).mi_id !== id) {
        throw new Error('이름이 같은 다른 제품이 있어요. 올바른 제품 팩을 고르세요.');
      }
      for (const item of existing.entries) {
        if (item.name === '_제품.md' || !item.name.endsWith('.md')) continue;
        const newId = metadata(item.text).mi_id as string;
        const indexed = ctx.data.plans.get(newId);
        if ((indexed && indexed.path !== item.path) || (item.previous !== null && metadata(item.previous).mi_id !== newId)) {
          throw new Error('Plan 식별자가 다른 파일과 겹쳐요. (' + item.name + ')');
        }
      }
      if (ticket !== revision || !ui.overlay.open) return;
      archive = loaded;
      preview = existing;
    } catch (failure) {
      if (ticket === revision) error = message(failure);
    } finally {
      if (ticket === revision && ui.overlay.open) { loading = false; render(); }
    }
  }

  ui.overlay.addEventListener('click', async event => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (!button || applying) return;
    if (button.hasAttribute('data-pick')) ui.content.querySelector<HTMLInputElement>('input[type=file]')?.click();
    if (!button.hasAttribute('data-apply') || button.disabled || !preview || !archive) return;
    const job = preview;
    const product = archive.manifest.product;
    applying = true;
    ui.busy(true);
    render();
    try {
      const same = job.entries.filter(entry => entry.status === 'same');
      const current = await Promise.all(same.map(entry => ctx.data.read(entry.path)));
      if (same.some((entry, index) => entry.previous !== current[index])) {
        throw new Error('미리보기 이후 파일이 바뀌었어요. 팩을 다시 골라 확인하세요.');
      }
      await ctx.data.commit('제품 팩 가져오기', packWrites(job));
      ui.busy(false);
      ui.close();
      ctx.notify(product.name + ' 팩을 반영했어요.');
      const target = plan?.id ?? job.entries
        .filter(item => item.name !== '_제품.md' && item.name.endsWith('.md'))
        .map(item => metadata(item.text).mi_id as string)[0];
      if (target) ctx.open('plan', target);
      ctx.refresh();
    } catch (failure) {
      preview = undefined;
      error = message(failure);
    } finally {
      applying = false;
      ui.busy(false);
      if (ui.overlay.open) render();
    }
  });
  ui.content.addEventListener('change', event => {
    const input = event.target as HTMLInputElement;
    if (input.hasAttribute('data-confirm')) {
      const apply = ui.footer.querySelector<HTMLButtonElement>('[data-apply]');
      if (apply) apply.disabled = !input.checked || !preview || applying;
    }
    const file = input.files?.[0];
    if (file && !applying) void receive(file);
  });
  ui.content.addEventListener('dragover', event => { if ((event.target as HTMLElement).closest('[data-drop]')) event.preventDefault(); });
  ui.content.addEventListener('drop', event => {
    if (!(event.target as HTMLElement).closest('[data-drop]')) return;
    event.preventDefault();
    const file = event.dataTransfer?.files[0];
    if (file && !applying) void receive(file);
  });
  render();
}

export function openPack(ctx: Context, mode: 'in' | 'out', planId?: string): void {
  const plan = planId ? ctx.data.plans.get(planId) : undefined;
  if (mode === 'in') { importModal(ctx, plan); return; }
  if (!plan) { ctx.notify('내보낼 제품의 Plan을 먼저 여세요.'); return; }
  if (!ctx.me.trim() || plan.owner !== ctx.me) { ctx.notify('제품 담당자만 팩을 내보낼 수 있어요.'); return; }
  exportModal(ctx, plan);
}
