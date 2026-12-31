import test from 'node:test';
import assert from 'node:assert/strict';
import { archiveCandidate, backupStatus } from '../src/backup/settingsModel';
import { defaults } from '../src/backup/schedule';

test('retention defaults to forever, only recognized old hidden archive copies qualify',()=>{
  const p=defaults('v','b');
  assert.equal(p.archive,0);assert.equal(p.months,3);
  const old='MI/.mi/archive/2024-01-01/010203 x/MI/노트/x.md.bak';
  assert.equal(archiveCandidate(old,'2024-01-02'),true);
  for(const path of [old.replace('.mi/archive','보관'),old.replace('010203 x','mine'),old.slice(0,-4),
    old.replace('01-01','02-31'),'MI/.mi/recovery.json',old.replace('2024','2025')])
    assert.equal(archiveCandidate(path,'2024-01-02'),false);
  assert.equal(archiveCandidate(old,''),false);
});
test('settings distinguish disabled, disconnected, partial, running and safety stop',()=>{
  const p=defaults('v','b');
  assert.match(backupStatus(p,false,'').title,/아직/);
  p.enabled=true;p.checked=1;p.skipped=['a.md'];
  assert.match(backupStatus(p,false,'').detail,/a.md/);
  assert.match(backupStatus(p,false,'연결되지 않았어요').title,/연결/);
  assert.match(backupStatus(p,true,'').title,/중/);
  assert.match(backupStatus(p,false,'',22).title,/22개/);
});
