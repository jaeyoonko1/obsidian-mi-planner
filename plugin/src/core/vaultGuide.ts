import { sha256 } from './hash';
import { ISSUE_MARK_LABELS, ISSUE_PRIORITY_LABELS, ISSUE_STATUS_LABELS, STAGE_LABELS } from './model';
import { PLAN_COLUMNS } from './plan/table';
import { DEFAULT_LEVELS, fieldList, levelList, type Definitions } from './structure/definitions';

export const GUIDE = 'MI/_설명서.md';
export const SCHEMA = 'MI/.mi/schema.json';
type Field = { label: string; type: string; allowed?: (string | number)[]; labels?: Record<string,string> };
const field = (label: string, type = 'string', allowed?: (string | number)[]): Field => ({ label, type, allowed });
const choice = (label: string, labels: Record<string,string>): Field =>
  ({ ...field(label, 'string', Object.keys(labels)), labels });

export function vaultSchema(defs: Definitions) {
  const levels = levelList(defs.levels, DEFAULT_LEVELS);
  const custom = Object.fromEntries(fieldList(defs.fields).map(f =>
    [f.key, field(f.name, f.type + (f.list ? '[]' : ''), f.options)]));
  const base = (kind: string) => ({ mi_type: field('종류', 'string', [kind]), mi_id: field('고유 번호') });
  const order = field('정렬 순서','number'), pack = field('팩 담당·버전·내보낸 시각','object');
  const columns: Record<typeof PLAN_COLUMNS[number], Field> = {
    id: field('Step 번호'), code: field('코드'), name: field('이름'),
    kind: choice('종류', { proc:'공정', mi:'검사·계측' }), method: field('방식'),
    tool_group: field('설비군'), tool: field('설비'), ppid: field('레시피'),
    stage: { ...field('셋업 단계','integer',Object.keys(STAGE_LABELS).map(Number)), labels: STAGE_LABELS },
    owner: field('담당'), next_lot: field('다음 Lot','date'), note: field('메모'),
  };
  return {
    version: 1, levels,
    files: {
      issue: { path:'MI/이슈/T-*.md', fields: {
        ...base('issue'), title: field('제목'), aliases: field('별칭','string[]'), mi_order: order,
        level: choice('수준', Object.fromEntries((levels.length ? levels : DEFAULT_LEVELS).map(l => [l.key,l.name]))),
        parent: field('상위 이슈'), status: choice('상태', ISSUE_STATUS_LABELS),
        priority: choice('우선순위', ISSUE_PRIORITY_LABELS), mark: choice('표시', ISSUE_MARK_LABELS),
        planned: field('할 날','date'), due: field('납기','date'), requester: field('요청자'),
        assignee: field('담당자'), labels: field('라벨','string[]'),
        step: field('Step 번호'), created: field('만든 시각','datetime'), updated: field('바꾼 시각','datetime'), ...custom,
      } },
      journal: { path:'MI/일지/YYYY/YYYY-MM-DD.md', fields: base('journal'), marks:['[ ]','[x]','[*]','[!]'] },
      note: { path:'MI/노트/**/*.md', folderNote:'X/X.md는 X의 본문이며 하위 노트와 같은 폴더에 둡니다.', fields: { ...base('note'), mi_order: order, mi_issue: field('연결 이슈'),
        mi_step: field('연결 Step'), tags: field('태그','string[]') } },
      product: { path:'MI/제품/*/_제품.md', fields: { ...base('product'), name:field('제품명'), mi_pack:pack } },
      plan: { path:'MI/제품/*/*.md', fields: { ...base('plan'), product:field('제품 번호'), plan:field('Plan 코드'),
        source:field('가져온 파일·시트·머리글·시각','object'), mi_pack:pack, steps_file:field('Step 파일') } },
      step: { path:'MI/제품/*/*.steps.tsv', columns:PLAN_COLUMNS, fields:columns, optional:{ stale:field('파일에 없음') } },
      attachment: { path:'MI/첨부/**' }, archive: { path:'MI/.mi/archive/**' },
    },
    links: { 'issue.parent':'issue.mi_id','issue.step':'step.id','note.mi_step':'step.id',
      'note.mi_issue':'issue.mi_id','journal.line[[T-…]]':'issue.mi_id','plan.product':'product.mi_id','plan.steps_file':'step.path' },
  };
}

export function updateGuide(current: string | null, defs: Definitions): string {
  const schema = vaultSchema(defs);
  const content = [
    '## 파일과 연결',
    '볼트 안의 합성 예시입니다. 기계가 읽을 필드·허용 값·관계는 MI/.mi/schema.json에 있습니다. 빈 값은 미지정입니다.',
    '- MI/이슈/T-번호.md 한 파일에 이슈 하나가 있습니다. title은 제목, aliases는 별칭, parent는 상위 이슈, mi_order는 순서, step은 검사·계측 번호입니다.',
    '- level 기본 순서는 에픽 → 유형 → 프로젝트 → 이슈입니다. 현재 수준은 ' + Object.entries(schema.files.issue.fields.level.labels!).map(([k,v]) => k + ' ' + v).join(' → ') + '입니다.',
    '- status는 todo 할 일, doing 진행, hold 보류, done 완료입니다. priority는 high 높음, normal 보통, low 낮음입니다. mark는 빈 값 없음, star 중요, urgent 긴급입니다.',
    '- assignee는 이슈 담당자, labels는 라벨 목록입니다. 두 속성은 생략할 수 있습니다.',
    '- planned는 할 날, due는 납기, requester는 요청자, created와 updated는 생성·수정 시각입니다. mi_type은 종류, mi_id는 고유 번호입니다.',
    '- MI/일지/연도/날짜.md에서 [ ] 할 일, [x] 완료, [*] 중요, [!] 긴급 뒤에 제목과 [[T-번호]]를 씁니다. 예를 들어 [*] 외곽 오검출 원인 분류 [[T-0510]]입니다.',
    '- 폴더 노트 X/X.md는 X의 본문입니다. 하위 노트를 X/ 안에 두면 한 트리로 표시합니다.',
    '- MI/노트/ 아래 N- 번호의 문서는 mi_issue와 mi_step으로 연결합니다. MI/첨부/는 이미지, MI/.mi/archive/는 교체 전 원본입니다.',
    '- MI/제품/제품명/ 안에 _제품.md(P-), Plan 코드.md(PL-), 같은 이름의 .steps.tsv가 있습니다. S-는 검사·계측, G-는 공정입니다. 코드는 문자열로 읽고 번호로 연결하세요.',
    '- 제품 팩의 mi_pack.owner와 내 이름이 일치하는 담당자만 표를 수정합니다. 다른 사람은 읽기 전용입니다. ver는 팩 버전입니다.',
    '## 노트 쓰기',
    '새 글은 MI/노트/ 아래에 속성 없이 만드세요. mi_id를 만들거나 복사하지 마세요. MI 노트로 바꾸면 번호가 붙습니다. MI/.mi/, MI/보관/, .obsidian/, .steps.tsv와 이슈의 mi_id와 created는 고치지 마세요. 사람이 쓴 노트와 일지는 요청한 부분만 고치고 삭제하거나 옮기기 전에 물어보세요. 정리한 글에는 근거 노트를 [[링크]]로 남기세요. 근거가 없으면 없다고 쓰고 원본 자료는 그대로 두세요.',
    '## 셋업과 다음 Lot',
    Object.entries(STAGE_LABELS).map(([k,v]) => k + ' ' + v).join(' → '),
    '셋업률 = 5·6단계 수 ÷ 전체 MI Step 수 × 100%. 공정은 제외하고 분모가 0이면 0%입니다. 5단계 미만 또는 미지정이면 서울 날짜 기준 D-3부터 당일까지 주의, 지남은 위험입니다. 날짜가 없으면 판정하지 않습니다.',
    '## 질문 예시 5개',
    '1. 외곽 오검출 이슈의 납기는 언제인가요? → MI/이슈/T-0510.md 의 due',
    '2. 그 이슈를 어느 일지에서 중요로 표시했나요? → MI/일지/2026/2026-12-15.md 의 [*] 줄',
    '3. DEMO-HBM12 제품 팩 담당자는 누구인가요? → MI/제품/DEMO-HBM12/_제품.md 의 mi_pack.owner',
    '4. R12A의 Step 표는 어디에 있나요? → MI/제품/DEMO-HBM12/R12A.md 의 steps_file',
    '5. S-28JT97의 레시피와 단계는 무엇인가요? → MI/제품/DEMO-HBM12/R12A.steps.tsv 의 ppid와 stage',
  ].join('\n');
  const block = '<!-- mi:auto -->\n' + content + '\n<!-- /mi:auto -->';
  const tagged = block + '\n<!-- mi:sha256 ' + sha256(block) + ' -->';
  if (current === null) return '# MI 볼트 설명서\n\n' + tagged + '\n';
  // A missing marker or a modified generated section belongs to the user.
  return current.replace(/(<!-- mi:auto -->[\s\S]*?<!-- \/mi:auto -->)\r?\n<!-- mi:sha256 ([a-f0-9]{64}) -->/,
    (whole, old, hash) => sha256(old) === hash ? tagged : whole);
}
