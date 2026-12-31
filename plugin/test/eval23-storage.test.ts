import test from 'node:test';
import assert from 'node:assert/strict';
import { readZip } from '../src/import/zip';
import { boardData, evaluationApi, parseEvaluations, stalled } from '../src/core/eval/evalData';
import { exportXlsx } from '../src/core/eval/evalExport';

function fixture() {
  const db=parseEvaluations(null);
  let edits=0;
  const api=evaluationApi(db,()=>edits++);
  const input={name:'합성 & 비교',template_id:1,request_id:'synthetic-create',
    equipment:[{name:'EQ-A',vendor:'TEST'},{name:'EQ-B',vendor:null}],
    lots:[{lot_no:'LOT-01',wafers:['01','02']}],excluded:[{equipment:'EQ-B',lot_no:'LOT-01',wafer_no:'02'}]};
  api.createEvaluation(input);
  return {api,db,input,edits:()=>edits};
}
test('WP-23 저장 계약과 생성 재시도, 손상 검출',()=>{
  const {api,db,input,edits}=fixture();
  assert.equal(api.createEvaluation(input).created,false);
  assert.equal(edits(),1);
  assert.throws(()=>api.createEvaluation({...input,name:'변경'}));
  assert.deepEqual(parseEvaluations(JSON.stringify(db)),db);
  assert.deepEqual(api.evaluations().map(e=>[e.equipment_count,e.lot_count,e.wafer_count,e.cell_count,e.excluded_count]),[[2,1,2,3,1]]);
  db.eval_cells[0].wafer_id=777;
  assert.throws(()=>parseEvaluations(JSON.stringify(db)));
  db.eval_cells[0].wafer_id=1;
  db.evaluations[0].stages[0].color='red;}';
  assert.throws(()=>parseEvaluations(JSON.stringify(db)));
  assert.throws(()=>parseEvaluations('{"version":2}'));
});
test('WP-23 일괄 작업 원자성, 로그와 대기 시간, 제외와 재포함',()=>{
  const {api,db}=fixture();
  api.setEvalWarnHours(1,{inspection_wait:3});
  assert.throws(()=>api.moveEvalCells(1,{cell_ids:[1,4],stage_key:'inspection_wait'}));
  assert.throws(()=>api.moveEvalCells(1,{cell_ids:[1,1],stage_key:'inspection_wait'}));
  assert.throws(()=>api.moveEvalCells(1,{moves:[{cell_id:1,stage_key:'closed'},{cell_id:2,stage_key:'invalid'}]}));
  assert.throws(()=>api.moveEvalCells(1,{moves:[{cell_id:1,stage_key:'closed',at:'invalid'}]}));
  assert.equal(db.eval_stage_log.length,0);
  const at='2020-01-01T00:00:00+09:00';
  const now=Date.parse(at)+7*3600000;
  api.moveEvalCells(1,{moves:[1,2,3].map(cell_id=>({cell_id,stage_key:'inspection_wait',at}))});
  assert.equal(stalled(db,now).severe,3);
  assert.equal(stalled(db,now-3600000).severe,0);
  assert.equal(stalled(db,now-4*3600000).total,0);
  assert.equal(api.moveEvalCells(1,{cell_ids:[1],stage_key:'inspection_wait'}).unchanged[0],1);
  assert.throws(()=>api.excludeEvalCells(1,[1,2,3],true));
  api.excludeEvalCells(1,[1],true);
  assert.equal(stalled(db,now).total,2);
  api.excludeEvalCells(1,[1],false);
  assert.equal(api.evalCellHistory(1).length,2);
  assert.equal(stalled(db,now).severe,2);
  api.setEvaluationStatus(1,'done');
  assert.equal(stalled(db,now).total,0);
});
test('WP-23 템플릿 스냅숏 및 마스터 보호, 설비와 Lot 상태',()=>{
  const {api,db}=fixture();
  const t=api.evalTemplates()[0];
  t.stages[0].label='새 단계';
  api.patchEvalTemplate(1,t);
  assert.equal(db.evaluations[0].stages[0].label,'검사대기');
  assert.equal(api.evalTemplateUsage(1).stages.inspection_wait.evaluations,1);
  assert.throws(()=>api.deleteEvalTemplate(1));
  const copy=api.saveEvaluationAsTemplate(1,{name:'신규',is_master:true});
  assert.equal(copy.stages[0].label,'검사대기');
  api.deleteEvalTemplate(1);
  assert.deepEqual(api.evalTemplates(),[copy]);
  assert.throws(()=>api.patchEvalEquipment(1,1,{name:'EQ-B'}));
  api.patchEvalLot(1,1,{lot_no:'LOT-02',note:'합성'});
  api.patchEvalEquipment(1,1,{vendor:'TEST-2'});
  assert.equal(api.setEvalStatuses(1,[{kind:'equipment',id:1,status:'hold'},{kind:'lot',id:1,status:'done'}]).changed.length,2);
  const b=api.evaluationBoard(1);
  assert.equal(b.lots[0].lot_no,'LOT-02');
  assert.equal(b.lots[0].status,'done');
  assert.equal(b.equipment[0].vendor,'TEST-2');
  assert.equal(b.equipment[0].status,'hold');
});
test('WP-23 값 검증 및 XLSX 세 시트, 텍스트 수식 방지, 필터·고정·숫자·메모',async()=>{
  const {api,db}=fixture();
  assert.throws(()=>api.patchEvalCell(4,{note:'제외됨'}));
  assert.throws(()=>api.patchEvalCell(1,{values:{scan_time:'1'}}));
  assert.throws(()=>api.patchEvalCell(1,{values:{classified:'true'}}));
  assert.throws(()=>api.patchEvalCell(1,{values:{repeatability:true}}));
  assert.throws(()=>api.patchEvalCell(1,{values:{issue:'a'.repeat(501)}}));
  api.patchEvalCell(1,{values:{scan_time:1.25,repeatability:'ng',classified:true,issue:'=1+1'},note:'A & B\n<확인>'});
  const zip=await readZip(exportXlsx(boardData(db,1)));
  const xml=(path:string)=>new TextDecoder().decode(zip.get('xl/'+path+'.xml'));
  assert.match(xml('workbook'),/요약.*칸 목록.*설비별 단계/);
  assert.match(xml('worksheets/sheet1'),/합성 &amp; 비교.*설비·Lot/);
  const cells=xml('worksheets/sheet2');
  for (const marker of ['<autoFilter ref="A1:Q5"','state="frozen"','<v>1.25</v>','NG','예','=1+1','A &amp; B\n&lt;확인&gt;']) assert.ok(cells.includes(marker),marker);
  assert.doesNotMatch(cells,/<f>/);
  assert.match(xml('worksheets/sheet3'),/LOT-01 · 02.*제외/);
});

test('K10 rejects two memos occupying the same evaluation cell',()=>{
  const {db}=fixture();
  const [a,b]=db.eval_cells;
  a.field_values={memo:'하나'};
  b.field_values={memo:'둘'};
  b.equipment_id=a.equipment_id;
  b.wafer_id=a.wafer_id;
  assert.throws(()=>parseEvaluations(JSON.stringify(db)),/평가 파일/);
});
