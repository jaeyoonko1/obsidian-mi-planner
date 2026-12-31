
export const fields = {
  code: 'Step 코드', name: '이름', group: '공정 묶음', method: '방식', tool_group: '설비군', tool: '설비',
  ppid: 'PPID', stage: '셋업', owner: '담당', next_lot: '다음 Lot', note: '메모', product: '제품', plan: 'Plan',
} as const;
export type Field = keyof typeof fields;
export type Columns = Partial<Record<Field, number>>;
export const fieldKeys = Object.keys(fields) as Field[];

const aliases: Record<Field, string> = {
  code: 'code,stepid,stepcode,step코드,stepno,stepnumber,stepseq,스텝id,스텝코드,스텝번호,step번호,공정코드,공정번호,oper',
  name: 'name,stepname,stepdesc,stepdescription,스텝명,스텝이름,step명,step이름,step설명,스텝설명,공정스텝,공정명,공정,이름,description,desc,operationname',
  group: 'group,module,모듈,process,area,processarea,공정영역,공정묶음,part,bay,영역,파트',
  method: 'method,mitype,방식,검사/계측,type,검사방식,계측방식',
  tool_group: 'toolgroup,eqpgrp,equipmentgroup,eqgroup,eqpgroup,설비그룹,설비군',
  tool: 'tool,eqp,eqpid,설비,장비,equipment',
  ppid: 'ppid,recipe,recipename,rcp,rcpname,레시피,레시피명',
  stage: 'stage,setupstage,setup,셋업,셋업단계',
  owner: 'owner,담당,담당자',
  next_lot: 'nextlot,lot,다음lot,lot도착,arrival',
  note: 'note,notes,remark,remarks,comment,comments,memo,비고,메모,참고',
  product: 'product,device,item,제품,제품명,품목,디바이스',
  plan: 'plan,processplan,planname,flow,route,공정plan,공정플랜,플랜,플랜명',
};
const normalize = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const lookup = new Map(fieldKeys.flatMap(field => aliases[field].split(',').map(alias => [normalize(alias), field] as const)));
const ambiguous = new Set(['step', '스텝', 'operation']);

export function guessColumns(headers: string[]): Columns {
  const columns: Columns = {};
  headers.forEach((header, index) => {
    const field = lookup.get(normalize(header));
    if (field && columns[field] === undefined) columns[field] = index;
  });
  headers.forEach((header, index) => {
    if (!ambiguous.has(normalize(header))) return;
    if (columns.code === undefined) columns.code = index;
    else if (columns.name === undefined) columns.name = index;
  });
  return columns;
}

export function detectHeader(rows: readonly string[][]): { index: number; score: number } {
  let index = -1;
  let first = 0;
  let score = 0;
  for (let row = 0; row < Math.min(rows.length, 25); row++) {
    if (index < 0 && rows[row].some(value => value.trim())) {
      first = row;
      index = row;
    }
    const matches = Object.keys(guessColumns(rows[row])).length;
    if (matches > score) {
      index = row;
      score = matches;
    }
  }
  return { index: score >= 2 ? index : first, score };
}
