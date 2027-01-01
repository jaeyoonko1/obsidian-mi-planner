import assert from 'node:assert/strict';
import test from 'node:test';
import type { WorkspaceLeaf } from 'obsidian';
import { FileVisits, filePaletteEnabled, miWorkspaceFile } from '../src/ui/fileNavigation';

test('only files under MI use the default palette shortcut and explicit bindings win', () => {
  for (const ext of ['pdf','md','canvas','png','svg','html','htm','jpg']) {
    assert.ok(miWorkspaceFile('MI/노트/합성.'+ext));
    assert.ok(!miWorkspaceFile('MI-other/합성.'+ext));
  }
  assert.ok(!miWorkspaceFile('MI/노트/합성.mp3'));
  const custom = (key:string)=>[{key,modifiers:['Mod']}];
  const id = 'mi-planner:palette';
  assert.equal(filePaletteEnabled({},id),true);
  assert.equal(filePaletteEnabled({[id]:[]},id),false);
  assert.equal(filePaletteEnabled({[id]:custom('P')},id),false);
  assert.equal(filePaletteEnabled({'editor:insert-link':custom('L')},id),false);
  assert.equal(filePaletteEnabled({'editor:other':custom('K')},id),false);
  assert.equal(filePaletteEnabled({[id]:custom('K')},id),true);
});

test('a file visit links live tabs only, preserves native history and forgets replaced views', () => {
  const visits = new FileVisits();
  const tab = (file:string) => ({
    view:{containerEl:{isConnected:true}},getViewState:()=>({state:{file}}),
    history:{backHistory:[],forwardHistory:[]},
  });
  const a=tab('MI/노트/가.md'), b=tab('MI/첨부/나.pdf');
  const from=a as unknown as WorkspaceLeaf, to=b as unknown as WorkspaceLeaf;
  visits.link(from,to);
  assert.equal(visits.target(from,'ArrowRight'),undefined);
  (b.history.backHistory as string[]).push('native');
  assert.equal(visits.target(to,'ArrowLeft'),undefined);
  b.history.backHistory.pop();
  assert.equal(visits.target(to,'ArrowLeft'),from);
  // Returning to the opener must not follow an older, unrelated native forward entry.
  (a.history.forwardHistory as string[]).push('older');
  assert.equal(visits.target(from,'ArrowRight'),to);
  assert.deepEqual(a.history.forwardHistory,['older']);
  b.view.containerEl.isConnected=false;
  assert.equal(visits.target(from,'ArrowRight'),undefined);
  b.view.containerEl.isConnected=true;
  visits.link(from,to);
  a.getViewState=()=>({state:{file:'MI/노트/다.md'}});
  assert.equal(visits.target(to,'ArrowLeft'),undefined);
  visits.link(from,from);
  assert.equal(visits.target(from,'ArrowLeft'),undefined);
});
